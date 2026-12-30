import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gift,
  Lock,
  MapPin,
  PawPrint,
  Pencil,
  Phone,
  PlusCircle,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { type ChangeEvent, type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../services/api";
import { clearStoredAccessToken } from "../services/auth";
import { formatDateOnlyDisplay } from "../services/complaintLabels";
import {
  LOST_PET_SPECIES_META,
  LOST_PET_STATUS_META,
  type UploadedLostPetPhoto,
  createLostPetReport,
  fetchMyLostPets,
  formatRewardBs,
  getBoliviaTodayIsoDate,
  markLostPetFound,
  updateLostPetReport,
  uploadLostPetPhoto,
} from "../services/lostPets";
import {
  MAX_EVIDENCE_FILE_SIZE_MB,
  formatFileSize,
  validateEvidenceFile,
} from "../services/storage";
import type {
  LostPetCreateRequest,
  LostPetOwnerRead,
  LostPetSpecies,
  LostPetUpdateRequest,
} from "../types";
import IncidentLocationPicker, { type CoordinatesPair } from "./IncidentLocationPicker";

interface CitizenLostPetsPanelProps {
  openNewOnMount?: boolean;
  onNewFormConsumed?: () => void;
}

interface FormState {
  species: LostPetSpecies;
  name: string;
  description: string;
  lostDate: string;
  lostZone: string;
  contactPhone: string;
  rewardAmount: string;
  latitude: number | null;
  longitude: number | null;
}

const PHONE_PATTERN = /^\+?[0-9]+(?:[ -][0-9]+)*$/;
const MAX_REWARD_AMOUNT = 1_000_000;

function createEmptyFormState(): FormState {
  return {
    species: "PERRO",
    name: "",
    description: "",
    lostDate: getBoliviaTodayIsoDate(),
    lostZone: "",
    contactPhone: "",
    rewardAmount: "",
    latitude: null,
    longitude: null,
  };
}

function redirectToLostPetsLogin(): void {
  window.location.replace(
    `/login?next=${encodeURIComponent("/mis-denuncias?tab=extravios")}`,
  );
}

export default function CitizenLostPetsPanel({
  openNewOnMount = false,
  onNewFormConsumed,
}: CitizenLostPetsPanelProps) {
  const [reports, setReports] = useState<LostPetOwnerRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<LostPetOwnerRead | null>(null);
  const [form, setForm] = useState<FormState>(() => createEmptyFormState());
  const [mapOpen, setMapOpen] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [petToMarkFound, setPetToMarkFound] = useState<LostPetOwnerRead | null>(null);
  const [markingFound, setMarkingFound] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const foundDialogRef = useRef<HTMLDialogElement>(null);
  const cancelFoundButtonRef = useRef<HTMLButtonElement>(null);

  const boliviaToday = getBoliviaTodayIsoDate();

  const loadReports = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const list = await fetchMyLostPets(50, 0);
      setReports(list);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLostPetsLogin();
        return;
      }
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos cargar tus reportes de mascotas extraviadas.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!previewUrl || !previewUrl.startsWith("blob:")) {
      return;
    }
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const resetForm = useCallback(() => {
    setEditingReport(null);
    setForm(createEmptyFormState());
    setMapOpen(false);
    setSelectedFile(null);
    setPreviewUrl(null);
    setPhotoError(null);
    setUploadProgress(null);
    setFormError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const openCreateForm = useCallback(() => {
    resetForm();
    setStatusMessage(null);
    setFormOpen(true);
  }, [resetForm]);

  useEffect(() => {
    if (openNewOnMount) {
      openCreateForm();
      onNewFormConsumed?.();
    }
  }, [openNewOnMount, onNewFormConsumed, openCreateForm]);

  const openEditForm = (report: LostPetOwnerRead) => {
    setStatusMessage(null);
    setEditingReport(report);
    setForm({
      species: report.species,
      name: report.name,
      description: report.description,
      lostDate: report.lost_date,
      lostZone: report.lost_zone,
      contactPhone: report.contact_phone,
      rewardAmount: report.reward_amount !== null ? String(report.reward_amount) : "",
      latitude: report.latitude,
      longitude: report.longitude,
    });
    setMapOpen(report.latitude !== null && report.longitude !== null);
    setSelectedFile(null);
    setPreviewUrl(report.photo_url);
    setPhotoError(null);
    setUploadProgress(null);
    setFormError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    const dialog = foundDialogRef.current;
    if (!petToMarkFound || !dialog) {
      return;
    }
    if (!dialog.open) {
      dialog.showModal();
      cancelFoundButtonRef.current?.focus();
    }
  }, [petToMarkFound]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      validateEvidenceFile(file);
    } catch (err) {
      setPhotoError(
        err instanceof Error && err.message
          ? err.message
          : "Archivo de imagen inválido.",
      );
      event.target.value = "";
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleCoordsChange = (coords: CoordinatesPair) => {
    setForm((prev) => ({
      ...prev,
      latitude: coords.latitude,
      longitude: coords.longitude,
    }));
  };

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setPhotoError(null);

    const trimmedName = form.name.trim();
    const meaningfulName = trimmedName.replace(/\s+/g, " ");
    const trimmedDesc = form.description.trim();
    const meaningfulDesc = trimmedDesc.replace(/\s+/g, " ");
    const trimmedZone = form.lostZone.trim();
    const meaningfulZone = trimmedZone.replace(/\s+/g, " ");
    const trimmedPhone = form.contactPhone.trim();
    const trimmedReward = form.rewardAmount.trim();

    if (!meaningfulName || trimmedName.length > 100) {
      setFormError("Ingresa el nombre de la mascota (entre 1 y 100 caracteres).");
      return;
    }
    if (trimmedName.includes("<") || trimmedName.includes(">")) {
      setFormError("El nombre no puede contener los caracteres '<' ni '>'.");
      return;
    }
    if (meaningfulDesc.length < 10 || trimmedDesc.length > 1500) {
      setFormError(
        "La descripción y señas particulares debe tener al menos 10 caracteres útiles (máximo 1500).",
      );
      return;
    }
    if (trimmedDesc.includes("<") || trimmedDesc.includes(">")) {
      setFormError("La descripción no puede contener los caracteres '<' ni '>'.");
      return;
    }
    if (!form.lostDate) {
      setFormError("Selecciona la fecha aproximada de extravío.");
      return;
    }
    if (form.lostDate > boliviaToday) {
      setFormError("La fecha de extravío no puede ser futura.");
      return;
    }
    if (meaningfulZone.length < 3 || trimmedZone.length > 255) {
      setFormError(
        "Indica la zona o lugar de extravío (entre 3 y 255 caracteres útiles).",
      );
      return;
    }
    if (trimmedZone.includes("<") || trimmedZone.includes(">")) {
      setFormError("La zona o lugar de extravío no puede contener los caracteres '<' ni '>'.");
      return;
    }
    if (
      trimmedPhone.length < 7 ||
      trimmedPhone.length > 30 ||
      !PHONE_PATTERN.test(trimmedPhone) ||
      trimmedPhone.replace(/\D/g, "").length < 7
    ) {
      setFormError(
        "Ingresa un teléfono o WhatsApp válido (mínimo 7 dígitos, solo números, espacios, guiones o '+' inicial).",
      );
      return;
    }
    let parsedReward: number | null = null;
    if (trimmedReward !== "") {
      const normalized = Number(trimmedReward.replace(",", "."));
      const rounded = Number(normalized.toFixed(2));
      if (!Number.isFinite(normalized) || rounded <= 0 || rounded > MAX_REWARD_AMOUNT) {
        setFormError(
          "La recompensa debe ser un monto entre Bs. 0.01 y Bs. 1,000,000.",
        );
        return;
      }
      parsedReward = rounded;
    }

    if (!editingReport && !selectedFile) {
      setPhotoError("Debes subir una fotografía obligatoria de la mascota.");
      return;
    }

    setSubmitting(true);
    try {
      let uploadedPhoto: UploadedLostPetPhoto | null = null;
      if (selectedFile) {
        setUploadProgress(0);
        uploadedPhoto = await uploadLostPetPhoto(selectedFile, (pct) => {
          setUploadProgress(pct);
        });
      }

      if (editingReport) {
        const updatePayload: LostPetUpdateRequest = {
          species: form.species,
          name: trimmedName,
          description: trimmedDesc,
          lost_date: form.lostDate,
          lost_zone: trimmedZone,
          contact_phone: trimmedPhone,
          reward_amount: parsedReward,
          latitude: form.latitude,
          longitude: form.longitude,
          ...(uploadedPhoto ?? {}),
        };
        const updated = await updateLostPetReport(editingReport.id, updatePayload);
        setReports((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        setStatusMessage(`Reporte de "${updated.name}" actualizado correctamente.`);
      } else {
        if (!uploadedPhoto) {
          throw new Error("Debes subir una fotografía de la mascota.");
        }
        const createPayload: LostPetCreateRequest = {
          species: form.species,
          name: trimmedName,
          description: trimmedDesc,
          lost_date: form.lostDate,
          lost_zone: trimmedZone,
          contact_phone: trimmedPhone,
          reward_amount: parsedReward,
          latitude: form.latitude,
          longitude: form.longitude,
          ...uploadedPhoto,
        };
        const created = await createLostPetReport(createPayload);
        setReports((prev) => [created, ...prev]);
        setStatusMessage(
          `Reporte de "${created.name}" publicado en Mascotas Extraviadas.`,
        );
      }

      setFormOpen(false);
      resetForm();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLostPetsLogin();
        return;
      }
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo guardar el reporte. Intenta nuevamente.",
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleCloseFoundDialog = () => {
    const dialog = foundDialogRef.current;
    if (dialog && dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
    setPetToMarkFound(null);
  };

  const handleConfirmMarkFound = async () => {
    if (!petToMarkFound) {
      return;
    }
    setMarkingFound(true);
    setErrorMessage(null);
    try {
      const updated = await markLostPetFound(petToMarkFound.id);
      setReports((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (editingReport?.id === updated.id) {
        setFormOpen(false);
        resetForm();
      }
      handleCloseFoundDialog();
      setStatusMessage(
        `¡Qué buena noticia! "${updated.name}" fue marcada como encontrada y retirada del tablero público.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLostPetsLogin();
        return;
      }
      handleCloseFoundDialog();
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos marcar la mascota como encontrada.",
      );
    } finally {
      setMarkingFound(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="m-0 font-display text-xl font-bold text-text-primary">
            Mis Mascotas Extraviadas
          </h2>
          <p className="mt-1 mb-0 text-sm text-text-secondary">
            Publica un reporte, actualiza sus datos mientras siga extraviada o márcala como
            encontrada cuando regrese a casa.
          </p>
        </div>

        {!formOpen && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            <PlusCircle aria-hidden="true" className="h-4 w-4" />
            <span>Reportar mascota extraviada</span>
          </button>
        )}
      </div>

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
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sos/30 bg-sos-soft p-4 text-sm font-medium text-sos-text"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadReports()}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-sos/30 bg-bg-surface px-3 py-1.5 text-xs font-semibold text-sos-text"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Reintentar</span>
          </button>
        </div>
      )}

      {formOpen && (
        <section className="rounded-3xl border border-primary/25 bg-bg-surface p-5 shadow-xs sm:p-6">
          <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <h3 className="m-0 font-display text-lg font-bold text-text-primary">
                {editingReport
                  ? `Editar reporte de "${editingReport.name}"`
                  : "Nuevo reporte de mascota extraviada"}
              </h3>
              <p className="mt-1 mb-0 text-xs text-text-secondary sm:text-sm">
                Los campos marcados con * son obligatorios. La recompensa y el pin en el mapa
                son opcionales; la recompensa solo será visible dentro del modal de detalles.
              </p>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              aria-label="Cerrar formulario"
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-bg-canvas text-text-secondary hover:bg-slate-200 hover:text-text-primary disabled:opacity-50"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-sos/30 bg-sos-soft p-3.5 text-sm font-medium text-sos-text"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="lost-pet-species"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Especie *
                </label>
                <select
                  id="lost-pet-species"
                  value={form.species}
                  disabled={submitting}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      species: event.target.value as LostPetSpecies,
                    }))
                  }
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary focus:border-primary focus:bg-bg-surface"
                >
                  <option value="PERRO">Perro</option>
                  <option value="GATO">Gato</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="lost-pet-name"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Nombre de la mascota *
                </label>
                <input
                  id="lost-pet-name"
                  type="text"
                  required
                  maxLength={100}
                  disabled={submitting}
                  value={form.name}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder="Ej. Toby"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
                />
              </div>

              <div>
                <label
                  htmlFor="lost-pet-date"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Fecha de extravío *
                </label>
                <input
                  id="lost-pet-date"
                  type="date"
                  required
                  max={boliviaToday}
                  disabled={submitting}
                  value={form.lostDate}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, lostDate: event.target.value }))
                  }
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary focus:border-primary focus:bg-bg-surface"
                />
              </div>

              <div>
                <label
                  htmlFor="lost-pet-phone"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Teléfono / WhatsApp de contacto *
                </label>
                <input
                  id="lost-pet-phone"
                  type="tel"
                  required
                  maxLength={30}
                  disabled={submitting}
                  value={form.contactPhone}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, contactPhone: event.target.value }))
                  }
                  placeholder="Ej. 71234567 o +591 71234567"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="lost-pet-zone"
                className="mb-1.5 block text-sm font-semibold text-text-primary"
              >
                Zona / lugar de extravío *
              </label>
              <input
                id="lost-pet-zone"
                type="text"
                required
                maxLength={255}
                disabled={submitting}
                value={form.lostZone}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, lostZone: event.target.value }))
                }
                placeholder="Ej. Zona Parque Bolívar, cerca de la fuente"
                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
              />
            </div>

            <div>
              <label
                htmlFor="lost-pet-description"
                className="mb-1.5 block text-sm font-semibold text-text-primary"
              >
                Descripción y señas particulares *
              </label>
              <textarea
                id="lost-pet-description"
                rows={4}
                required
                maxLength={1500}
                disabled={submitting}
                value={form.description}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, description: event.target.value }))
                }
                placeholder="Color, tamaño, collar, cicatrices, comportamiento o cualquier seña que ayude a identificarla."
                className="w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="lost-pet-photo"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Fotografía (1 sola imagen) {editingReport ? "(opcional cambiar)" : "*"}
                </label>
                <div className="space-y-2.5">
                  <input
                    ref={fileInputRef}
                    id="lost-pet-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={submitting}
                    onChange={handleFileChange}
                    className="block w-full cursor-pointer rounded-xl border border-border bg-bg-canvas px-3 py-2 text-xs text-text-secondary file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary hover:file:text-white"
                  />
                  <p className="m-0 text-xs text-text-secondary">
                    Formatos permitidos: JPG, PNG o WEBP (máximo {MAX_EVIDENCE_FILE_SIZE_MB} MB).
                    Se eliminan los metadatos de cámara automáticamente.
                  </p>
                  {selectedFile && (
                    <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-secondary-text">
                      <Upload aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>
                        {selectedFile.name} ({formatFileSize(selectedFile.size)})
                      </span>
                    </p>
                  )}
                  {uploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-primary transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <p className="tabular-nums m-0 text-[11px] font-medium text-text-secondary">
                        Subiendo fotografía... {uploadProgress}%
                      </p>
                    </div>
                  )}
                  {photoError && (
                    <p role="alert" className="m-0 text-xs font-semibold text-sos-text">
                      {photoError}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="lost-pet-reward"
                  className="mb-1.5 block text-sm font-semibold text-text-primary"
                >
                  Recompensa en Bs. (opcional)
                </label>
                <input
                  id="lost-pet-reward"
                  type="number"
                  min="1"
                  max="1000000"
                  step="0.01"
                  inputMode="decimal"
                  disabled={submitting}
                  value={form.rewardAmount}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, rewardAmount: event.target.value }))
                  }
                  placeholder="Dejar vacío si no aplica"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg-canvas px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-primary focus:bg-bg-surface"
                />
                <p className="mt-1.5 mb-0 text-xs text-text-secondary">
                  No se mostrará en la tarjeta pública; solo aparece al abrir el modal de detalles.
                </p>
              </div>
            </div>

            {previewUrl && (
              <div className="max-w-xs overflow-hidden rounded-2xl border border-border bg-bg-canvas">
                <img
                  src={previewUrl}
                  alt="Vista previa de la mascota"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
            )}

            <div className="rounded-2xl border border-border bg-bg-canvas p-4">
              <button
                type="button"
                aria-expanded={mapOpen}
                onClick={() => setMapOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-sm font-semibold text-text-primary"
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin aria-hidden="true" className="h-4 w-4 text-primary" />
                  <span>
                    Marcar ubicación aproximada en el mapa (opcional)
                    {form.latitude !== null && form.longitude !== null && (
                      <span className="ml-2 rounded-full bg-secondary-soft px-2 py-0.5 text-[11px] font-semibold text-secondary-text">
                        Pin fijado
                      </span>
                    )}
                  </span>
                </span>
                {mapOpen ? (
                  <ChevronUp aria-hidden="true" className="h-4 w-4 text-text-secondary" />
                ) : (
                  <ChevronDown aria-hidden="true" className="h-4 w-4 text-text-secondary" />
                )}
              </button>

              {mapOpen && (
                <div className="mt-4">
                  <IncidentLocationPicker
                    latitude={form.latitude}
                    longitude={form.longitude}
                    onChange={handleCoordsChange}
                    disabled={submitting}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-primary px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
              >
                <PawPrint aria-hidden="true" className="h-4 w-4" />
                <span>
                  {submitting
                    ? editingReport
                      ? "Guardando cambios..."
                      : "Publicando reporte..."
                    : editingReport
                      ? "Guardar cambios"
                      : "Publicar reporte"}
                </span>
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <div className="rounded-3xl border border-border bg-bg-surface p-8 text-center shadow-xs">
          <p className="m-0 text-sm font-medium text-text-secondary">
            Cargando tus reportes de mascotas extraviadas...
          </p>
        </div>
      ) : reports.length === 0 ? (
        <section className="rounded-3xl border border-border bg-bg-surface p-8 text-center shadow-xs">
          <PawPrint aria-hidden="true" className="mx-auto h-10 w-10 text-text-muted" />
          <h3 className="mt-3 mb-0 font-display text-lg font-bold text-text-primary">
            Aún no reportaste ninguna mascota extraviada
          </h3>
          <p className="mx-auto mt-1.5 mb-5 max-w-md text-sm text-text-secondary">
            Cuando publiques un reporte aparecerá aquí para que puedas actualizar sus datos o
            marcarla como encontrada.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            <PlusCircle aria-hidden="true" className="h-4 w-4" />
            <span>Crear mi primer reporte</span>
          </button>
        </section>
      ) : (
        <ul className="m-0 grid list-none gap-4 p-0">
          {reports.map((report) => {
            const statusMeta = LOST_PET_STATUS_META[report.status];
            const isEditable = report.status === "EXTRAVIADA";
            return (
              <li key={report.id}>
                <article className="overflow-hidden rounded-3xl border border-border bg-bg-surface shadow-xs">
                  <div className="flex flex-col sm:flex-row">
                    <div className="shrink-0 bg-bg-canvas sm:w-52">
                      <img
                        src={report.photo_url}
                        alt={`Fotografía de ${report.name}`}
                        className="aspect-[4/3] h-full w-full object-cover"
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusMeta.className}`}
                        >
                          {!isEditable && <Lock aria-hidden="true" className="h-3 w-3" />}
                          <span>{statusMeta.label}</span>
                        </span>

                        <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">
                          {LOST_PET_SPECIES_META[report.species].label}
                        </span>

                        {report.reward_amount !== null && (
                          <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-secondary-soft/70 px-2.5 py-0.5 text-xs font-semibold text-secondary-text">
                            <Gift aria-hidden="true" className="h-3 w-3" />
                            <span>{formatRewardBs(report.reward_amount)}</span>
                          </span>
                        )}
                      </div>

                      <h3 className="mt-2 mb-0 font-display text-lg font-bold text-text-primary">
                        {report.name}
                      </h3>

                      <p className="mt-1.5 mb-0 line-clamp-2 text-sm text-text-secondary">
                        {report.description}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-text-secondary">
                        <span className="tabular-nums inline-flex items-center gap-1.5">
                          <Calendar aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                          <span>Extravío: {formatDateOnlyDisplay(report.lost_date)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-secondary-text" />
                          <span>{report.lost_zone}</span>
                        </span>
                        <span className="tabular-nums inline-flex items-center gap-1.5">
                          <Phone aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                          <span>{report.contact_phone}</span>
                        </span>
                      </div>

                      {report.status === "ARCHIVADA" && (
                        <p className="mt-3 mb-0 rounded-xl border border-border bg-bg-canvas px-3 py-2 text-xs text-text-secondary">
                          <strong>Archivada por administración.</strong>
                          {report.archived_reason ? ` Motivo: ${report.archived_reason}` : ""}
                        </p>
                      )}

                      {isEditable ? (
                        <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
                          <button
                            type="button"
                            onClick={() => openEditForm(report)}
                            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-primary bg-primary-soft px-4 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-white sm:text-sm"
                          >
                            <Pencil aria-hidden="true" className="h-4 w-4" />
                            <span>Editar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPetToMarkFound(report)}
                            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-secondary px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 sm:text-sm"
                          >
                            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                            <span>Marcar como encontrada</span>
                          </button>
                        </div>
                      ) : (
                        <div className="mt-4 border-t border-border pt-3 text-xs font-medium text-text-secondary">
                          {report.status === "ENCONTRADA"
                            ? "Este reporte está archivado como encontrado y ya no admite ediciones."
                            : "Este reporte fue retirado por moderación y ya no es visible públicamente."}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={foundDialogRef}
        aria-labelledby="mark-found-dialog-title"
        onCancel={(event) => {
          if (markingFound) {
            event.preventDefault();
          }
        }}
        onClose={() => {
          if (foundDialogRef.current) {
            foundDialogRef.current.returnValue = "";
          }
          setPetToMarkFound(null);
        }}
        className="w-full max-w-md rounded-3xl border border-border bg-bg-surface p-6 text-text-primary shadow-xl"
      >
        <h2
          id="mark-found-dialog-title"
          className="m-0 font-display text-lg font-bold text-text-primary"
        >
          ¿Marcar a {petToMarkFound?.name ?? "la mascota"} como encontrada?
        </h2>
        <p className="mt-2 mb-0 text-sm leading-relaxed text-text-secondary">
          El reporte se archivará, dejará de mostrarse en la página pública de{" "}
          <strong>Mascotas Extraviadas</strong> y ya no podrá volver a editarse.
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            ref={cancelFoundButtonRef}
            type="button"
            autoFocus
            disabled={markingFound}
            onClick={handleCloseFoundDialog}
            className="inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={markingFound}
            onClick={() => void handleConfirmMarkFound()}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            <span>{markingFound ? "Archivando..." : "Sí, ya fue encontrada"}</span>
          </button>
        </div>
      </dialog>
    </div>
  );
}
