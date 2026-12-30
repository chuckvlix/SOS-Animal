import {
  FileText,
  HeartPulse,
  Home,
  Info,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  PawPrint,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AUTH_COMPLAINTS_NAV_ITEM,
  MOBILE_BURGER_NAV_ITEMS,
  SOS_NAV_ITEM,
  isActiveRoute,
} from "../data/navigation";
import {
  AUTH_CHANGE_EVENT,
  clearStoredAccessToken,
  getStoredUserRole,
  isUserAuthenticated,
} from "../services/auth";
import type { UserRole } from "../types";
import type { IconName } from "../types/ui";

interface MobileMenuIslandProps {
  currentPath: string;
}

const PROTECTED_PREFIXES = ["/denunciar", "/mis-denuncias", "/panel"];

function NavLucideIcon({ name, className }: { name: IconName; className?: string }) {
  const cls = className ?? "h-4 w-4 shrink-0";
  switch (name) {
    case "home":
      return <Home aria-hidden="true" className={cls} />;
    case "map":
      return <MapPin aria-hidden="true" className={cls} />;
    case "paw":
      return <PawPrint aria-hidden="true" className={cls} />;
    case "health":
      return <HeartPulse aria-hidden="true" className={cls} />;
    case "legal":
      return <Scale aria-hidden="true" className={cls} />;
    case "info":
      return <Info aria-hidden="true" className={cls} />;
    case "sos":
      return <ShieldAlert aria-hidden="true" className={cls} />;
    default:
      return <FileText aria-hidden="true" className={cls} />;
  }
}

export default function MobileMenuIsland({ currentPath }: MobileMenuIslandProps) {
  const [hydrated, setHydrated] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<UserRole | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const drawerId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const isOpeningRef = useRef(false);
  const openingTimerRef = useRef<number | null>(null);

  const clearOpeningTimer = useCallback(() => {
    if (openingTimerRef.current !== null) {
      window.clearTimeout(openingTimerRef.current);
      openingTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearOpeningTimer();
    };
  }, [clearOpeningTimer]);

  useEffect(() => {
    const syncAuth = () => {
      const hasSession = isUserAuthenticated();
      setAuthenticated(hasSession);
      setRole(hasSession ? getStoredUserRole() : null);
      setHydrated(true);
    };

    syncAuth();
    window.addEventListener("storage", syncAuth);
    window.addEventListener(AUTH_CHANGE_EVENT, syncAuth);
    return () => {
      window.removeEventListener("storage", syncAuth);
      window.removeEventListener(AUTH_CHANGE_EVENT, syncAuth);
    };
  }, []);

  const closeDrawer = useCallback(() => {
    clearOpeningTimer();
    isOpeningRef.current = false;
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    if (!dialog || !dialog.open) {
      return;
    }
    if (!scroller) {
      dialog.close();
      setIsOpen(false);
      return;
    }
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
  }, [clearOpeningTimer]);

  const openDrawer = useCallback(async () => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    if (!dialog || dialog.open) {
      return;
    }
    clearOpeningTimer();
    isOpeningRef.current = true;
    dialog.showModal();

    if (scroller) {
      if (!CSS.supports("scroll-initial-target", "nearest")) {
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }
      scroller.scrollTo({ left: 0, behavior: "auto" });
    }
    openingTimerRef.current = window.setTimeout(() => {
      isOpeningRef.current = false;
      openingTimerRef.current = null;
    }, 450);
    setIsOpen(true);
  }, [clearOpeningTimer]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) {
      return;
    }

    const visibleThreshold = Math.max(0.001, 1 / Math.max(window.innerWidth, 1));
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry || !dialog.open) {
          return;
        }
        if (entry.intersectionRatio < visibleThreshold) {
          if (isOpeningRef.current) {
            return;
          }
          dialog.returnValue = "";
          dialog.close();
          setIsOpen(false);
        } else if (entry.intersectionRatio === 1) {
          clearOpeningTimer();
          isOpeningRef.current = false;
          setIsOpen(true);
        }
      },
      { root: dialog, threshold: [visibleThreshold, 1] },
    );
    observer.observe(sheet);

    const desktopMedia = window.matchMedia("(min-width: 1024px)");
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches && dialog.open) {
        clearOpeningTimer();
        isOpeningRef.current = false;
        dialog.returnValue = "";
        dialog.close();
        setIsOpen(false);
      }
    };
    desktopMedia.addEventListener("change", handleViewportChange);

    let scrollListener: (() => void) | undefined;
    if (!CSS.supports("animation-timeline: scroll()")) {
      scrollListener = () => {
        const width = sheet.offsetWidth;
        if (width <= 0) {
          return;
        }
        const ratio = Math.min(1, Math.max(0, 1 - scroller.scrollLeft / width));
        dialog.style.setProperty("--drawer-backdrop", String(ratio));
      };
      scroller.addEventListener("scroll", scrollListener, { passive: true });
    }

    return () => {
      observer.disconnect();
      desktopMedia.removeEventListener("change", handleViewportChange);
      if (scrollListener) {
        scroller.removeEventListener("scroll", scrollListener);
      }
    };
  }, [clearOpeningTimer]);

  const handleLogout = () => {
    closeDrawer();
    clearStoredAccessToken();
    const pathname = window.location.pathname;
    if (
      PROTECTED_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      )
    ) {
      window.location.assign("/");
    }
  };

  const sosActive = isActiveRoute(currentPath, SOS_NAV_ITEM.href);
  const complaintsActive = isActiveRoute(currentPath, AUTH_COMPLAINTS_NAV_ITEM.href);
  const panelActive = isActiveRoute(currentPath, "/panel");
  const isAdmin = role === "admin";

  return (
    <>
      <button
        type="button"
        onClick={() => void openDrawer()}
        aria-label="Abrir menú de navegación"
        aria-expanded={isOpen}
        aria-controls={drawerId}
        className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-canvas px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
      >
        <Menu aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span>Menú</span>
      </button>

      <dialog
        ref={dialogRef}
        id={drawerId}
        aria-label="Menú principal"
        className="mobile-drawer lg:hidden"
        onClick={(event) => {
          if (!sheetRef.current?.contains(event.target as Node)) {
            closeDrawer();
          }
        }}
        onCancel={(event) => {
          if (event.cancelable) {
            event.preventDefault();
            closeDrawer();
          }
        }}
        onClose={() => {
          if (dialogRef.current) {
            dialogRef.current.returnValue = "";
          }
          setIsOpen(false);
        }}
      >
        <div ref={scrollerRef} className="mobile-drawer-scroller">
          <nav
            ref={sheetRef}
            aria-label="Navegación móvil"
            className="mobile-drawer-sheet border-r border-border bg-bg-surface text-text-primary shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
              <div>
                <p className="m-0 font-display text-base font-bold leading-tight text-text-primary">
                  SOS Animal
                </p>
                <p className="m-0 text-xs font-semibold text-text-secondary">
                  Sucre, Bolivia
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                autoFocus
                onClick={closeDrawer}
                aria-label="Cerrar menú"
                className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-xl border border-border bg-bg-canvas text-text-secondary transition-colors hover:bg-slate-200 hover:text-text-primary"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-5 overflow-y-auto px-3 py-4">
              <div className="px-1">
                <a
                  href={SOS_NAV_ITEM.href}
                  aria-current={sosActive ? "page" : undefined}
                  onClick={closeDrawer}
                  className={[
                    "flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold no-underline transition-opacity hover:opacity-95",
                    sosActive
                      ? "border-text-primary bg-sos text-white"
                      : "border-transparent bg-sos text-white",
                  ].join(" ")}
                >
                  <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{SOS_NAV_ITEM.desktopLabel ?? SOS_NAV_ITEM.label}</span>
                </a>
              </div>

              <div>
                <p className="mt-0 mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Navegación
                </p>
                <ul className="m-0 list-none space-y-1 p-0">
                  {MOBILE_BURGER_NAV_ITEMS.map((item) => {
                    const active = isActiveRoute(currentPath, item.href);
                    return (
                      <li key={item.href}>
                        <a
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          onClick={closeDrawer}
                          className={[
                            "flex min-h-[44px] items-center gap-3 rounded-xl border-l-4 px-3 py-2.5 text-sm font-semibold no-underline transition-colors",
                            active
                              ? "border-primary bg-primary-soft text-primary"
                              : "border-transparent text-text-secondary hover:bg-bg-canvas hover:text-text-primary",
                          ].join(" ")}
                        >
                          <NavLucideIcon name={item.icon} className="h-4 w-4 shrink-0" />
                          <span>{item.mobileLabel}</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {hydrated && (
                <div className="border-t border-border pt-4">
                  <p className="mt-0 mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Mi Cuenta
                  </p>

                  {!authenticated ? (
                    <div className="space-y-2 px-1">
                      <a
                        href="/login"
                        aria-current={isActiveRoute(currentPath, "/login") ? "page" : undefined}
                        onClick={closeDrawer}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white no-underline transition-colors hover:bg-primary-hover"
                      >
                        <LogIn aria-hidden="true" className="h-4 w-4 shrink-0" />
                        <span>Ingresar</span>
                      </a>
                      <a
                        href="/registro"
                        aria-current={isActiveRoute(currentPath, "/registro") ? "page" : undefined}
                        onClick={closeDrawer}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary no-underline transition-colors hover:bg-bg-canvas"
                      >
                        <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0" />
                        <span>Crear cuenta</span>
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <a
                        href={AUTH_COMPLAINTS_NAV_ITEM.href}
                        aria-current={complaintsActive ? "page" : undefined}
                        onClick={closeDrawer}
                        className={[
                          "flex min-h-[44px] items-center gap-3 rounded-xl border-l-4 px-3 py-2.5 text-sm font-semibold no-underline transition-colors",
                          complaintsActive
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-transparent text-text-secondary hover:bg-bg-canvas hover:text-text-primary",
                        ].join(" ")}
                      >
                        <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
                        <span>{AUTH_COMPLAINTS_NAV_ITEM.mobileLabel}</span>
                      </a>

                      {isAdmin && (
                        <a
                          href="/panel/denuncias"
                          aria-current={panelActive ? "page" : undefined}
                          onClick={closeDrawer}
                          className={[
                            "flex min-h-[44px] items-center gap-3 rounded-xl border-l-4 px-3 py-2.5 text-sm font-semibold no-underline transition-colors",
                            panelActive
                              ? "border-secondary bg-secondary-soft text-secondary-text"
                              : "border-transparent text-secondary-text hover:bg-secondary-soft/60",
                          ].join(" ")}
                        >
                          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
                          <span>Panel Admin</span>
                        </a>
                      )}

                      <div className="px-1 pt-2">
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-secondary transition-colors hover:border-sos/30 hover:bg-sos-soft hover:text-sos-text"
                        >
                          <LogOut aria-hidden="true" className="h-4 w-4 shrink-0" />
                          <span>Cerrar sesión</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </nav>
        </div>
      </dialog>
    </>
  );
}
