import type { FooterLinkGroup, NavItem } from "../types/ui";

export const BRAND_NAME = "SOS Animal";
export const BRAND_CITY = "Sucre";
export const SITE_BRAND_TITLE = "SOS Animal Sucre";
export const JURISDICTION_LABEL = "Sucre, Bolivia";

export const NAV_ITEMS: readonly NavItem[] = [
  {
    label: "Inicio",
    desktopLabel: "Inicio",
    mobileLabel: "Inicio",
    href: "/",
    icon: "home",
  },
  {
    label: "Denunciar SOS",
    desktopLabel: "Denunciar SOS",
    mobileLabel: "SOS",
    href: "/denunciar",
    icon: "sos",
    isSos: true,
  },
  {
    label: "Centros de Atención",
    desktopLabel: "Centros de Atención",
    mobileLabel: "Centros de Atención",
    href: "/centros-de-atencion",
    icon: "map",
  },
  {
    label: "Mascotas Extraviadas",
    desktopLabel: "Mascotas Extraviadas",
    mobileLabel: "Mascotas Extraviadas",
    href: "/mascotas-extraviadas",
    icon: "paw",
  },
  {
    label: "Salud y Vacunas",
    desktopLabel: "Salud y Vacunas",
    mobileLabel: "Salud y Vacunas",
    href: "/salud-y-vacunas",
    icon: "health",
  },
  {
    label: "Normativa",
    desktopLabel: "Normativa",
    mobileLabel: "Normativa",
    href: "/normativa",
    icon: "legal",
  },
];

export const DESKTOP_NAV_ITEMS: readonly NavItem[] = NAV_ITEMS.filter(
  (item) => !item.isSos,
);

export const SOS_NAV_ITEM: NavItem = {
  label: "Denunciar SOS",
  desktopLabel: "Denunciar SOS",
  mobileLabel: "Denunciar SOS",
  href: "/denunciar",
  icon: "sos",
  isSos: true,
};

export const INFO_NAV_ITEM: NavItem = {
  label: "Información",
  desktopLabel: "Información",
  mobileLabel: "Información",
  href: "/informacion",
  icon: "info",
};

export const MOBILE_BURGER_NAV_ITEMS: readonly NavItem[] = [
  ...DESKTOP_NAV_ITEMS,
  INFO_NAV_ITEM,
];

export const AUTH_COMPLAINTS_NAV_ITEM: NavItem = {
  label: "Mis Denuncias",
  desktopLabel: "Mis Denuncias",
  mobileLabel: "Mis Denuncias y Extravíos",
  href: "/mis-denuncias",
  icon: "cases",
};

export const FOOTER_LINK_GROUPS: readonly FooterLinkGroup[] = [
  {
    title: "Servicios Públicos",
    links: [
      { label: "Centros de Atención", href: "/centros-de-atencion" },
      { label: "Mascotas Extraviadas", href: "/mascotas-extraviadas" },
      { label: "Salud y Vacunas", href: "/salud-y-vacunas" },
      { label: "Normativa", href: "/normativa" },
      { label: "Información", href: "/informacion" },
    ],
  },
  {
    title: "Denuncias y Marco Legal",
    links: [
      { label: "Denunciar Maltrato o Biocidio", href: "/denunciar" },
      { label: "Mis Denuncias y Extravíos", href: "/mis-denuncias" },
      { label: "Normativa y Derechos Vigentes", href: "/normativa" },
    ],
  },
];

function normalizePath(path: string): string {
  const pathname = path.trim().split(/[?#]/, 1)[0] ?? "";
  if (!pathname || pathname === "/") {
    return "/";
  }
  return pathname.replace(/\/+$/, "") || "/";
}

export function isActiveRoute(currentPath: string, href: string): boolean {
  const current = normalizePath(currentPath);
  const target = normalizePath(href);
  if (target === "/") {
    return current === "/";
  }
  return current === target || current.startsWith(`${target}/`);
}
