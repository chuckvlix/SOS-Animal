import {
  AlertTriangle,
  Archive,
  BarChart3,
  Calendar,
  ExternalLink,
  Eye,
  Filter,
  Gift,
  MapPin,
  PawPrint,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import LostPetMapPreview from "../components/lost-pets/LostPetMapPreview";
import { ApiError } from "../services/api";
import {
  clearStoredAccessToken,
  fetchCurrentUser,
  isUserAuthenticated,
} from "../services/auth";
import { formatDateOnlyDisplay, formatDateTimeDisplay } from "../services/complaintLabels";
import {
  LOST_PET_SPECIES_META,
  LOST_PET_STATUS_META,
  archiveAdminLostPet,
  deleteAdminLostPet,
  fetchAdminLostPetStats,
  fetchAdminLostPets,
  formatRewardBs,
} from "../services/lostPets";
import type {
  LostPetAdminRead,
  LostPetSpecies,
  LostPetStatsRead,
  LostPetStatus,
} from "../types";

type StatusFilter = "" | LostPetStatus;
type SpeciesFilter = "" | LostPetSpecies;

const PAGE_SIZE = 50;

function redirectToLogin(): void {
  window.location.replace(
    `/login?next=${encodeURIComponent("/panel/mascotas-extraviadas")}`,
  );
}

function formatSharePercent(part: number, total: number): string {
  if (total <= 0) {
    return "0%";
  }
  return `${Math.round((part / total) * 100)}%`;
}

export default function AdminLostPetsIsland() {
  const [authorized, setAuthorized] = useState(false);
  const [verifyingSession, setVerifyingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [stats, setStats] = useState<LostPetStatsRead | null>(null);
  const [items, setItems] = useState<LostPetAdminRead[]>([]);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  const [speciesFilter, setSpeciesFilter] = useState<SpeciesFilter>("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedStatus, setAppliedStatus] = useState<StatusFilter>("");
  const [appliedSpecies, setAppliedSpecies] = useState<SpeciesFilter>("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);

  const [selectedItem, setSelectedItem] = useState<LostPetAdminRead | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<LostPetAdminRead | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [archiving, setArchiving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<LostPetAdminRead | null>(null);
  const [deleting, setDeleting] = useState(false);

  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const archiveDialogRef = useRef<HTMLDialogElement>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const loadData = useCallback(
    async (
      nextStatus: StatusFilter,
      nextSpecies: SpeciesFilter,
      nextSearch: string,
      page = 0,
      refreshStats = false,
    ) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const listPromise = fetchAdminLostPets({
          status: nextStatus || undefined,
          species: nextSpecies || undefined,
          search: nextSearch.trim() || undefined,
          limit: PAGE_SIZE + 1,
          offset: page * PAGE_SIZE,
        });

        if (refreshStats) {
          const [nextStats, list] = await Promise.all([
            fetchAdminLostPetStats(),
            listPromise,
          ]);
          setStats(nextStats);
          setHasNextPage(list.length > PAGE_SIZE);
          setItems(list.slice(0, PAGE_SIZE));
        } else {
          const list = await listPromise;
          setHasNextPage(list.length > PAGE_SIZE);
          setItems(list.slice(0, PAGE_SIZE));
        }
        setPageIndex(page);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAccessToken();
          redirectToLogin();
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          window.location.replace("/");
          return;
        }
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "No se pudo cargar la gestión de mascotas extraviadas.",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const verifyAndInitialize = useCallback(
    (isCancelled?: () => boolean) => {
      if (!isUserAuthenticated()) {
        redirectToLogin();
        return;
      }
      setVerifyingSession(true);
      setSessionError(null);

      fetchCurrentUser()
        .then((me) => {
          if (isCancelled?.()) {
            return;
          }
          if (me.role !== "admin") {
            window.location.replace("/");
            return;
          }
          setAuthorized(true);
          setVerifyingSession(false);
          void loadData("", "", "", 0, true);
        })
        .catch((err) => {
          if (isCancelled?.()) {
            return;
          }
          if (err instanceof ApiError && err.status === 401) {
            clearStoredAccessToken();
            redirectToLogin();
            return;
          }
          if (err instanceof ApiError && err.status === 403) {
            window.location.replace("/");
            return;
          }
          setSessionError(
            err instanceof Error && err.message
              ? err.message
              : "No se pudo validar tu sesión administrativa.",
          );
          setVerifyingSession(false);
        });
    },
    [loadData],
  );

  useEffect(() => {
    let cancelled = false;
    verifyAndInitialize(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [verifyAndInitialize]);

  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (selectedItem && dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [selectedItem]);

  // Safari fallback for closedby="any" light dismiss.
  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!authorized || !dialog || "closedBy" in HTMLDialogElement.prototype) {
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
  }, [authorized]);

  useEffect(() => {
    const dialog = archiveDialogRef.current;
    if (archiveTarget && dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [archiveTarget]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (deleteTarget && dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [deleteTarget]);

  const handleFilterSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedStatus(statusFilter);
    setAppliedSpecies(speciesFilter);
    setAppliedSearch(searchInput.trim());
    void loadData(statusFilter, speciesFilter, searchInput.trim(), 0, false);
  };

  const handleClearFilters = () => {
    setStatusFilter("");
    setSpeciesFilter("");
    setSearchInput("");
    setAppliedStatus("");
    setAppliedSpecies("");
    setAppliedSearch("");
    void loadData("", "", "", 0, false);
  };

  const handleConfirmArchive = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!archiveTarget) {
      return;
    }
    setArchiving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await archiveAdminLostPet(archiveTarget.id, {
        reason: archiveReason.trim() || null,
      });
      if (archiveDialogRef.current?.open) {
        archiveDialogRef.current.close();
      }
      setArchiveTarget(null);
      setArchiveReason("");
      if (selectedItem?.id === updated.id) {
        setSelectedItem(updated);
      }
      setStatusMessage(
        `Reporte "${updated.name}" archivado por moderación. No afecta el contador de encontradas.`,
      );
      await loadData(appliedStatus, appliedSpecies, appliedSearch, pageIndex, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLogin();
        return;
      }
      if (archiveDialogRef.current?.open) {
        archiveDialogRef.current.close();
      }
      setArchiveTarget(null);
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo archivar el reporte.",
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const deletedName = deleteTarget.name;
      const deletedId = deleteTarget.id;
      await deleteAdminLostPet(deletedId);
      if (deleteDialogRef.current?.open) {
        deleteDialogRef.current.close();
      }
      setDeleteTarget(null);
      if (selectedItem?.id === deletedId) {
        if (detailDialogRef.current?.open) {
          detailDialogRef.current.close();
        }
        setSelectedItem(null);
      }
      setStatusMessage(`Reporte "${deletedName}" eliminado definitivamente.`);
      const nextPage = items.length === 1 && pageIndex > 0 ? pageIndex - 1 : pageIndex;
      await loadData(appliedStatus, appliedSpecies, appliedSearch, nextPage, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLogin();
        return;
      }
      if (deleteDialogRef.current?.open) {
        deleteDialogRef.current.close();
      }
      setDeleteTarget(null);
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo eliminar el reporte.",
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!authorized) {
    if (sessionError && !verifyingSession) {
      return (
        <div role="alert" className="rounded-3xl border border-sos/30 bg-sos-soft p-6 shadow-xs">
          <h1 className="m-0 font-display text-lg font-bold text-sos-text">
            No pudimos validar el acceso administrativo
          </h1>
          <p className="mt-2 mb-4 text-sm text-text-primary">{sessionError}</p>
          <button
            type="button"
            onClick={() => verifyAndInitialize()}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Reintentar verificación</span>
          </button>
        </div>
      );
    }

    return (
      <div className="rounded-3xl border border-border bg-bg-surface p-8 text-center shadow-xs">
        <p className="m-0 text-sm font-medium text-text-secondary">
          Validando credenciales administrativas...
        </p>
      </div>
    );
  }

  const validTotal = stats ? stats.total_active + stats.total_found : 0;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-bg-surface p-6 shadow-xs sm:p-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="m-0 text-xs font-semibold uppercase tracking-wide text-secondary-text">
              Observatorio Universitario · Moderación Comunitaria
            </p>
            <h1 className="mt-1 mb-0 font-display text-2xl font-bold text-text-primary sm:text-3xl">
              Mascotas Extraviadas
            </h1>
            <p className="mt-1.5 mb-0 text-sm text-text-secondary">
              Supervisa estadísticas de reportes y reencuentros, archiva publicaciones falsas o
              inapropiadas y elimina registros si corresponde.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void loadData(appliedStatus, appliedSpecies, appliedSearch, pageIndex, true)
            }
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-bg-canvas px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-primary-soft hover:text-primary disabled:opacity-60 sm:text-sm"
          >
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Actualizar datos</span>
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-border bg-bg-canvas p-4">
            <p className="m-0 text-xs font-medium text-text-secondary">Total reportadas</p>
            <p className="tabular-nums mt-1 mb-0 font-display text-2xl font-bold text-text-primary">
              {stats ? stats.total_reported : "—"}
            </p>
            <p className="tabular-nums mt-1 mb-0 text-[11px] text-text-secondary">
              {stats
                ? `${stats.total_with_reward} con recompensa · ${stats.total_with_coordinates} con GPS`
                : "Histórico acumulado"}
            </p>
          </div>

          <div className="rounded-2xl border border-sos/25 bg-sos-soft/70 p-4">
            <p className="m-0 text-xs font-medium text-sos-text">Extraviadas activas</p>
            <p className="tabular-nums mt-1 mb-0 font-display text-2xl font-bold text-sos-text">
              {stats ? stats.total_active : "—"}
            </p>
            <p className="tabular-nums mt-1 mb-0 text-[11px] text-text-secondary">
              {stats ? formatSharePercent(stats.total_active, validTotal) : "—"} de reportes
              válidos
            </p>
          </div>

          <div className="rounded-2xl border border-secondary/25 bg-secondary-soft/60 p-4">
            <p className="m-0 text-xs font-medium text-secondary-text">Encontradas</p>
            <p className="tabular-nums mt-1 mb-0 font-display text-2xl font-bold text-secondary-text">
              {stats ? stats.total_found : "—"}
            </p>
            <p className="tabular-nums mt-1 mb-0 text-[11px] text-text-secondary">
              {stats ? formatSharePercent(stats.total_found, validTotal) : "—"} tasa de
              reencuentro
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-slate-100/80 p-4">
            <p className="m-0 text-xs font-medium text-text-secondary">
              Archivadas por moderación
            </p>
            <p className="tabular-nums mt-1 mb-0 font-display text-2xl font-bold text-text-primary">
              {stats ? stats.total_archived : "—"}
            </p>
            <p className="mt-1 mb-0 text-[11px] text-text-secondary">
              Separadas de encontradas
            </p>
          </div>
        </div>
      </section>

      {stats && (
        <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-2">
            <BarChart3 aria-hidden="true" className="h-5 w-5 text-primary" />
            <h2 className="m-0 font-display text-base font-bold text-text-primary sm:text-lg">
              Desglose por Especie
            </h2>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {stats.by_species.map((row) => (
              <div
                key={row.species}
                className="rounded-2xl border border-border bg-bg-canvas p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-text-primary">
                    <PawPrint aria-hidden="true" className="h-4 w-4 text-primary" />
                    <span>{LOST_PET_SPECIES_META[row.species].pluralLabel}</span>
                  </span>
                  <span className="tabular-nums rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-bold text-primary">
                    {row.total}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
                  <span className="tabular-nums">
                    Activas: <strong className="text-sos-text">{row.active}</strong>
                  </span>
                  <span className="tabular-nums">
                    Encontradas: <strong className="text-secondary-text">{row.found}</strong>
                  </span>
                  <span className="tabular-nums">
                    Archivadas: <strong className="text-text-primary">{row.archived}</strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-secondary/30 bg-secondary-soft p-4 text-sm font-medium text-secondary-text"
        >
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-sos/30 bg-sos-soft p-4 text-sm font-medium text-sos-text"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-6">
        <form onSubmit={handleFilterSubmit} className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-3">
            <label
              htmlFor="admin-lost-status"
              className="mb-1 block text-xs font-semibold text-text-secondary"
            >
              Estado
            </label>
            <select
              id="admin-lost-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              className="min-h-[42px] w-full rounded-xl border border-border bg-bg-canvas px-3 py-2 text-sm text-text-primary"
            >
              <option value="">Todos los estados</option>
              <option value="EXTRAVIADA">Extraviada</option>
              <option value="ENCONTRADA">Encontrada</option>
              <option value="ARCHIVADA">Archivada</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="admin-lost-species"
              className="mb-1 block text-xs font-semibold text-text-secondary"
            >
              Especie
            </label>
            <select
              id="admin-lost-species"
              value={speciesFilter}
              onChange={(event) => setSpeciesFilter(event.target.value as SpeciesFilter)}
              className="min-h-[42px] w-full rounded-xl border border-border bg-bg-canvas px-3 py-2 text-sm text-text-primary"
            >
              <option value="">Todas</option>
              <option value="PERRO">Perro</option>
              <option value="GATO">Gato</option>
              <option value="OTRO">Otro</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="admin-lost-search"
              className="mb-1 block text-xs font-semibold text-text-secondary"
            >
              Buscar
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-muted"
              />
              <input
                id="admin-lost-search"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                maxLength={120}
                placeholder="Nombre, zona o reportante..."
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg-canvas py-2 pr-3 pl-9 text-sm text-text-primary placeholder:text-text-muted"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 md:col-span-3 md:justify-end">
            <button
              type="submit"
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover sm:text-sm"
            >
              <Filter aria-hidden="true" className="h-4 w-4" />
              <span>Filtrar</span>
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary hover:bg-bg-canvas sm:text-sm"
            >
              Limpiar
            </button>
          </div>
        </form>

        <div className="mt-5">
          {loading ? (
            <p className="py-8 text-center text-sm font-medium text-text-secondary">
              Cargando reportes...
            </p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-text-secondary">
              No se encontraron reportes con los filtros aplicados.
            </p>
          ) : (
            <div className="sos-table-wrapper">
              <table className="sos-responsive-table text-sm">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    <th scope="col" className="px-4 py-3">
                      Mascota
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Reportante
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Extravío
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Estado
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const statusMeta = LOST_PET_STATUS_META[item.status];
                    return (
                      <tr key={item.id}>
                        <th scope="row" className="px-4 py-3 font-normal">
                          <div className="flex items-center gap-3">
                            <img
                              src={item.photo_url}
                              alt={`Foto de ${item.name}`}
                              loading="lazy"
                              className="h-12 w-14 shrink-0 rounded-lg border border-border object-cover"
                            />
                            <div className="min-w-0">
                              <p className="m-0 font-display text-sm font-bold text-text-primary">
                                {item.name}
                              </p>
                              <p className="m-0 text-xs text-text-secondary">
                                {LOST_PET_SPECIES_META[item.species].label}
                                {item.reward_amount !== null
                                  ? ` · ${formatRewardBs(item.reward_amount)}`
                                  : ""}
                              </p>
                            </div>
                          </div>
                        </th>
                        <td data-label="Reportante" className="px-4 py-3">
                          <div className="text-xs">
                            <p className="m-0 font-semibold text-text-primary">
                              {item.reporter_name}
                            </p>
                            <p className="m-0 text-text-secondary">{item.reporter_email}</p>
                          </div>
                        </td>
                        <td data-label="Extravío" className="px-4 py-3">
                          <div className="text-xs text-text-secondary">
                            <p className="tabular-nums m-0 font-medium text-text-primary">
                              {formatDateOnlyDisplay(item.lost_date)}
                            </p>
                            <p className="m-0 max-w-[14rem] truncate">{item.lost_zone}</p>
                          </div>
                        </td>
                        <td data-label="Estado" className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </td>
                        <td data-label="Acciones" className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              aria-label={`Ver detalle de ${item.name}`}
                              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-border bg-bg-canvas px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:bg-primary-soft hover:text-primary"
                            >
                              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>Detalle</span>
                            </button>

                            {item.status === "EXTRAVIADA" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setArchiveReason("");
                                  setArchiveTarget(item);
                                }}
                                aria-label={`Archivar reporte de ${item.name}`}
                                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                              >
                                <Archive aria-hidden="true" className="h-3.5 w-3.5" />
                                <span>Archivar</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Eliminar reporte de ${item.name}`}
                              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-sos/30 bg-sos-soft/70 px-2.5 py-1.5 text-xs font-semibold text-sos-text hover:bg-sos-soft"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>Eliminar</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {(pageIndex > 0 || hasNextPage) && !loading && (
            <div className="mt-4 flex items-center justify-between text-xs font-semibold">
              <span className="tabular-nums text-text-secondary">Página {pageIndex + 1}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pageIndex === 0}
                  onClick={() =>
                    void loadData(
                      appliedStatus,
                      appliedSpecies,
                      appliedSearch,
                      pageIndex - 1,
                      false,
                    )
                  }
                  className="inline-flex min-h-[36px] cursor-pointer items-center rounded-lg border border-border bg-bg-canvas px-3 py-1.5 disabled:opacity-45"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={!hasNextPage}
                  onClick={() =>
                    void loadData(
                      appliedStatus,
                      appliedSpecies,
                      appliedSearch,
                      pageIndex + 1,
                      false,
                    )
                  }
                  className="inline-flex min-h-[36px] cursor-pointer items-center rounded-lg border border-border bg-bg-canvas px-3 py-1.5 disabled:opacity-45"
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <dialog
        ref={detailDialogRef}
        aria-labelledby="admin-lost-detail-title"
        {...({ closedby: "any" } as Record<string, string>)}
        onClose={() => {
          if (detailDialogRef.current) {
            detailDialogRef.current.returnValue = "";
          }
          setSelectedItem(null);
        }}
        className="w-full max-w-2xl rounded-3xl border border-border bg-bg-surface p-0 text-text-primary shadow-xl"
      >
        {selectedItem && (
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${LOST_PET_STATUS_META[selectedItem.status].className}`}
                  >
                    {LOST_PET_STATUS_META[selectedItem.status].label}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">
                    {LOST_PET_SPECIES_META[selectedItem.species].label}
                  </span>
                </div>
                <h2
                  id="admin-lost-detail-title"
                  className="mt-2 mb-0 font-display text-xl font-bold text-text-primary"
                >
                  {selectedItem.name}
                </h2>
              </div>

              <button
                type="button"
                autoFocus
                onClick={() => detailDialogRef.current?.close()}
                aria-label="Cerrar detalle"
                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-bg-canvas text-text-secondary hover:bg-slate-200 hover:text-text-primary"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-bg-canvas">
              <img
                src={selectedItem.photo_url}
                alt={`Fotografía de ${selectedItem.name}`}
                className="max-h-72 w-full object-contain sm:object-cover"
              />
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-2xl border border-border bg-bg-canvas p-3">
                <p className="m-0 font-medium text-text-secondary">Reportado por</p>
                <p className="mt-1 mb-0 font-semibold text-text-primary">
                  {selectedItem.reporter_name}
                </p>
                <p className="m-0 text-text-secondary">{selectedItem.reporter_email}</p>
              </div>
              <div className="rounded-2xl border border-border bg-bg-canvas p-3">
                <p className="m-0 font-medium text-text-secondary">Teléfono / WhatsApp</p>
                <p className="tabular-nums mt-1 mb-0 flex items-center gap-1.5 text-sm font-bold text-text-primary">
                  <Phone aria-hidden="true" className="h-4 w-4 text-primary" />
                  <span>{selectedItem.contact_phone}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-bg-canvas p-3">
                <p className="m-0 font-medium text-text-secondary">Fecha de extravío</p>
                <p className="tabular-nums mt-1 mb-0 flex items-center gap-1.5 font-semibold text-text-primary">
                  <Calendar aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                  <span>{formatDateOnlyDisplay(selectedItem.lost_date)}</span>
                </p>
                <p className="mt-1 mb-0 text-[11px] text-text-secondary">
                  Publicado: {formatDateTimeDisplay(selectedItem.created_at)}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-bg-canvas p-3">
                <p className="m-0 font-medium text-text-secondary">Zona</p>
                <p className="mt-1 mb-0 flex items-start gap-1.5 font-semibold text-text-primary">
                  <MapPin aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary-text" />
                  <span>{selectedItem.lost_zone}</span>
                </p>
              </div>
            </div>

            {selectedItem.reward_amount !== null && (
              <div className="flex items-center gap-2 rounded-2xl border border-secondary/30 bg-secondary-soft/50 px-4 py-3 text-sm font-semibold text-secondary-text">
                <Gift aria-hidden="true" className="h-4 w-4" />
                <span className="tabular-nums">
                  Recompensa declarada: {formatRewardBs(selectedItem.reward_amount)}
                </span>
              </div>
            )}

            <div>
              <h3 className="m-0 text-sm font-semibold text-text-primary">Descripción</h3>
              <p className="mt-1 mb-0 whitespace-pre-line text-sm text-text-secondary">
                {selectedItem.description}
              </p>
            </div>

            {selectedItem.status === "ARCHIVADA" && (
              <div className="rounded-2xl border border-border bg-slate-100 p-3 text-xs text-text-secondary">
                <strong>Motivo de archivado:</strong>{" "}
                {selectedItem.archived_reason ?? "Sin motivo especificado."}
              </div>
            )}

            {selectedItem.latitude !== null && selectedItem.longitude !== null && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-primary">Ubicación aproximada</span>
                  <a
                    href={`https://www.google.com/maps?q=${selectedItem.latitude},${selectedItem.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-primary no-underline hover:underline"
                  >
                    <span>Google Maps</span>
                    <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                  </a>
                </div>
                <LostPetMapPreview
                  latitude={selectedItem.latitude}
                  longitude={selectedItem.longitude}
                />
              </div>
            )}
          </div>
        )}
      </dialog>

      <dialog
        ref={archiveDialogRef}
        aria-labelledby="archive-lost-pet-title"
        onCancel={(event) => {
          if (archiving) {
            event.preventDefault();
          }
        }}
        onClose={() => {
          if (archiveDialogRef.current) {
            archiveDialogRef.current.returnValue = "";
          }
          setArchiveTarget(null);
          setArchiveReason("");
        }}
        className="w-full max-w-md rounded-3xl border border-border bg-bg-surface p-6 text-text-primary shadow-xl"
      >
        <form onSubmit={(event) => void handleConfirmArchive(event)} className="space-y-4">
          <h2 id="archive-lost-pet-title" className="m-0 font-display text-lg font-bold">
            Archivar reporte de {archiveTarget?.name ?? "mascota"}
          </h2>
          <p className="m-0 text-sm text-text-secondary">
            El reporte dejará de ser visible públicamente y se marcará como{" "}
            <strong>Archivada</strong> (no contará como mascota encontrada).
          </p>
          <div>
            <label
              htmlFor="archive-reason-input"
              className="mb-1 block text-xs font-semibold text-text-primary"
            >
              Motivo de moderación (opcional)
            </label>
            <input
              id="archive-reason-input"
              type="text"
              maxLength={255}
              value={archiveReason}
              onChange={(event) => setArchiveReason(event.target.value)}
              placeholder="Ej. Reporte duplicado o contenido inapropiado"
              className="min-h-[42px] w-full rounded-xl border border-border bg-bg-canvas px-3 py-2 text-sm text-text-primary"
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={archiving}
              onClick={() => archiveDialogRef.current?.close()}
              className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={archiving}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              <Archive aria-hidden="true" className="h-4 w-4" />
              <span>{archiving ? "Archivando..." : "Confirmar archivo"}</span>
            </button>
          </div>
        </form>
      </dialog>

      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-lost-pet-title"
        onCancel={(event) => {
          if (deleting) {
            event.preventDefault();
          }
        }}
        onClose={() => {
          if (deleteDialogRef.current) {
            deleteDialogRef.current.returnValue = "";
          }
          setDeleteTarget(null);
        }}
        className="w-full max-w-md rounded-3xl border border-border bg-bg-surface p-6 text-text-primary shadow-xl"
      >
        <h2 id="delete-lost-pet-title" className="m-0 font-display text-lg font-bold">
          ¿Eliminar definitivamente a {deleteTarget?.name ?? "este reporte"}?
        </h2>
        <p className="mt-2 mb-0 text-sm text-text-secondary">
          Se eliminará el registro de la base de datos y su fotografía almacenada. Esta acción no
          se puede deshacer.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            autoFocus
            disabled={deleting}
            onClick={() => deleteDialogRef.current?.close()}
            className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl bg-sos px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            <span>{deleting ? "Eliminando..." : "Sí, eliminar"}</span>
          </button>
        </div>
      </dialog>
    </div>
  );
}
