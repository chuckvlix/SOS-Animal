import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Gift,
  MapPin,
  MessageCircle,
  PawPrint,
  Phone,
  PlusCircle,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import LostPetMapPreview from "../components/lost-pets/LostPetMapPreview";
import { formatDateOnlyDisplay } from "../services/complaintLabels";
import {
  LOST_PET_SPECIES_META,
  buildTelHref,
  buildWhatsAppHref,
  fetchPublicLostPetDetail,
  fetchPublicLostPets,
  formatRewardBs,
} from "../services/lostPets";
import type {
  LostPetPublicCardRead,
  LostPetPublicDetailRead,
  LostPetSpecies,
} from "../types";

type SpeciesFilter = "" | LostPetSpecies;

const PAGE_SIZE = 24;

const SPECIES_FILTERS: ReadonlyArray<{ value: SpeciesFilter; label: string }> = [
  { value: "", label: "Todas" },
  { value: "PERRO", label: "Perros" },
  { value: "GATO", label: "Gatos" },
  { value: "OTRO", label: "Otros" },
];

export default function LostPetsBoardIsland() {
  const [cards, setCards] = useState<LostPetPublicCardRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [speciesFilter, setSpeciesFilter] = useState<SpeciesFilter>("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);

  const [selectedCard, setSelectedCard] = useState<LostPetPublicCardRead | null>(null);
  const [detail, setDetail] = useState<LostPetPublicDetailRead | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cardsRequestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  const loadCards = useCallback(
    async (nextSpecies: SpeciesFilter, nextSearch: string, page = 0) => {
      const reqId = ++cardsRequestIdRef.current;
      setLoading(true);
      setErrorMessage(null);
      try {
        const list = await fetchPublicLostPets({
          species: nextSpecies || undefined,
          search: nextSearch.trim() || undefined,
          limit: PAGE_SIZE + 1,
          offset: page * PAGE_SIZE,
        });
        if (reqId !== cardsRequestIdRef.current) {
          return;
        }
        setHasNextPage(list.length > PAGE_SIZE);
        setCards(list.slice(0, PAGE_SIZE));
        setPageIndex(page);
      } catch (err) {
        if (reqId !== cardsRequestIdRef.current) {
          return;
        }
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "No se pudieron cargar los reportes de mascotas extraviadas.",
        );
      } finally {
        if (reqId === cardsRequestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void loadCards("", "", 0);
  }, [loadCards]);

  const loadDetail = useCallback(async (petId: string) => {
    const reqId = ++detailRequestIdRef.current;
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    setCopiedPhone(false);
    try {
      const result = await fetchPublicLostPetDetail(petId);
      if (reqId !== detailRequestIdRef.current) {
        return;
      }
      setDetail(result);
    } catch (err) {
      if (reqId !== detailRequestIdRef.current) {
        return;
      }
      setDetailError(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo cargar el detalle de este reporte. Es posible que ya haya sido marcado como encontrado o retirado.",
      );
    } finally {
      if (reqId === detailRequestIdRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!selectedCard || !dialog) {
      return;
    }
    if (!dialog.open) {
      dialog.showModal();
      closeButtonRef.current?.focus();
    }
  }, [selectedCard]);

  // Safari fallback for closedby="any" light dismiss.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) {
      return;
    }
    const handleClick = (event: MouseEvent) => {
      if (event.target !== dialog) {
        return;
      }
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    };
    dialog.addEventListener("click", handleClick);
    return () => {
      dialog.removeEventListener("click", handleClick);
    };
  }, []);

  const handleOpenModal = (card: LostPetPublicCardRead) => {
    setSelectedCard(card);
    void loadDetail(card.id);
  };

  const handleCloseModal = () => {
    detailRequestIdRef.current += 1;
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
    setSelectedCard(null);
    setDetail(null);
    setDetailError(null);
    setCopiedPhone(false);
  };

  const handleSpeciesChange = (next: SpeciesFilter) => {
    setSpeciesFilter(next);
    void loadCards(next, appliedSearch, 0);
  };

  const handleSearchSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    setAppliedSearch(trimmed);
    void loadCards(speciesFilter, trimmed, 0);
  };

  const handleClearFilters = () => {
    setSpeciesFilter("");
    setSearchInput("");
    setAppliedSearch("");
    void loadCards("", "", 0);
  };

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 2200);
    } catch {
      setCopiedPhone(false);
    }
  };

  const hasActiveFilters = Boolean(speciesFilter || appliedSearch);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1 space-y-3">
            <div role="group" aria-label="Filtrar por especie" className="flex flex-wrap gap-2">
              {SPECIES_FILTERS.map((option) => {
                const active = speciesFilter === option.value;
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSpeciesChange(option.value)}
                    className={[
                      "inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors sm:text-sm",
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-bg-canvas text-text-secondary hover:border-primary/40 hover:bg-primary-soft/50 hover:text-primary",
                    ].join(" ")}
                  >
                    {option.value !== "" && <PawPrint aria-hidden="true" className="h-3.5 w-3.5" />}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-text-muted"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  maxLength={120}
                  placeholder="Buscar por especie, nombre o zona..."
                  aria-label="Buscar por especie, nombre o zona"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas py-2 pr-4 pl-10 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
                >
                  <Search aria-hidden="true" className="h-4 w-4" />
                  <span>Buscar</span>
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-border bg-bg-surface px-3.5 py-2 text-sm font-semibold text-text-secondary transition-colors hover:bg-bg-canvas hover:text-text-primary"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </form>
          </div>

          <a
            href="/mis-denuncias?tab=extravios&action=new"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary no-underline transition-colors hover:bg-primary hover:text-white"
          >
            <PlusCircle aria-hidden="true" className="h-4 w-4" />
            <span>Publicar reporte</span>
          </a>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-sos/30 bg-sos-soft p-4 text-sm text-sos-text sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCards(speciesFilter, appliedSearch, pageIndex)}
            className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-sos/30 bg-bg-surface px-3 py-1.5 text-xs font-semibold text-sos-text hover:bg-white"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Reintentar</span>
          </button>
        </div>
      )}

      {loading ? (
        <div
          aria-live="polite"
          className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-2xl border border-border bg-bg-surface"
            >
              <div className="aspect-[4/3] w-full animate-pulse bg-slate-200" />
              <div className="space-y-3 p-5">
                <div className="h-5 w-1/2 animate-pulse rounded bg-slate-200" />
                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-3xl border border-border bg-bg-surface p-10 text-center shadow-xs">
          <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <PawPrint aria-hidden="true" className="h-7 w-7" />
          </div>
          <h2 className="mt-4 mb-0 font-display text-lg font-bold text-text-primary">
            {hasActiveFilters
              ? "No encontramos reportes con esos filtros"
              : "No hay mascotas extraviadas activas por ahora"}
          </h2>
          <p className="mx-auto mt-2 mb-5 max-w-md text-sm text-text-secondary">
            {hasActiveFilters
              ? "Prueba buscando con otro nombre, zona o especie."
              : "Si perdiste a tu mascota en Sucre, inicia sesión y publica su reporte para que la comunidad pueda ayudarte."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-canvas px-4 py-2 text-sm font-semibold text-text-primary hover:bg-primary-soft hover:text-primary"
              >
                Ver todos los reportes
              </button>
            )}
            <a
              href="/mis-denuncias?tab=extravios&action=new"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-primary-hover"
            >
              <PlusCircle aria-hidden="true" className="h-4 w-4" />
              <span>Reportar extravío</span>
            </a>
          </div>
        </div>
      ) : (
        <>
          <ul className="m-0 grid list-none gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <li key={card.id} className="flex min-w-0">
                <article className="flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-bg-surface shadow-xs transition-shadow hover:shadow-md">
                  <div className="overflow-hidden bg-bg-canvas">
                    <img
                      src={card.photo_url}
                      alt={`Fotografía de ${card.name}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/3] w-full object-cover"
                    />
                  </div>

                  {/* Strict card privacy: ONLY photo, name, lost_date, lost_zone, and details CTA. */}
                  <div className="flex flex-1 flex-col p-5">
                    <h2 className="m-0 font-display text-lg font-bold text-text-primary">
                      {card.name}
                    </h2>

                    <div className="mt-2.5 space-y-1.5 text-sm text-text-secondary">
                      <p className="m-0 flex items-center gap-2">
                        <Calendar aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                        <span className="tabular-nums">
                          {formatDateOnlyDisplay(card.lost_date)}
                        </span>
                      </p>
                      <p className="m-0 flex items-start gap-2">
                        <MapPin
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-secondary-text"
                        />
                        <span className="line-clamp-2">{card.lost_zone}</span>
                      </p>
                    </div>

                    <div className="mt-auto pt-4">
                      <button
                        type="button"
                        onClick={() => handleOpenModal(card)}
                        className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center rounded-xl border border-primary bg-primary-soft px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
                      >
                        Ver detalles
                      </button>
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ul>

          {(pageIndex > 0 || hasNextPage) && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={pageIndex === 0 || loading}
                onClick={() => void loadCards(speciesFilter, appliedSearch, pageIndex - 1)}
                className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
              >
                Anterior
              </button>
              <span className="tabular-nums text-xs font-semibold text-text-secondary">
                Página {pageIndex + 1}
              </span>
              <button
                type="button"
                disabled={!hasNextPage || loading}
                onClick={() => void loadCards(speciesFilter, appliedSearch, pageIndex + 1)}
                className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="lost-pet-detail-title"
        {...({ closedby: "any" } as Record<string, string>)}
        onClose={() => {
          detailRequestIdRef.current += 1;
          if (dialogRef.current) {
            dialogRef.current.returnValue = "";
          }
          setSelectedCard(null);
          setDetail(null);
          setDetailError(null);
          setCopiedPhone(false);
        }}
        className="w-full max-w-2xl rounded-3xl border border-border bg-bg-surface p-0 text-text-primary shadow-xl"
      >
        {selectedCard && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="lost-pet-detail-title"
                  className="m-0 font-display text-xl font-bold text-text-primary sm:text-2xl"
                >
                  {detail?.name ?? selectedCard.name}
                </h2>
                {detail && (
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">
                    <PawPrint aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>{LOST_PET_SPECIES_META[detail.species].label}</span>
                  </span>
                )}
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={handleCloseModal}
                aria-label="Cerrar detalles"
                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-bg-canvas text-text-secondary transition-colors hover:bg-slate-200 hover:text-text-primary"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            {detailLoading && (
              <div className="py-10 text-center text-sm font-medium text-text-secondary">
                Cargando información completa...
              </div>
            )}

            {detailError && !detailLoading && (
              <div className="mt-4 space-y-3 rounded-2xl border border-sos/30 bg-sos-soft p-4 text-sm text-sos-text">
                <p className="m-0">{detailError}</p>
                <button
                  type="button"
                  onClick={() => void loadDetail(selectedCard.id)}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-sos/30 bg-bg-surface px-3 py-1.5 text-xs font-semibold text-sos-text"
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Reintentar</span>
                </button>
              </div>
            )}

            {detail && !detailLoading && (
              <div className="mt-4 space-y-5">
                <div className="overflow-hidden rounded-2xl border border-border bg-bg-canvas">
                  <img
                    src={detail.photo_url}
                    alt={`Fotografía ampliada de ${detail.name}`}
                    className="max-h-80 w-full object-contain sm:object-cover"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-border bg-bg-canvas p-3.5">
                    <p className="m-0 text-xs font-medium text-text-secondary">Fecha de extravío</p>
                    <p className="tabular-nums mt-1 mb-0 flex items-center gap-1.5 text-sm font-semibold text-text-primary">
                      <Calendar aria-hidden="true" className="h-4 w-4 text-primary" />
                      <span>{formatDateOnlyDisplay(detail.lost_date)}</span>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-border bg-bg-canvas p-3.5">
                    <p className="m-0 text-xs font-medium text-text-secondary">Zona / lugar</p>
                    <p className="mt-1 mb-0 flex items-start gap-1.5 text-sm font-semibold text-text-primary">
                      <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-secondary-text" />
                      <span>{detail.lost_zone}</span>
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="m-0 text-sm font-semibold text-text-primary">
                    Descripción y señas particulares
                  </h3>
                  <p className="mt-1.5 mb-0 whitespace-pre-line text-sm leading-relaxed text-text-secondary">
                    {detail.description}
                  </p>
                </div>

                {detail.reward_amount !== null && (
                  <div className="flex items-center gap-3 rounded-2xl border border-secondary/30 bg-secondary-soft/50 p-4">
                    <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-white">
                      <Gift aria-hidden="true" className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="m-0 text-xs font-semibold uppercase tracking-wide text-secondary-text">
                        Recompensa ofrecida
                      </p>
                      <p className="tabular-nums m-0 font-display text-lg font-bold text-text-primary">
                        {formatRewardBs(detail.reward_amount)}
                      </p>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-border bg-bg-canvas p-4">
                  <p className="m-0 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Contacto del tutor
                  </p>
                  <p className="tabular-nums mt-1 mb-3 font-display text-lg font-bold text-text-primary">
                    {detail.contact_phone}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={buildWhatsAppHref(detail.contact_phone, detail.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-2 text-sm font-semibold text-white no-underline transition-opacity hover:opacity-95"
                    >
                      <MessageCircle aria-hidden="true" className="h-4 w-4" />
                      <span>WhatsApp</span>
                    </a>

                    <a
                      href={buildTelHref(detail.contact_phone)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white no-underline transition-colors hover:bg-primary-hover"
                    >
                      <Phone aria-hidden="true" className="h-4 w-4" />
                      <span>Llamar</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleCopyPhone(detail.contact_phone)}
                      className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary transition-colors hover:bg-primary-soft/50"
                    >
                      {copiedPhone ? (
                        <>
                          <Check aria-hidden="true" className="h-4 w-4 text-secondary-text" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy aria-hidden="true" className="h-4 w-4" />
                          <span>Copiar número</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {detail.latitude !== null && detail.longitude !== null && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="m-0 text-sm font-semibold text-text-primary">
                        Ubicación aproximada
                      </h3>
                      <a
                        href={`https://www.google.com/maps?q=${detail.latitude},${detail.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary no-underline hover:underline"
                      >
                        <span>Abrir en Google Maps</span>
                        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                      </a>
                    </div>
                    <LostPetMapPreview
                      latitude={detail.latitude}
                      longitude={detail.longitude}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
