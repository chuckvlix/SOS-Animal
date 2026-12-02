import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Info,
  Lock,
  MapPin,
  Phone,
  Plus,
  Printer,
  Save,
  Scale,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  type ChangeEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getFilingAuthorityCenter } from "../data/centers";
import { findOffenseSheet } from "../data/offenseSheets";
import { ApiError } from "../services/api";
import {
  clearStoredAccessToken,
  fetchCurrentUser,
  isUserAuthenticated,
  updateMyProfile,
} from "../services/auth";
import {
  CI_EXTENSIONS,
  COMPLAINT_STATUS_META,
  DEFAULT_CI_EXTENSION,
  OFFENSE_MAIN_TYPE_META,
  TARGET_AUTHORITY_META,
  getCurrentLocalDateInputValue,
  openPresignedPdfDownload,
  splitCiNumber,
  splitFullName,
  toLocalDateInputValue,
} from "../services/complaintLabels";
import {
  attachComplaintEvidence,
  createDraftComplaint,
  fetchComplaintById,
  fetchComplaintPdfDownloadUrl,
  fetchComplaintPreview,
  fetchOffenseCategories,
  removeComplaintEvidence,
  submitComplaint,
  updateDraftComplaint,
} from "../services/complaints";
import {
  MAX_PHOTOS_PER_COMPLAINT,
  formatFileSize,
  inferEvidenceType,
  requestPresignedUpload,
  uploadFileToPresignedUrl,
  validateEvidenceFile,
} from "../services/storage";
import type {
  AccusedParty,
  CiExtension,
  ComplaintEvidenceRead,
  ComplaintPreviewResponse,
  ComplaintRead,
  ComplaintWitness,
  OffenseCategoryRead,
  OffenseMainType,
  TargetAuthority,
  UserRead,
} from "../types";
import IncidentLocationPicker from "./IncidentLocationPicker";

interface UploadItemState {
  localId: string;
  fileName: string;
  fileSizeBytes: number;
  progress: number;
  status: "uploading" | "error";
  errorMessage?: string;
}

interface AccusedRowState {
  id: string;
  firstName: string;
  lastName: string;
  address: string;
}

interface WitnessRowState {
  id: string;
  firstName: string;
  lastName: string;
}

interface AccusedRowErrors {
  firstName?: string;
  lastName?: string;
  address?: string;
}

interface WitnessRowErrors {
  firstName?: string;
  lastName?: string;
}

type FactFieldKey = "incidentDateLocal" | "incidentAddress" | "description" | "animalDescription";
type ProfileFieldKey =
  | "firstNames"
  | "lastNames"
  | "ciNumberOnly"
  | "domicileAddress"
  | "targetAuthority";
type WizardFieldKey = FactFieldKey | ProfileFieldKey;
type WizardFieldErrors = Partial<Record<WizardFieldKey, string>>;

const MAX_PARTY_ROWS = 20;

const STEP_LABELS = [
  "1. Tipificación",
  "2. Hechos",
  "3. Pruebas",
  "4. Denunciante y Revisión",
  "5. Emisión y Descarga",
] as const;

const CI_NUMBER_REGEX = /^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;

function makeRowId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyAccusedRow(): AccusedRowState {
  return { id: makeRowId("accused"), firstName: "", lastName: "", address: "" };
}

function createEmptyWitnessRow(): WitnessRowState {
  return { id: makeRowId("witness"), firstName: "", lastName: "" };
}

function countDigits(value: string): number {
  let count = 0;
  for (const ch of value) {
    if (ch >= "0" && ch <= "9") {
      count += 1;
    }
  }
  return count;
}

function redirectToLoginWithNext(): void {
  const nextPath = window.location.pathname + window.location.search;
  window.location.replace(`/login?next=${encodeURIComponent(nextPath)}`);
}

function validateFieldValue(field: WizardFieldKey, rawValue: string): string | undefined {
  switch (field) {
    case "incidentDateLocal": {
      if (!rawValue) {
        return "Indica la fecha aproximada en que ocurrió el hecho.";
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
        return "La fecha del hecho no es válida.";
      }
      if (rawValue > getCurrentLocalDateInputValue()) {
        return "La fecha del hecho no puede estar en el futuro.";
      }
      return undefined;
    }
    case "incidentAddress": {
      const cleanIncidentAddress = rawValue.trim();
      const meaningfulAddress = cleanIncidentAddress.replace(/\s+/g, " ");
      if (
        meaningfulAddress.length < 5 ||
        cleanIncidentAddress.length > 255 ||
        cleanIncidentAddress.includes("<") ||
        cleanIncidentAddress.includes(">")
      ) {
        return "Describe el lugar del hecho (entre 5 y 255 caracteres sin '<' ni '>').";
      }
      return undefined;
    }
    case "description": {
      const cleanDescription = rawValue.trim();
      const meaningfulDescription = cleanDescription.replace(/\s+/g, " ");
      if (
        meaningfulDescription.length < 10 ||
        cleanDescription.length > 5000 ||
        cleanDescription.includes("<") ||
        cleanDescription.includes(">")
      ) {
        return "El relato de los hechos debe tener al menos 10 caracteres útiles (máximo 5000) y sin '<' ni '>'.";
      }
      return undefined;
    }
    case "animalDescription": {
      const cleanAnimal = rawValue.trim();
      const meaningfulAnimal = cleanAnimal.replace(/\s+/g, " ");
      if (
        meaningfulAnimal.length < 15 ||
        cleanAnimal.length > 1000 ||
        cleanAnimal.includes("<") ||
        cleanAnimal.includes(">")
      ) {
        return "Describe al animal o animales afectados (al menos 15 caracteres útiles, máximo 1000 y sin '<' ni '>').";
      }
      return undefined;
    }
    case "firstNames": {
      const clean = rawValue.trim();
      if (clean.length < 2 || clean.length > 75 || clean.includes("<") || clean.includes(">")) {
        return "Ingresa tu(s) nombre(s) (entre 2 y 75 caracteres, sin '<' ni '>').";
      }
      return undefined;
    }
    case "lastNames": {
      const clean = rawValue.trim();
      if (clean.length < 2 || clean.length > 75 || clean.includes("<") || clean.includes(">")) {
        return "Ingresa tu(s) apellido(s) (entre 2 y 75 caracteres, sin '<' ni '>').";
      }
      return undefined;
    }
    case "ciNumberOnly": {
      const cleanCi = rawValue.trim();
      if (
        cleanCi.length < 4 ||
        cleanCi.length > 24 ||
        !CI_NUMBER_REGEX.test(cleanCi) ||
        countDigits(cleanCi) < 4
      ) {
        return "Ingresa un Nro. de C.I. válido (mínimo 4 dígitos, ejemplo: 7482910).";
      }
      return undefined;
    }
    case "domicileAddress": {
      const cleanDomicile = rawValue.trim();
      if (
        cleanDomicile.length < 5 ||
        cleanDomicile.length > 255 ||
        cleanDomicile.includes("<") ||
        cleanDomicile.includes(">")
      ) {
        return "Ingresa tu domicilio real completo (entre 5 y 255 caracteres).";
      }
      return undefined;
    }
    case "targetAuthority": {
      if (rawValue !== "FISCALIA" && rawValue !== "FELCDA") {
        return "Selecciona la instancia a la cual dirigirás la denuncia (Fiscalía o FELCDA).";
      }
      return undefined;
    }
  }
}

function hydrateAccusedRows(complaint: ComplaintRead): AccusedRowState[] {
  if (complaint.accused_parties && complaint.accused_parties.length > 0) {
    return complaint.accused_parties.map((party) => ({
      id: makeRowId("accused"),
      firstName: party.first_name ?? "",
      lastName: party.last_name ?? "",
      address: party.address ?? "",
    }));
  }
  if (complaint.accused_name && complaint.accused_name !== "Autor o autores") {
    return [
      {
        id: makeRowId("accused"),
        firstName: complaint.accused_name,
        lastName: "",
        address: complaint.accused_address ?? "",
      },
    ];
  }
  return [createEmptyAccusedRow()];
}

function hydrateWitnessRows(complaint: ComplaintRead): WitnessRowState[] {
  if (complaint.witnesses && complaint.witnesses.length > 0) {
    return complaint.witnesses.map((witness) => ({
      id: makeRowId("witness"),
      firstName: witness.first_name ?? "",
      lastName: witness.last_name ?? "",
    }));
  }
  return [createEmptyWitnessRow()];
}

interface FilingAddressCardProps {
  authority: TargetAuthority | null;
}

function FilingAddressCard({ authority }: FilingAddressCardProps) {
  const center = authority ? getFilingAuthorityCenter(authority) : null;

  if (!center) {
    return (
      <div className="mt-6 rounded-2xl border border-primary/20 bg-primary-soft/45 p-5">
        <h3 className="m-0 font-display text-sm font-bold text-text-primary">
          ¿Dónde presentar este Documento de Denuncia de manera presencial?
        </h3>
        <p className="mt-2 mb-0 text-xs leading-relaxed text-text-secondary">
          Imprime el documento completo, fírmalo junto con una fotocopia de tu Cédula de Identidad y preséntalo ante{" "}
          <strong>Fiscalía Departamental de Chuquisaca</strong> o <strong>FELCDA (Policía Boliviana)</strong>.
        </p>
      </div>
    );
  }

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${center.latitude},${center.longitude}`,
  )}`;

  return (
    <div className="mt-6 rounded-2xl border border-primary/25 bg-primary-soft/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
            <Building2 aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-primary">
              Presentación presencial · Instancia elegida
            </p>
            <h3 className="mt-0.5 mb-0 font-display text-base font-bold text-text-primary">
              {center.name}
            </h3>
          </div>
        </div>
        <span className="rounded-full border border-primary/20 bg-bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-primary">
          {center.categoryLabel}
        </span>
      </div>

      <dl className="m-0 mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        <div className="flex items-start gap-2">
          <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <dt className="font-semibold text-text-secondary">Dirección exacta</dt>
            <dd className="m-0 mt-0.5 font-medium text-text-primary">
              {center.address}
              {center.reference ? ` (${center.reference})` : ""}
            </dd>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <dt className="font-semibold text-text-secondary">Horario de atención</dt>
            <dd className="m-0 mt-0.5 font-medium text-text-primary">{center.openingHours}</dd>
          </div>
        </div>

        {center.phones.length > 0 && (
          <div className="flex items-start gap-2">
            <Phone aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div>
              <dt className="font-semibold text-text-secondary">Teléfonos de contacto</dt>
              <dd className="tabular-nums m-0 mt-0.5 font-medium text-text-primary">
                {center.phones.join(" · ")}
              </dd>
            </div>
          </div>
        )}
      </dl>

      <ol className="mt-4 mb-0 list-decimal space-y-1 border-t border-primary/15 pt-3 pl-4 text-xs leading-relaxed text-text-secondary">
        <li>Imprime o descarga el Documento de Denuncia completo (incluye el Anexo Fotográfico al final).</li>
        <li>Fírmalo al pie y adjunta fotocopia de tu Cédula de Identidad.</li>
        <li>
          Preséntalo en <strong>{center.name}</strong> ({center.address}). SOS Animal no realiza seguimiento procesal posterior dentro de la plataforma.
        </li>
      </ol>

      <div className="mt-4 flex flex-wrap gap-2.5">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-3.5 py-2 text-xs font-semibold text-primary no-underline hover:bg-primary-soft"
        >
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Abrir ubicación en Google Maps</span>
        </a>
        <a
          href="/centros-de-atencion"
          className="inline-flex min-h-[40px] items-center rounded-xl border border-border bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary no-underline hover:bg-bg-canvas"
        >
          Ver mapa y centros en Sucre
        </a>
      </div>
    </div>
  );
}

export default function ComplaintWizardIsland() {
  const [initializing, setInitializing] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<UserRead | null>(null);
  const [categories, setCategories] = useState<OffenseCategoryRead[]>([]);

  const [step, setStep] = useState(1);
  const [selectedMainType, setSelectedMainType] = useState<OffenseMainType | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);

  const [incidentDateLocal, setIncidentDateLocal] = useState(getCurrentLocalDateInputValue);
  const [incidentAddress, setIncidentAddress] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [accusedRows, setAccusedRows] = useState<AccusedRowState[]>(() => [createEmptyAccusedRow()]);
  const [accusedRowErrors, setAccusedRowErrors] = useState<Record<string, AccusedRowErrors>>({});
  const [animalDescription, setAnimalDescription] = useState("");
  const [description, setDescription] = useState("");

  const [witnessRows, setWitnessRows] = useState<WitnessRowState[]>(() => [createEmptyWitnessRow()]);
  const [witnessRowErrors, setWitnessRowErrors] = useState<Record<string, WitnessRowErrors>>({});

  const [firstNames, setFirstNames] = useState("");
  const [lastNames, setLastNames] = useState("");
  const [ciNumberOnly, setCiNumberOnly] = useState("");
  const [ciExtension, setCiExtension] = useState<CiExtension>(DEFAULT_CI_EXTENSION);
  const [domicileAddress, setDomicileAddress] = useState("");
  const [targetAuthority, setTargetAuthority] = useState<TargetAuthority | null>(null);

  const [draftComplaint, setDraftComplaint] = useState<ComplaintRead | null>(null);
  const [alreadySubmittedView, setAlreadySubmittedView] = useState<ComplaintRead | null>(null);
  const [evidences, setEvidences] = useState<ComplaintEvidenceRead[]>([]);
  const [localThumbnails, setLocalThumbnails] = useState<Record<string, string>>({});
  const [uploadQueue, setUploadQueue] = useState<UploadItemState[]>([]);
  const [removingEvidenceId, setRemovingEvidenceId] = useState<string | null>(null);

  const [stepError, setStepError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<WizardFieldErrors>({});
  const [stepStatusMessage, setStepStatusMessage] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState<ComplaintPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [submittingFinal, setSubmittingFinal] = useState(false);
  const [submittedComplaint, setSubmittedComplaint] = useState<ComplaintRead | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const stepErrorRef = useRef<HTMLDivElement>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const cancelConfirmButtonRef = useRef<HTMLButtonElement>(null);
  const finalPreviewIframeRef = useRef<HTMLIFrameElement>(null);
  const hasMovedStepRef = useRef(false);
  const draftSavePromiseRef = useRef<Promise<ComplaintRead | null> | null>(null);
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());

  const incidentDateInputRef = useRef<HTMLInputElement>(null);
  const incidentAddressInputRef = useRef<HTMLInputElement>(null);
  const descriptionInputRef = useRef<HTMLTextAreaElement>(null);
  const animalDescriptionInputRef = useRef<HTMLTextAreaElement>(null);
  const firstNamesInputRef = useRef<HTMLInputElement>(null);
  const lastNamesInputRef = useRef<HTMLInputElement>(null);
  const ciInputRef = useRef<HTMLInputElement>(null);
  const domicileInputRef = useRef<HTMLInputElement>(null);
  const authorityFieldsetRef = useRef<HTMLFieldSetElement>(null);
  const accusedFirstNameRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const witnessInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    const objectUrls = createdObjectUrlsRef.current;
    return () => {
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
      objectUrls.clear();
    };
  }, []);

  const hydrateUserFields = useCallback((user: UserRead) => {
    const parsedName = splitFullName(user.full_name ?? "");
    const parsedCi = splitCiNumber(user.ci_number);
    setFirstNames(parsedName.firstNames);
    setLastNames(parsedName.lastNames);
    setCiNumberOnly(parsedCi.number);
    setCiExtension(parsedCi.extension);
    setDomicileAddress(user.address ?? "");
  }, []);

  useEffect(() => {
    if (!isUserAuthenticated()) {
      redirectToLoginWithNext();
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const draftParam = params.get("draft")?.trim() || null;

    let cancelled = false;
    (async () => {
      try {
        const [user, catalog] = await Promise.all([
          fetchCurrentUser(),
          fetchOffenseCategories(),
        ]);
        if (cancelled) {
          return;
        }

        setCurrentUser(user);
        setCategories(catalog);
        hydrateUserFields(user);

        if (draftParam) {
          try {
            const loaded = await fetchComplaintById(draftParam);
            if (cancelled) {
              return;
            }
            if (loaded.is_immutable || loaded.status !== "BORRADOR") {
              setAlreadySubmittedView(loaded);
              setInitializing(false);
              return;
            }
            setDraftComplaint(loaded);
            setEvidences(loaded.evidences ?? []);
            const matchedCat = catalog.find((item) => item.id === loaded.offense_category_id);
            if (matchedCat) {
              setSelectedMainType(matchedCat.main_type);
              setSelectedCategoryId(matchedCat.id);
            } else if (loaded.offense_category) {
              setSelectedMainType(loaded.offense_category.main_type);
              setSelectedCategoryId(loaded.offense_category.id);
            }
            setIncidentDateLocal(toLocalDateInputValue(loaded.incident_date));
            setIncidentAddress(loaded.incident_address);
            setLatitude(loaded.latitude);
            setLongitude(loaded.longitude);
            setMapExpanded(loaded.latitude !== null && loaded.longitude !== null);
            setAccusedRows(hydrateAccusedRows(loaded));
            setWitnessRows(hydrateWitnessRows(loaded));
            setTargetAuthority(loaded.target_authority ?? null);
            setAnimalDescription(loaded.animal_description ?? "");
            setDescription(loaded.description);
            setStep(2);
            setDraftWarning(
              "Borrador recuperado. Revisa cada paso antes de emitir el Documento de Denuncia.",
            );
          } catch (draftErr) {
            if (cancelled) {
              return;
            }
            if (draftErr instanceof ApiError && draftErr.status === 401) {
              clearStoredAccessToken();
              redirectToLoginWithNext();
              return;
            }
            setDraftWarning(
              "No pudimos cargar el borrador solicitado. Puedes iniciar una nueva denuncia desde el Paso 1.",
            );
          }
        }

        setInitializing(false);
      } catch (err) {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAccessToken();
          redirectToLoginWithNext();
          return;
        }
        setLoadError(
          err instanceof Error && err.message
            ? err.message
            : "No pudimos cargar el asistente de denuncias.",
        );
        setInitializing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrateUserFields]);

  useEffect(() => {
    if (!hasMovedStepRef.current) {
      hasMovedStepRef.current = true;
      return;
    }
    stepHeadingRef.current?.focus();
  }, [step]);

  const invalidatePreview = useCallback(() => {
    setPreviewData(null);
    setPreviewError(false);
  }, []);

  const loadHtmlPreview = useCallback(async (complaintId: string): Promise<void> => {
    setLoadingPreview(true);
    setPreviewError(false);
    setStepError(null);
    try {
      const preview = await fetchComplaintPreview(complaintId);
      setPreviewData(preview);
    } catch (err) {
      setPreviewError(true);
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return;
      }
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos generar la vista previa del Documento de Denuncia.",
      );
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    if (
      (step === 4 || step === 5) &&
      draftComplaint &&
      !previewData &&
      !loadingPreview &&
      !previewError
    ) {
      void loadHtmlPreview(draftComplaint.id);
    }
  }, [step, draftComplaint, previewData, loadingPreview, previewError, loadHtmlPreview]);

  useEffect(() => {
    if (alreadySubmittedView && !previewData && !loadingPreview && !previewError) {
      void loadHtmlPreview(alreadySubmittedView.id);
    }
  }, [alreadySubmittedView, previewData, loadingPreview, previewError, loadHtmlPreview]);

  const filteredCategories = useMemo(() => {
    if (!selectedMainType) {
      return [];
    }
    return categories.filter((item) => item.main_type === selectedMainType);
  }, [categories, selectedMainType]);

  const selectedCategory = useMemo(() => {
    if (selectedCategoryId === null) {
      return null;
    }
    return categories.find((item) => item.id === selectedCategoryId) ?? null;
  }, [categories, selectedCategoryId]);

  const selectedSheet = useMemo(() => {
    return findOffenseSheet(selectedCategory?.subtype_name);
  }, [selectedCategory]);

  const isStep4Ready = useMemo(() => {
    return (
      !validateFieldValue("firstNames", firstNames) &&
      !validateFieldValue("lastNames", lastNames) &&
      !validateFieldValue("ciNumberOnly", ciNumberOnly) &&
      !validateFieldValue("domicileAddress", domicileAddress) &&
      !validateFieldValue("targetAuthority", targetAuthority ?? "")
    );
  }, [firstNames, lastNames, ciNumberOnly, domicileAddress, targetAuthority]);

  const clearFieldError = (field: WizardFieldKey) => {
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const focusWizardField = (field: WizardFieldKey) => {
    const refMap: Record<WizardFieldKey, HTMLElement | null> = {
      incidentDateLocal: incidentDateInputRef.current,
      incidentAddress: incidentAddressInputRef.current,
      description: descriptionInputRef.current,
      animalDescription: animalDescriptionInputRef.current,
      firstNames: firstNamesInputRef.current,
      lastNames: lastNamesInputRef.current,
      ciNumberOnly: ciInputRef.current,
      domicileAddress: domicileInputRef.current,
      targetAuthority: authorityFieldsetRef.current,
    };
    const target = refMap[field];
    target?.focus();
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const focusStepError = () => {
    window.requestAnimationFrame(() => {
      stepErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      stepErrorRef.current?.focus({ preventScroll: true });
    });
  };

  const goToStep = (nextStep: number) => {
    setStepError(null);
    setFieldErrors({});
    setAccusedRowErrors({});
    setWitnessRowErrors({});
    setStepStatusMessage(null);
    setStep(nextStep);
  };

  const handleStepperJump = async (targetStep: number) => {
    if (targetStep === step || savingDraft || savingProfile) {
      return;
    }

    if (
      step === 1 &&
      targetStep >= 3 &&
      draftComplaint &&
      selectedCategoryId !== draftComplaint.offense_category_id
    ) {
      const saved = await persistDraftFacts();
      if (!saved) {
        return;
      }
    } else if (step === 2 && targetStep >= 3) {
      const saved = await persistDraftFacts();
      if (!saved) {
        return;
      }
    } else if (step === 3 && targetStep >= 4) {
      const activeUploads = uploadQueue.some((item) => item.status === "uploading");
      if (activeUploads) {
        setStepError("Espera a que termine la subida de fotografías antes de continuar.");
        focusStepError();
        return;
      }
      const saved = await persistDraftWitnesses();
      if (!saved) {
        return;
      }
      invalidatePreview();
    }

    goToStep(targetStep);
  };

  const validateAccusedRows = (): {
    parties: AccusedParty[] | null;
    message: string | null;
    focusRowId: string | null;
  } => {
    const rowErrors: Record<string, AccusedRowErrors> = {};
    const parties: AccusedParty[] = [];
    let firstMessage: string | null = null;
    let focusRowId: string | null = null;

    for (const row of accusedRows) {
      const first = row.firstName.trim();
      const last = row.lastName.trim();
      const addr = row.address.trim();
      if (!first && !last && !addr) {
        continue;
      }

      const errs: AccusedRowErrors = {};
      if (!first) {
        errs.firstName = "Ingresa el nombre del denunciado o deja toda la fila vacía.";
      } else if (first.length > 100 || first.includes("<") || first.includes(">")) {
        errs.firstName = "El nombre debe tener entre 1 y 100 caracteres sin '<' ni '>'.";
      }

      if (last && (last.length > 100 || last.includes("<") || last.includes(">"))) {
        errs.lastName = "El apellido debe tener hasta 100 caracteres sin '<' ni '>'.";
      }
      if (addr && (addr.length > 255 || addr.includes("<") || addr.includes(">"))) {
        errs.address = "El domicilio debe tener hasta 255 caracteres sin '<' ni '>'.";
      }

      if (errs.firstName || errs.lastName || errs.address) {
        rowErrors[row.id] = errs;
        if (!firstMessage) {
          firstMessage = errs.firstName ?? errs.lastName ?? errs.address ?? null;
          focusRowId = row.id;
        }
        continue;
      }

      parties.push({
        first_name: first,
        last_name: last || null,
        address: addr || null,
      });
    }

    setAccusedRowErrors(rowErrors);
    if (firstMessage) {
      return { parties: null, message: firstMessage, focusRowId };
    }
    return { parties, message: null, focusRowId: null };
  };

  const validateWitnessRows = (): {
    witnesses: ComplaintWitness[] | null;
    message: string | null;
    focusInputKey: string | null;
  } => {
    const rowErrors: Record<string, WitnessRowErrors> = {};
    const witnesses: ComplaintWitness[] = [];
    let firstMessage: string | null = null;
    let focusInputKey: string | null = null;

    for (const row of witnessRows) {
      const first = row.firstName.trim();
      const last = row.lastName.trim();
      if (!first && !last) {
        continue;
      }

      const errs: WitnessRowErrors = {};
      if (!first) {
        errs.firstName = "Ingresa el nombre del testigo.";
      } else if (first.length > 100 || first.includes("<") || first.includes(">")) {
        errs.firstName = "El nombre debe tener entre 1 y 100 caracteres sin '<' ni '>'.";
      }

      if (!last) {
        errs.lastName = "Ingresa el apellido del testigo.";
      } else if (last.length > 100 || last.includes("<") || last.includes(">")) {
        errs.lastName = "El apellido debe tener entre 1 y 100 caracteres sin '<' ni '>'.";
      }

      if (errs.firstName || errs.lastName) {
        rowErrors[row.id] = errs;
        if (!firstMessage) {
          firstMessage = errs.firstName ?? errs.lastName ?? null;
          focusInputKey = errs.firstName ? `${row.id}:first` : `${row.id}:last`;
        }
        continue;
      }

      witnesses.push({ first_name: first, last_name: last });
    }

    setWitnessRowErrors(rowErrors);
    if (firstMessage) {
      return { witnesses: null, message: firstMessage, focusInputKey };
    }
    return { witnesses, message: null, focusInputKey: null };
  };

  const validateFactInputs = (): {
    message: string | null;
    firstInvalidField: FactFieldKey | null;
  } => {
    const fieldsToCheck: [FactFieldKey, string][] = [
      ["incidentDateLocal", incidentDateLocal],
      ["incidentAddress", incidentAddress],
      ["description", description],
      ["animalDescription", animalDescription],
    ];

    const errors: WizardFieldErrors = {};
    let firstInvalidField: FactFieldKey | null = null;
    let firstMessage: string | null = null;

    for (const [key, value] of fieldsToCheck) {
      const error = validateFieldValue(key, value);
      if (error) {
        errors[key] = error;
        if (!firstInvalidField) {
          firstInvalidField = key;
          firstMessage = error;
        }
      }
    }

    setFieldErrors((prev) => ({
      ...prev,
      incidentDateLocal: errors.incidentDateLocal,
      incidentAddress: errors.incidentAddress,
      description: errors.description,
      animalDescription: errors.animalDescription,
    }));

    if (firstMessage) {
      return { message: firstMessage, firstInvalidField };
    }

    if (!selectedCategoryId) {
      return {
        message: "Selecciona una tipificación y modalidad válida en el Paso 1 antes de guardar.",
        firstInvalidField: null,
      };
    }

    if ((latitude === null) !== (longitude === null)) {
      return {
        message: "Las coordenadas GPS deben completarse o limpiarse en conjunto.",
        firstInvalidField: null,
      };
    }

    return { message: null, firstInvalidField: null };
  };

  const validateStep4Inputs = (): {
    message: string | null;
    firstInvalidField: ProfileFieldKey | null;
  } => {
    const fieldsToCheck: [ProfileFieldKey, string][] = [
      ["firstNames", firstNames],
      ["lastNames", lastNames],
      ["ciNumberOnly", ciNumberOnly],
      ["domicileAddress", domicileAddress],
      ["targetAuthority", targetAuthority ?? ""],
    ];

    const errors: WizardFieldErrors = {};
    let firstInvalidField: ProfileFieldKey | null = null;
    let firstMessage: string | null = null;

    for (const [key, value] of fieldsToCheck) {
      const error = validateFieldValue(key, value);
      if (error) {
        errors[key] = error;
        if (!firstInvalidField) {
          firstInvalidField = key;
          firstMessage = error;
        }
      }
    }

    setFieldErrors((prev) => ({
      ...prev,
      firstNames: errors.firstNames,
      lastNames: errors.lastNames,
      ciNumberOnly: errors.ciNumberOnly,
      domicileAddress: errors.domicileAddress,
      targetAuthority: errors.targetAuthority,
    }));

    return { message: firstMessage, firstInvalidField };
  };

  const persistDraftFacts = async (): Promise<ComplaintRead | null> => {
    if (draftSavePromiseRef.current) {
      return draftSavePromiseRef.current;
    }

    const { message: validationMsg, firstInvalidField } = validateFactInputs();
    if (validationMsg) {
      setStepError(validationMsg);
      if (firstInvalidField) {
        focusWizardField(firstInvalidField);
      } else {
        focusStepError();
      }
      return null;
    }

    const { parties, message: accusedMsg, focusRowId } = validateAccusedRows();
    if (accusedMsg || parties === null) {
      setStepError(accusedMsg ?? "Revisa los datos de los denunciados.");
      if (focusRowId) {
        accusedFirstNameRefs.current[focusRowId]?.focus();
        accusedFirstNameRefs.current[focusRowId]?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } else {
        focusStepError();
      }
      return null;
    }

    if (!selectedCategoryId) {
      return null;
    }

    const task = (async (): Promise<ComplaintRead | null> => {
      setSavingDraft(true);
      setStepError(null);
      setStepStatusMessage(null);

      try {
        const payload = {
          offense_category_id: selectedCategoryId,
          incident_date: incidentDateLocal,
          incident_address: incidentAddress.trim(),
          latitude,
          longitude,
          accused_parties: parties,
          animal_description: animalDescription.trim(),
          description: description.trim(),
        };

        const saved = draftComplaint
          ? await updateDraftComplaint(draftComplaint.id, payload)
          : await createDraftComplaint(payload);

        setDraftComplaint(saved);
        setEvidences(saved.evidences ?? evidences);
        invalidatePreview();

        const nextUrl = `/denunciar?draft=${encodeURIComponent(saved.id)}`;
        if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
          window.history.replaceState(null, "", nextUrl);
        }

        return saved;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAccessToken();
          redirectToLoginWithNext();
          return null;
        }
        setStepError(
          err instanceof Error && err.message
            ? err.message
            : "No se pudo guardar el borrador de la denuncia.",
        );
        focusStepError();
        return null;
      } finally {
        setSavingDraft(false);
        draftSavePromiseRef.current = null;
      }
    })();

    draftSavePromiseRef.current = task;
    return task;
  };

  const persistDraftWitnesses = async (): Promise<ComplaintRead | null> => {
    if (!draftComplaint) {
      return null;
    }
    const { witnesses, message: witnessMsg, focusInputKey } = validateWitnessRows();
    if (witnessMsg || witnesses === null) {
      setStepError(witnessMsg ?? "Revisa los datos de los testigos.");
      if (focusInputKey) {
        witnessInputRefs.current[focusInputKey]?.focus();
        witnessInputRefs.current[focusInputKey]?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } else {
        focusStepError();
      }
      return null;
    }

    setSavingDraft(true);
    setStepError(null);
    setStepStatusMessage(null);
    try {
      const updated = await updateDraftComplaint(draftComplaint.id, { witnesses });
      setDraftComplaint(updated);
      setEvidences(updated.evidences ?? evidences);
      invalidatePreview();
      return updated;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return null;
      }
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No se pudieron guardar los testigos en el borrador.",
      );
      focusStepError();
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const persistProfileAndAuthority = async (
    authorityOverride?: TargetAuthority,
  ): Promise<{ user: UserRead; complaint: ComplaintRead } | null> => {
    if (!draftComplaint) {
      return null;
    }

    const activeAuthority = authorityOverride ?? targetAuthority;
    const { message: validationMsg, firstInvalidField } = validateStep4Inputs();
    if (validationMsg && !authorityOverride) {
      setStepError(validationMsg);
      if (firstInvalidField) {
        focusWizardField(firstInvalidField);
      } else {
        focusStepError();
      }
      return null;
    }

    if (authorityOverride) {
      const profileError =
        validateFieldValue("firstNames", firstNames) ||
        validateFieldValue("lastNames", lastNames) ||
        validateFieldValue("ciNumberOnly", ciNumberOnly) ||
        validateFieldValue("domicileAddress", domicileAddress);
      if (profileError) {
        setSavingProfile(true);
        setStepError(null);
        try {
          const updatedComplaint = await updateDraftComplaint(draftComplaint.id, {
            target_authority: authorityOverride,
          });
          setDraftComplaint(updatedComplaint);
          invalidatePreview();
          return currentUser ? { user: currentUser, complaint: updatedComplaint } : null;
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            clearStoredAccessToken();
            redirectToLoginWithNext();
            return null;
          }
          setStepError(
            err instanceof Error && err.message
              ? err.message
              : "No pudimos actualizar la instancia destinataria.",
          );
          return null;
        } finally {
          setSavingProfile(false);
        }
      }
    }

    const composedFullName = `${firstNames.trim()} ${lastNames.trim()}`.replace(/\s+/g, " ").trim();
    const composedCi = `${ciNumberOnly.trim()} ${ciExtension}`.trim();
    const nextDomicile = domicileAddress.trim();

    if (composedFullName.length > 150) {
      setFieldErrors((prev) => ({
        ...prev,
        lastNames: "El nombre completo combinado no puede superar 150 caracteres.",
      }));
      setStepError("El nombre completo combinado no puede superar 150 caracteres.");
      focusWizardField("lastNames");
      return null;
    }
    if (composedCi.length > 30) {
      setFieldErrors((prev) => ({
        ...prev,
        ciNumberOnly: "El Nro. de C.I. junto con la extensión no puede superar 30 caracteres.",
      }));
      setStepError("El Nro. de C.I. junto con la extensión no puede superar 30 caracteres.");
      focusWizardField("ciNumberOnly");
      return null;
    }

    setSavingProfile(true);
    setStepError(null);
    try {
      let nextUser = currentUser;
      const needsProfileUpdate =
        !currentUser ||
        currentUser.full_name !== composedFullName ||
        currentUser.ci_number !== composedCi ||
        currentUser.address !== nextDomicile;

      if (needsProfileUpdate) {
        nextUser = await updateMyProfile({
          full_name: composedFullName,
          ci_number: composedCi,
          address: nextDomicile,
        });
        setCurrentUser(nextUser);
      }

      let nextComplaint = draftComplaint;
      if (activeAuthority && draftComplaint.target_authority !== activeAuthority) {
        nextComplaint = await updateDraftComplaint(draftComplaint.id, {
          target_authority: activeAuthority,
        });
        setDraftComplaint(nextComplaint);
      }

      invalidatePreview();
      if (!nextUser) {
        return null;
      }
      return { user: nextUser, complaint: nextComplaint };
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return null;
      }
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos guardar tus datos o la instancia destinataria.",
      );
      focusStepError();
      return null;
    } finally {
      setSavingProfile(false);
    }
  };

  const handleContinueFromStep1 = () => {
    if (!selectedMainType || !selectedCategoryId) {
      setStepError("Selecciona si se trata de Maltrato o Biocidio y elige la modalidad específica.");
      focusStepError();
      return;
    }
    goToStep(2);
  };

  const handleSaveDraftFactsClick = async () => {
    const saved = await persistDraftFacts();
    if (saved) {
      setStepStatusMessage(
        "Borrador guardado. Puedes continuar al Paso 3 o retomarlo luego desde Mis Denuncias.",
      );
    }
  };

  const handleContinueToStep3 = async () => {
    const saved = await persistDraftFacts();
    if (!saved) {
      return;
    }
    goToStep(3);
  };

  const handleSaveWitnessesClick = async () => {
    const saved = await persistDraftWitnesses();
    if (saved) {
      setStepStatusMessage("Pruebas y testigos guardados en tu borrador.");
    }
  };

  const handlePhotoSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) {
      return;
    }

    setStepError(null);
    setStepStatusMessage(null);

    const remainingSlots = MAX_PHOTOS_PER_COMPLAINT - evidences.length;
    if (remainingSlots <= 0) {
      setStepError(
        `Ya adjuntaste el máximo de ${MAX_PHOTOS_PER_COMPLAINT} fotografías para el Anexo Fotográfico.`,
      );
      focusStepError();
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setStepError(
        `Solo puedes adjuntar ${remainingSlots} fotografía(s) más (máximo ${MAX_PHOTOS_PER_COMPLAINT} en total). Se procesarán las primeras ${remainingSlots}.`,
      );
    }

    let activeDraft = draftComplaint;
    if (!activeDraft) {
      activeDraft = await persistDraftFacts();
      if (!activeDraft) {
        setStepError((prev) =>
          prev
            ? `Antes de adjuntar fotografías: ${prev}`
            : "Completa los hechos en el Paso 2 antes de subir fotografías.",
        );
        return;
      }
    }

    for (const file of filesToProcess) {
      const localId = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let validated: ReturnType<typeof validateEvidenceFile>;
      try {
        validated = validateEvidenceFile(file);
      } catch (err) {
        setUploadQueue((prev) => [
          ...prev,
          {
            localId,
            fileName: file.name,
            fileSizeBytes: file.size,
            progress: 0,
            status: "error",
            errorMessage: err instanceof Error ? err.message : "Fotografía no válida.",
          },
        ]);
        continue;
      }

      setUploadQueue((prev) => [
        ...prev,
        {
          localId,
          fileName: file.name,
          fileSizeBytes: validated.sizeBytes,
          progress: 5,
          status: "uploading",
        },
      ]);

      try {
        const presigned = await requestPresignedUpload({
          mime_type: validated.mimeType,
          file_size_bytes: validated.sizeBytes,
        });

        await uploadFileToPresignedUrl(presigned.upload_url, file, validated.mimeType, (percent) => {
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.localId === localId ? { ...item, progress: Math.max(5, percent) } : item,
            ),
          );
        });

        const attached = await attachComplaintEvidence(activeDraft.id, {
          evidence_type: inferEvidenceType(),
          object_key: presigned.object_key,
          mime_type: validated.mimeType,
          file_size_bytes: validated.sizeBytes,
        });

        const previewObjectUrl = URL.createObjectURL(file);
        createdObjectUrlsRef.current.add(previewObjectUrl);
        setLocalThumbnails((prev) => ({ ...prev, [attached.id]: previewObjectUrl }));
        setEvidences((prev) => [...prev, attached]);
        invalidatePreview();
        setUploadQueue((prev) => prev.filter((item) => item.localId !== localId));
        setStepStatusMessage(`Fotografía "${file.name}" agregada al Anexo Fotográfico.`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAccessToken();
          redirectToLoginWithNext();
          return;
        }
        setUploadQueue((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: "error",
                  errorMessage:
                    err instanceof Error && err.message
                      ? err.message
                      : "Error al subir la fotografía.",
                }
              : item,
          ),
        );
      }
    }
  };

  const handleRemoveEvidence = async (evidenceId: string) => {
    if (!draftComplaint) {
      return;
    }
    setRemovingEvidenceId(evidenceId);
    setStepError(null);
    try {
      await removeComplaintEvidence(draftComplaint.id, evidenceId);
      const oldThumb = localThumbnails[evidenceId];
      if (oldThumb) {
        URL.revokeObjectURL(oldThumb);
        createdObjectUrlsRef.current.delete(oldThumb);
      }
      setLocalThumbnails((prev) => {
        const next = { ...prev };
        delete next[evidenceId];
        return next;
      });
      setEvidences((prev) => prev.filter((item) => item.id !== evidenceId));
      invalidatePreview();
      setStepStatusMessage("Fotografía quitada del borrador.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return;
      }
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo quitar la fotografía.",
      );
      focusStepError();
    } finally {
      setRemovingEvidenceId(null);
    }
  };

  const handleContinueToStep4 = async () => {
    const activeUploads = uploadQueue.some((item) => item.status === "uploading");
    if (activeUploads) {
      setStepError("Espera a que termine la subida de fotografías antes de continuar.");
      focusStepError();
      return;
    }

    const saved = await persistDraftWitnesses();
    if (!saved) {
      return;
    }

    if (evidences.length > MAX_PHOTOS_PER_COMPLAINT) {
      setStepError(
        `Puedes adjuntar hasta ${MAX_PHOTOS_PER_COMPLAINT} fotografías en el Anexo Fotográfico del PDF.`,
      );
      focusStepError();
      return;
    }

    invalidatePreview();
    goToStep(4);
  };

  const handleSelectAuthority = async (nextAuthority: TargetAuthority) => {
    setTargetAuthority(nextAuthority);
    clearFieldError("targetAuthority");
    setStepError(null);
    setStepStatusMessage(null);
    if (!draftComplaint) {
      return;
    }
    const result = await persistProfileAndAuthority(nextAuthority);
    if (result) {
      await loadHtmlPreview(result.complaint.id);
    }
  };

  const handleRefreshProfileAndPreview = async (event?: SyntheticEvent<HTMLFormElement>) => {
    if (event) {
      event.preventDefault();
    }
    if (!draftComplaint) {
      return;
    }
    const saved = await persistProfileAndAuthority();
    if (!saved) {
      return;
    }
    await loadHtmlPreview(saved.complaint.id);
    setStepStatusMessage(
      "Datos del denunciante, instancia y vista previa del Documento de Denuncia actualizados.",
    );
  };

  const handleRequestSubmitDialog = async () => {
    if (!draftComplaint) {
      setStepError("Guarda primero los hechos en el Paso 2.");
      focusStepError();
      return;
    }

    if (evidences.length > MAX_PHOTOS_PER_COMPLAINT) {
      setStepError(
        `Puedes tener hasta ${MAX_PHOTOS_PER_COMPLAINT} fotografías adjuntas antes de emitir el Documento de Denuncia.`,
      );
      focusStepError();
      return;
    }

    const saved = await persistProfileAndAuthority();
    if (!saved) {
      return;
    }

    setStepError(null);
    confirmDialogRef.current?.showModal();
    cancelConfirmButtonRef.current?.focus();
  };

  const closeSubmitDialog = () => {
    if (confirmDialogRef.current) {
      confirmDialogRef.current.returnValue = "";
      confirmDialogRef.current.close();
    }
  };

  const handleFinalSubmit = async () => {
    if (!draftComplaint) {
      return;
    }
    setSubmittingFinal(true);
    setStepError(null);
    try {
      const finalized = await submitComplaint(draftComplaint.id);
      closeSubmitDialog();
      setSubmittedComplaint(finalized);
      setDraftComplaint(finalized);
      setEvidences(finalized.evidences ?? evidences);
      invalidatePreview();
      window.history.replaceState(null, "", "/denunciar");
      setStep(5);
      await loadHtmlPreview(finalized.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return;
      }
      closeSubmitDialog();
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos emitir el Documento de Denuncia definitivo.",
      );
      focusStepError();
    } finally {
      setSubmittingFinal(false);
    }
  };

  const handleDownloadPdf = async (complaintId: string) => {
    setDownloadingPdf(true);
    setStepError(null);
    try {
      const result = await fetchComplaintPdfDownloadUrl(complaintId);
      openPresignedPdfDownload(result.download_url);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAccessToken();
        redirectToLoginWithNext();
        return;
      }
      setStepError(
        err instanceof Error && err.message
          ? err.message
          : "No pudimos generar el enlace de descarga del PDF.",
      );
      focusStepError();
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintPreview = (complaintId: string) => {
    setStepError(null);
    const frameWindow = finalPreviewIframeRef.current?.contentWindow;
    if (frameWindow) {
      try {
        frameWindow.focus();
        frameWindow.print();
        return;
      } catch {
        // Fallback to downloading PDF if sandboxed iframe printing is blocked.
      }
    }
    void handleDownloadPdf(complaintId);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2400);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleStartAnother = () => {
    for (const url of createdObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    createdObjectUrlsRef.current.clear();
    setLocalThumbnails({});
    setDraftComplaint(null);
    setSubmittedComplaint(null);
    setAlreadySubmittedView(null);
    setSelectedMainType(null);
    setSelectedCategoryId(null);
    setIncidentDateLocal(getCurrentLocalDateInputValue());
    setIncidentAddress("");
    setLatitude(null);
    setLongitude(null);
    setMapExpanded(false);
    setAccusedRows([createEmptyAccusedRow()]);
    setAccusedRowErrors({});
    setWitnessRows([createEmptyWitnessRow()]);
    setWitnessRowErrors({});
    setTargetAuthority(null);
    setAnimalDescription("");
    setDescription("");
    setEvidences([]);
    setUploadQueue([]);
    invalidatePreview();
    setDraftWarning(null);
    if (currentUser) {
      hydrateUserFields(currentUser);
    }
    window.history.replaceState(null, "", "/denunciar");
    goToStep(1);
  };

  const updateAccusedRow = (
    rowId: string,
    field: "firstName" | "lastName" | "address",
    value: string,
  ) => {
    setAccusedRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
    );
    setAccusedRowErrors((prev) => {
      const existing = prev[rowId];
      if (!existing || !existing[field]) {
        return prev;
      }
      const nextRow = { ...existing };
      delete nextRow[field];
      const next = { ...prev };
      if (!nextRow.firstName && !nextRow.lastName && !nextRow.address) {
        delete next[rowId];
      } else {
        next[rowId] = nextRow;
      }
      return next;
    });
  };

  const handleRemoveAccusedRow = (rowId: string) => {
    setAccusedRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyAccusedRow()];
      }
      return prev.filter((row) => row.id !== rowId);
    });
    setAccusedRowErrors((prev) => {
      if (!prev[rowId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
  };

  const updateWitnessRow = (
    rowId: string,
    field: "firstName" | "lastName",
    value: string,
  ) => {
    setWitnessRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
    );
    setWitnessRowErrors((prev) => {
      const existing = prev[rowId];
      if (!existing || !existing[field]) {
        return prev;
      }
      const nextRow = { ...existing };
      delete nextRow[field];
      const next = { ...prev };
      if (!nextRow.firstName && !nextRow.lastName) {
        delete next[rowId];
      } else {
        next[rowId] = nextRow;
      }
      return next;
    });
  };

  const handleRemoveWitnessRow = (rowId: string) => {
    setWitnessRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyWitnessRow()];
      }
      return prev.filter((row) => row.id !== rowId);
    });
    setWitnessRowErrors((prev) => {
      if (!prev[rowId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
  };

  if (initializing) {
    return (
      <div className="mx-auto max-w-5xl rounded-3xl border border-border bg-bg-surface p-8 text-center shadow-xs">
        <p className="m-0 font-display text-lg font-semibold text-text-primary">
          Preparando asistente ciudadano de denuncia...
        </p>
        <p className="mt-2 mb-0 text-sm text-text-secondary">
          Cargando catálogo legal vigente y tu sesión verificada.
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-3xl rounded-3xl border border-sos/30 bg-sos-soft p-6 text-sos-text"
      >
        <h1 className="m-0 font-display text-xl font-bold">
          No pudimos iniciar el asistente de denuncia
        </h1>
        <p className="mt-2 text-sm">{loadError}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            Reintentar carga
          </button>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary no-underline hover:bg-bg-canvas"
          >
            Volver al inicio
          </a>
        </div>
      </div>
    );
  }

  if (alreadySubmittedView) {
    const statusMeta = COMPLAINT_STATUS_META[alreadySubmittedView.status];
    return (
      <div className="mx-auto max-w-5xl space-y-6 rounded-3xl border border-border bg-bg-surface p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
          >
            <Lock aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{statusMeta.label}</span>
          </span>
          {alreadySubmittedView.tracking_code && (
            <span className="tabular-nums text-xs font-bold text-text-primary">
              {alreadySubmittedView.tracking_code}
            </span>
          )}
        </div>

        <div>
          <h1 className="mt-2 mb-0 font-display text-2xl font-bold text-text-primary">
            Este Documento de Denuncia ya fue emitido
          </h1>
          <p className="mt-2 mb-0 text-sm leading-relaxed text-text-secondary">
            El documento es inmutable y conserva su código correlativo junto con su Anexo Fotográfico en PDF.
          </p>
        </div>

        {stepError && (
          <div
            role="alert"
            className="rounded-xl border border-sos/30 bg-sos-soft px-4 py-3 text-sm text-sos-text"
          >
            {stepError}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => handlePrintPreview(alreadySubmittedView.id)}
            className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-primary/30 bg-bg-surface px-5 py-2.5 text-sm font-semibold text-primary hover:bg-primary-soft"
          >
            <Printer aria-hidden="true" className="h-4 w-4" />
            <span>Imprimir documento</span>
          </button>

          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => handleDownloadPdf(alreadySubmittedView.id)}
            className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>
              {downloadingPdf ? "Generando enlace..." : "Descargar Documento de Denuncia (PDF)"}
            </span>
          </button>

          <a
            href="/mis-denuncias"
            className="inline-flex min-h-[48px] items-center rounded-xl border border-border bg-bg-canvas px-4 py-2.5 text-sm font-semibold text-text-primary no-underline hover:bg-primary-soft hover:text-primary"
          >
            Ir a Mis Denuncias
          </a>
        </div>

        <FilingAddressCard authority={alreadySubmittedView.target_authority} />

        <div>
          <h2 className="mb-2 font-display text-sm font-bold text-text-primary">
            Vista Previa del Documento Emitido
          </h2>
          {loadingPreview ? (
            <div className="flex min-h-[300px] items-center justify-center rounded-2xl border border-border bg-bg-canvas p-6 text-sm text-text-secondary">
              Cargando vista previa del documento emitido...
            </div>
          ) : previewData ? (
            <iframe
              ref={finalPreviewIframeRef}
              title="Vista previa del Documento de Denuncia emitido"
              srcDoc={previewData.html_preview}
              sandbox="allow-same-origin allow-modals"
              className="h-[480px] w-full rounded-2xl border border-border bg-white shadow-inner sm:h-[560px]"
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-3xl border border-border bg-bg-surface p-4 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="m-0 text-xs font-semibold uppercase tracking-wide text-primary">
              Ruta guiada en 5 pasos · Sucre, Bolivia
            </p>
            <h1 className="mt-0.5 mb-0 font-display text-xl font-bold text-text-primary sm:text-2xl">
              Asistente para Documento de Denuncia
            </h1>
          </div>

          <span className="tabular-nums inline-flex w-fit items-center rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">
            Paso {step} de {STEP_LABELS.length}
          </span>
        </div>

        <nav aria-label="Progreso del asistente" className="mt-4">
          <ol className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
            {STEP_LABELS.map((label, idx) => {
              const stepNum = idx + 1;
              const isCurrent = stepNum === step;
              const isDone = stepNum < step || step === 5;
              const canJump =
                step < 5 &&
                !savingDraft &&
                !savingProfile &&
                (stepNum === 1 ||
                  (stepNum === 2 && Boolean(selectedCategoryId)) ||
                  (stepNum === 3 && Boolean(draftComplaint)) ||
                  (stepNum === 4 && Boolean(draftComplaint)));

              return (
                <li key={label} className="min-w-0">
                  <button
                    type="button"
                    disabled={!canJump && !isCurrent}
                    aria-current={isCurrent ? "step" : undefined}
                    onClick={() => {
                      if (canJump && stepNum !== step) {
                        void handleStepperJump(stepNum);
                      }
                    }}
                    className={[
                      "flex min-h-[42px] w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-colors",
                      isCurrent
                        ? "border-primary bg-primary text-white shadow-xs"
                        : isDone
                          ? "cursor-pointer border-secondary/35 bg-secondary-soft text-secondary-text hover:bg-secondary/15"
                          : canJump
                            ? "cursor-pointer border-border bg-bg-canvas text-text-primary hover:bg-primary-soft hover:text-primary"
                            : "cursor-not-allowed border-border bg-bg-canvas/70 text-text-muted",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "tabular-nums inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                        isCurrent
                          ? "bg-white/20 text-white"
                          : isDone
                            ? "bg-secondary text-white"
                            : "bg-bg-surface text-text-secondary",
                      ].join(" ")}
                    >
                      {isDone && !isCurrent ? <Check aria-hidden="true" className="h-3 w-3" /> : stepNum}
                    </span>
                    <span className="truncate">{label.replace(/^\d+\.\s*/, "")}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {draftWarning && (
        <div
          role="status"
          className="rounded-2xl border border-secondary/30 bg-secondary-soft px-4 py-3 text-sm text-secondary-text"
        >
          {draftWarning}
        </div>
      )}

      <div className="space-y-5">
        {stepError && (
          <div
            ref={stepErrorRef}
            tabIndex={-1}
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-sos/35 bg-sos-soft p-4 text-sm text-sos-text"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="m-0 font-medium leading-relaxed">{stepError}</p>
          </div>
        )}

        {stepStatusMessage && !stepError && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2.5 rounded-2xl border border-secondary/30 bg-secondary-soft p-4 text-sm text-secondary-text"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="m-0 font-medium leading-relaxed">{stepStatusMessage}</p>
          </div>
        )}

        {step === 1 && (
          <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
              >
                1. Tipifica el caso y su sustento legal
              </h2>
              <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
                Código Penal · Ley N.º 700
              </span>
            </div>

            <details className="mt-3 rounded-2xl border border-border bg-bg-canvas px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-text-primary">
                <span className="inline-flex items-center gap-2">
                  <Info aria-hidden="true" className="h-4 w-4 text-primary" />
                  <span>¿Cómo funciona este asistente ciudadano?</span>
                </span>
                <ChevronDown aria-hidden="true" className="h-4 w-4 text-text-secondary" />
              </summary>
              <p className="mt-2.5 mb-0 text-xs leading-relaxed text-text-secondary">
                Generarás un <strong>Documento de Denuncia</strong> en PDF con base legal automática, testigos opcionales y un{" "}
                <strong>Anexo Fotográfico</strong> opcional (hasta 3 fotos) listo para presentar ante{" "}
                <strong>Fiscalía</strong> o <strong>FELCDA</strong>.
              </p>
            </details>

            <fieldset className="mt-6 border-0 p-0">
              <legend className="text-sm font-semibold text-text-primary">
                Paso A: Selecciona el tipo principal de hecho
              </legend>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(["MALTRATO", "BIOCIDIO"] as const).map((typeKey) => {
                  const meta = OFFENSE_MAIN_TYPE_META[typeKey];
                  const selected = selectedMainType === typeKey;
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedMainType(typeKey);
                        if (selectedCategory && selectedCategory.main_type !== typeKey) {
                          setSelectedCategoryId(null);
                        }
                        setStepError(null);
                      }}
                      className={[
                        "flex min-h-[104px] cursor-pointer flex-col justify-between rounded-2xl border-2 p-4 text-left transition-all",
                        selected
                          ? typeKey === "BIOCIDIO"
                            ? "border-sos bg-sos-soft/70 shadow-xs"
                            : "border-primary bg-primary-soft/70 shadow-xs"
                          : "border-border bg-bg-canvas hover:border-primary/40 hover:bg-bg-surface",
                      ].join(" ")}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="font-display text-base font-bold text-text-primary">
                          {meta.label}
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          {typeKey === "BIOCIDIO" ? "Art. 350 ter" : "Art. 350 bis"}
                        </span>
                      </div>
                      <p className="mt-2 mb-0 text-xs leading-relaxed text-text-secondary">
                        {meta.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {selectedMainType && (
              <fieldset className="mt-6 border-0 p-0">
                <legend className="text-sm font-semibold text-text-primary">
                  Paso B: Elige la modalidad específica ({filteredCategories.length} opciones)
                </legend>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {filteredCategories.map((cat) => {
                    const active = selectedCategoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedCategoryId(cat.id);
                          setStepError(null);
                        }}
                        className={[
                          "flex min-h-[54px] cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors sm:text-sm",
                          active
                            ? "border-primary bg-primary text-white shadow-xs"
                            : "border-border bg-bg-surface text-text-primary hover:bg-primary-soft/60",
                        ].join(" ")}
                      >
                        <span className="leading-snug">{cat.subtype_name}</span>
                        {active && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <div
              aria-live="polite"
              className="mt-6 rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5"
            >
              {selectedCategory && selectedSheet ? (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <Scale
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 ${
                          selectedSheet.mainType === "BIOCIDIO" ? "text-sos" : "text-primary"
                        }`}
                      />
                      <h3 className="m-0 font-display text-base font-bold text-text-primary">
                        {selectedSheet.title}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        OFFENSE_MAIN_TYPE_META[selectedSheet.mainType].badgeClass
                      }`}
                    >
                      {selectedSheet.mainType === "BIOCIDIO" ? "Ficha de Biocidio" : "Ficha de Maltrato"}
                    </span>
                  </div>

                  <p className="m-0 text-xs leading-relaxed text-text-primary sm:text-[13px]">
                    {selectedSheet.definition}
                  </p>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div
                      className={`rounded-2xl border p-3.5 ${
                        selectedSheet.mainType === "BIOCIDIO"
                          ? "border-sos/20 bg-sos-soft/45"
                          : "border-primary/20 bg-primary-soft/50"
                      }`}
                    >
                      <h4
                        className={`m-0 font-display text-xs font-bold uppercase tracking-wide ${
                          selectedSheet.mainType === "BIOCIDIO" ? "text-sos-text" : "text-primary"
                        }`}
                      >
                        ¿Cómo podría constituir un delito?
                      </h4>
                      <p className="mt-1.5 mb-0 text-xs leading-relaxed text-text-primary">
                        {selectedSheet.crimeAnalysis}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-border bg-bg-surface p-3.5">
                      <h4 className="m-0 font-display text-xs font-bold uppercase tracking-wide text-text-secondary">
                        Ejemplo hipotético
                      </h4>
                      <p className="mt-1.5 mb-0 text-xs leading-relaxed text-text-secondary">
                        {selectedSheet.hypotheticalExample}
                      </p>
                    </div>
                  </div>
                </div>
              ) : selectedMainType ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-primary">
                    <Scale aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                      {OFFENSE_MAIN_TYPE_META[selectedMainType].label} ·{" "}
                      <span className="font-semibold text-primary">
                        {OFFENSE_MAIN_TYPE_META[selectedMainType].article}
                      </span>
                    </h3>
                  </div>
                  <p className="m-0 text-xs leading-relaxed text-text-secondary">
                    Elige una modalidad del Paso B para ver su ficha completa: definición, cuándo
                    podría constituir delito y un ejemplo hipotético.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-primary">
                    <Scale aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                      Ficha de Maltrato o Biocidio
                    </h3>
                  </div>
                  <p className="m-0 text-xs leading-relaxed text-text-secondary">
                    Selecciona el tipo principal en el Paso A y luego la modalidad específica en el
                    Paso B para consultar su descripción, encuadre penal y ejemplo hipotético.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-7 flex flex-wrap justify-end gap-3 border-t border-border pt-5">
              <button
                type="button"
                onClick={handleContinueFromStep1}
                className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover sm:w-auto"
              >
                <span>Continuar a Hechos</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
            <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
                >
                  2. Hechos, Ubicación y Denunciado(s)
                </h2>
                {selectedCategory && (
                  <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
                    {selectedCategory.subtype_name}
                  </span>
                )}
              </div>

              <div className="mt-5 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor="wizard-incident-date" className="text-xs font-semibold text-text-primary">
                        Fecha aproximada del hecho *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setIncidentDateLocal(getCurrentLocalDateInputValue());
                          clearFieldError("incidentDateLocal");
                        }}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold text-primary underline"
                      >
                        Usar fecha de hoy
                      </button>
                    </div>
                    <input
                      ref={incidentDateInputRef}
                      id="wizard-incident-date"
                      type="date"
                      max={getCurrentLocalDateInputValue()}
                      value={incidentDateLocal}
                      onChange={(e) => {
                        setIncidentDateLocal(e.target.value);
                        clearFieldError("incidentDateLocal");
                      }}
                      aria-invalid={fieldErrors.incidentDateLocal ? "true" : "false"}
                      aria-describedby={
                        fieldErrors.incidentDateLocal ? "wizard-incident-date-error" : undefined
                      }
                      className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary sm:text-sm"
                    />
                    {fieldErrors.incidentDateLocal && (
                      <p
                        id="wizard-incident-date-error"
                        className="mt-1 mb-0 text-xs font-medium text-sos-text"
                      >
                        {fieldErrors.incidentDateLocal}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="wizard-incident-address"
                      className="mb-1.5 block text-xs font-semibold text-text-primary"
                    >
                      Dirección o referencia exacta del hecho *
                    </label>
                    <input
                      ref={incidentAddressInputRef}
                      id="wizard-incident-address"
                      type="text"
                      maxLength={255}
                      enterKeyHint="next"
                      value={incidentAddress}
                      onChange={(e) => {
                        setIncidentAddress(e.target.value);
                        clearFieldError("incidentAddress");
                      }}
                      placeholder="Ej. Calle Loa N.º 420, frente al mercado"
                      aria-invalid={fieldErrors.incidentAddress ? "true" : "false"}
                      aria-describedby={
                        fieldErrors.incidentAddress ? "wizard-incident-address-error" : undefined
                      }
                      className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                    />
                    {fieldErrors.incidentAddress && (
                      <p
                        id="wizard-incident-address-error"
                        className="mt-1 mb-0 text-xs font-medium text-sos-text"
                      >
                        {fieldErrors.incidentAddress}
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-bg-canvas p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin aria-hidden="true" className="h-4 w-4 text-primary" />
                      <div>
                        <p className="m-0 text-xs font-semibold text-text-primary">
                          Ubicación GPS en mapa (Opcional)
                        </p>
                        <p className="tabular-nums m-0 text-[11px] text-text-secondary">
                          {latitude !== null && longitude !== null
                            ? `Pin fijado: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
                            : "Ayuda a localizar el punto exacto en Sucre si la dirección no es precisa."}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-expanded={mapExpanded}
                      onClick={() => setMapExpanded((prev) => !prev)}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft"
                    >
                      <span>{mapExpanded ? "Ocultar mapa" : "Abrir mapa GPS"}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 transition-transform ${mapExpanded ? "rotate-180" : ""}`}
                      />
                    </button>
                  </div>

                  {mapExpanded && (
                    <div className="mt-3">
                      <IncidentLocationPicker
                        latitude={latitude}
                        longitude={longitude}
                        onChange={({ latitude: lat, longitude: lng }) => {
                          setLatitude(lat);
                          setLongitude(lng);
                        }}
                      />
                    </div>
                  )}
                </div>

                <fieldset className="rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5">
                  <legend className="px-1 font-display text-sm font-bold text-text-primary">
                    Denunciado(s) (Opcional)
                  </legend>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="m-0 text-xs leading-relaxed text-text-secondary">
                      Agrega los datos de uno o varios presuntos autores. Si desconoces su identidad, deja los campos vacíos y se registrará como{" "}
                      <strong>“Autor o autores”</strong>.
                    </p>
                    <button
                      type="button"
                      disabled={accusedRows.length >= MAX_PARTY_ROWS}
                      onClick={() => setAccusedRows((prev) => [...prev, createEmptyAccusedRow()])}
                      className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      <span>Agregar denunciado</span>
                    </button>
                  </div>

                  <div className="mt-4 space-y-3">
                    {accusedRows.map((row, idx) => {
                      const rowErr = accusedRowErrors[row.id];
                      const firstId = `accused-first-${row.id}`;
                      const lastId = `accused-last-${row.id}`;
                      const addrId = `accused-addr-${row.id}`;
                      return (
                        <div
                          key={row.id}
                          className="rounded-2xl border border-border bg-bg-surface p-3.5 shadow-2xs"
                        >
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <span className="tabular-nums text-xs font-bold text-text-secondary">
                              Denunciado #{idx + 1}
                            </span>
                            <button
                              type="button"
                              aria-label={`Quitar denunciado ${idx + 1}`}
                              onClick={() => handleRemoveAccusedRow(row.id)}
                              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-border bg-bg-canvas px-2.5 py-1 text-[11px] font-semibold text-text-secondary hover:border-sos/40 hover:bg-sos-soft hover:text-sos-text"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>{accusedRows.length > 1 ? "Quitar" : "Limpiar"}</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label
                                htmlFor={firstId}
                                className="mb-1 block text-xs font-semibold text-text-primary"
                              >
                                Nombre(s)
                              </label>
                              <input
                                ref={(el) => {
                                  accusedFirstNameRefs.current[row.id] = el;
                                }}
                                id={firstId}
                                type="text"
                                maxLength={100}
                                value={row.firstName}
                                onChange={(e) => updateAccusedRow(row.id, "firstName", e.target.value)}
                                placeholder="Ej. Juan Carlos o descripción"
                                aria-invalid={rowErr?.firstName ? "true" : "false"}
                                aria-describedby={rowErr?.firstName ? `${firstId}-error` : undefined}
                                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                              />
                              {rowErr?.firstName && (
                                <p
                                  id={`${firstId}-error`}
                                  className="mt-1 mb-0 text-xs font-medium text-sos-text"
                                >
                                  {rowErr.firstName}
                                </p>
                              )}
                            </div>

                            <div>
                              <label
                                htmlFor={lastId}
                                className="mb-1 block text-xs font-semibold text-text-primary"
                              >
                                Apellido(s)
                              </label>
                              <input
                                id={lastId}
                                type="text"
                                maxLength={100}
                                value={row.lastName}
                                onChange={(e) => updateAccusedRow(row.id, "lastName", e.target.value)}
                                placeholder="Opcional"
                                aria-invalid={rowErr?.lastName ? "true" : "false"}
                                aria-describedby={rowErr?.lastName ? `${lastId}-error` : undefined}
                                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                              />
                              {rowErr?.lastName && (
                                <p
                                  id={`${lastId}-error`}
                                  className="mt-1 mb-0 text-xs font-medium text-sos-text"
                                >
                                  {rowErr.lastName}
                                </p>
                              )}
                            </div>

                            <div>
                              <label
                                htmlFor={addrId}
                                className="mb-1 block text-xs font-semibold text-text-primary"
                              >
                                Domicilio
                              </label>
                              <input
                                id={addrId}
                                type="text"
                                maxLength={255}
                                value={row.address}
                                onChange={(e) => updateAccusedRow(row.id, "address", e.target.value)}
                                placeholder="Opcional (para notificación)"
                                aria-invalid={rowErr?.address ? "true" : "false"}
                                aria-describedby={rowErr?.address ? `${addrId}-error` : undefined}
                                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                              />
                              {rowErr?.address && (
                                <p
                                  id={`${addrId}-error`}
                                  className="mt-1 mb-0 text-xs font-medium text-sos-text"
                                >
                                  {rowErr.address}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="wizard-description"
                      className="text-xs font-semibold text-text-primary"
                    >
                      Relato de los hechos *
                    </label>
                    <span className="tabular-nums text-[11px] text-text-secondary">
                      {description.trim().length}/5000
                    </span>
                  </div>
                  <textarea
                    ref={descriptionInputRef}
                    id="wizard-description"
                    rows={4}
                    maxLength={5000}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      clearFieldError("description");
                    }}
                    placeholder="Describe qué ocurrió, cuántos animales están afectados, situación actual de riesgo y cualquier detalle verificable."
                    aria-invalid={fieldErrors.description ? "true" : "false"}
                    aria-describedby={
                      fieldErrors.description ? "wizard-description-error" : undefined
                    }
                    className="w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base leading-relaxed text-text-primary placeholder:text-text-muted sm:text-sm"
                  />
                  {fieldErrors.description && (
                    <p
                      id="wizard-description-error"
                      className="mt-1 mb-0 text-xs font-medium text-sos-text"
                    >
                      {fieldErrors.description}
                    </p>
                  )}
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="wizard-animal-description"
                      className="text-xs font-semibold text-text-primary"
                    >
                      Descripción del animal o animales afectados *
                    </label>
                    <span className="tabular-nums text-[11px] text-text-secondary">
                      {animalDescription.trim().length}/1000
                    </span>
                  </div>
                  <textarea
                    ref={animalDescriptionInputRef}
                    id="wizard-animal-description"
                    rows={3}
                    maxLength={1000}
                    required
                    value={animalDescription}
                    onChange={(event) => {
                      setAnimalDescription(event.target.value);
                      clearFieldError("animalDescription");
                    }}
                    placeholder="Ej. Perro mestizo mediano color café, con collar rojo y herida visible en la pata derecha (mín. 15 caracteres)..."
                    aria-invalid={fieldErrors.animalDescription ? "true" : "false"}
                    aria-describedby={
                      fieldErrors.animalDescription ? "wizard-animal-description-error" : undefined
                    }
                    className="w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base leading-relaxed text-text-primary placeholder:text-text-muted sm:text-sm"
                  />
                  {fieldErrors.animalDescription && (
                    <p
                      id="wizard-animal-description-error"
                      className="mt-1 mb-0 text-xs font-medium text-sos-text"
                    >
                      {fieldErrors.animalDescription}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-7 flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas"
                  >
                    <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                    <span>Atrás</span>
                  </button>

                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={handleSaveDraftFactsClick}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-canvas px-4 py-2 text-sm font-semibold text-text-primary hover:bg-primary-soft hover:text-primary disabled:opacity-60"
                  >
                    <Save aria-hidden="true" className="h-4 w-4" />
                    <span>{savingDraft ? "Guardando..." : "Guardar borrador"}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={handleContinueToStep3}
                  className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
                >
                  <span>Continuar a Pruebas</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
                >
                  3. Pruebas: Testigos y Anexo Fotográfico
                </h2>
                <span className="tabular-nums rounded-full bg-secondary-soft px-3 py-1 text-xs font-bold text-secondary-text">
                  {evidences.length}/{MAX_PHOTOS_PER_COMPLAINT} fotos
                </span>
              </div>

              <div className="mt-5 space-y-6">
                <fieldset className="rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5">
                  <legend className="px-1 font-display text-sm font-bold text-text-primary">
                    Testigos (Opcional)
                  </legend>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <Users aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <p className="m-0 text-xs leading-relaxed text-text-secondary">
                        Si hubo personas que presenciaron el hecho, registra sus nombres y apellidos. Si no hay testigos, deja la fila vacía.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={witnessRows.length >= MAX_PARTY_ROWS}
                      onClick={() => setWitnessRows((prev) => [...prev, createEmptyWitnessRow()])}
                      className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                      <span>Agregar testigo</span>
                    </button>
                  </div>

                  <div className="mt-4 space-y-3">
                    {witnessRows.map((row, idx) => {
                      const rowErr = witnessRowErrors[row.id];
                      const firstId = `witness-first-${row.id}`;
                      const lastId = `witness-last-${row.id}`;
                      return (
                        <div
                          key={row.id}
                          className="rounded-2xl border border-border bg-bg-surface p-3.5 shadow-2xs"
                        >
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <span className="tabular-nums text-xs font-bold text-text-secondary">
                              Testigo #{idx + 1}
                            </span>
                            <button
                              type="button"
                              aria-label={`Quitar testigo ${idx + 1}`}
                              onClick={() => handleRemoveWitnessRow(row.id)}
                              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-border bg-bg-canvas px-2.5 py-1 text-[11px] font-semibold text-text-secondary hover:border-sos/40 hover:bg-sos-soft hover:text-sos-text"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>{witnessRows.length > 1 ? "Quitar" : "Limpiar"}</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor={firstId}
                                className="mb-1 block text-xs font-semibold text-text-primary"
                              >
                                Nombre(s)
                              </label>
                              <input
                                ref={(el) => {
                                  witnessInputRefs.current[`${row.id}:first`] = el;
                                }}
                                id={firstId}
                                type="text"
                                maxLength={100}
                                value={row.firstName}
                                onChange={(e) => updateWitnessRow(row.id, "firstName", e.target.value)}
                                placeholder="Ej. Lucía"
                                aria-invalid={rowErr?.firstName ? "true" : "false"}
                                aria-describedby={rowErr?.firstName ? `${firstId}-error` : undefined}
                                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                              />
                              {rowErr?.firstName && (
                                <p
                                  id={`${firstId}-error`}
                                  className="mt-1 mb-0 text-xs font-medium text-sos-text"
                                >
                                  {rowErr.firstName}
                                </p>
                              )}
                            </div>

                            <div>
                              <label
                                htmlFor={lastId}
                                className="mb-1 block text-xs font-semibold text-text-primary"
                              >
                                Apellido(s)
                              </label>
                              <input
                                ref={(el) => {
                                  witnessInputRefs.current[`${row.id}:last`] = el;
                                }}
                                id={lastId}
                                type="text"
                                maxLength={100}
                                value={row.lastName}
                                onChange={(e) => updateWitnessRow(row.id, "lastName", e.target.value)}
                                placeholder="Ej. Vargas Méndez"
                                aria-invalid={rowErr?.lastName ? "true" : "false"}
                                aria-describedby={rowErr?.lastName ? `${lastId}-error` : undefined}
                                className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                              />
                              {rowErr?.lastName && (
                                <p
                                  id={`${lastId}-error`}
                                  className="mt-1 mb-0 text-xs font-medium text-sos-text"
                                >
                                  {rowErr.lastName}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Camera aria-hidden="true" className="h-4 w-4 text-primary" />
                        <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                          Anexo Fotográfico (Opcional, hasta {MAX_PHOTOS_PER_COMPLAINT} fotografías)
                        </h3>
                      </div>
                      <p className="mt-1 mb-0 text-xs leading-relaxed text-text-secondary">
                        Se incrustarán en la última página de tu Documento de Denuncia en PDF. Solo
                        se permiten imágenes <strong>JPG, PNG o WEBP</strong> (máx. 25 MB c/u).
                      </p>
                    </div>

                    <span className="tabular-nums inline-flex rounded-full bg-secondary-soft px-2.5 py-1 text-xs font-bold text-secondary-text">
                      {evidences.length} / {MAX_PHOTOS_PER_COMPLAINT} listas
                    </span>
                  </div>

                  <div className="mt-4">
                    <label
                      htmlFor="photo-annex-input"
                      className={[
                        "flex min-h-[76px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-4 text-center transition-colors",
                        evidences.length >= MAX_PHOTOS_PER_COMPLAINT || savingDraft
                          ? "cursor-not-allowed border-border bg-bg-surface/60 text-text-muted"
                          : "cursor-pointer border-primary/40 bg-bg-surface text-text-primary hover:border-primary hover:bg-primary-soft/30",
                      ].join(" ")}
                    >
                      <Upload aria-hidden="true" className="h-5 w-5 text-primary" />
                      <span className="text-xs font-semibold sm:text-sm">
                        {evidences.length >= MAX_PHOTOS_PER_COMPLAINT
                          ? "Cupo completo (3 de 3 fotografías)"
                          : "Seleccionar o tomar fotografías (JPG, PNG, WEBP)"}
                      </span>
                      <span className="text-[11px] text-text-secondary">
                        Las fotografías se guardan de forma segura en tu borrador.
                      </span>
                      <input
                        id="photo-annex-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={evidences.length >= MAX_PHOTOS_PER_COMPLAINT || savingDraft}
                        onChange={handlePhotoSelection}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {uploadQueue.length > 0 && (
                    <ul className="m-0 mt-3 list-none space-y-2 p-0">
                      {uploadQueue.map((item) => (
                        <li
                          key={item.localId}
                          className="rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-semibold text-text-primary">
                              {item.fileName}
                            </span>
                            {item.status === "uploading" ? (
                              <span className="tabular-nums font-bold text-primary">
                                {item.progress}%
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setUploadQueue((prev) =>
                                    prev.filter((row) => row.localId !== item.localId),
                                  )
                                }
                                className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-sos-text underline"
                              >
                                Descartar
                              </button>
                            )}
                          </div>
                          {item.status === "uploading" ? (
                            <progress
                              aria-label={`Subiendo ${item.fileName}`}
                              value={item.progress}
                              max={100}
                              className="mt-2 h-2 w-full accent-primary"
                            />
                          ) : (
                            <p className="mt-1 mb-0 text-xs font-medium text-sos-text">
                              {item.errorMessage}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {evidences.length > 0 && (
                    <ul className="m-0 mt-4 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3">
                      {evidences.map((ev, idx) => {
                        const thumbUrl = localThumbnails[ev.id];
                        return (
                          <li
                            key={ev.id}
                            className="flex flex-col justify-between rounded-2xl border border-border bg-bg-surface p-3 shadow-xs"
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={`Fotografía adjunta ${idx + 1}`}
                                className="h-28 w-full rounded-xl bg-bg-canvas object-cover"
                              />
                            ) : (
                              <div className="flex h-28 w-full flex-col items-center justify-center rounded-xl bg-bg-canvas text-text-secondary">
                                <Camera aria-hidden="true" className="h-6 w-6 text-primary" />
                                <span className="mt-1 text-[11px] font-semibold">
                                  Foto {idx + 1} guardada
                                </span>
                              </div>
                            )}

                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="m-0 truncate text-xs font-bold text-text-primary">
                                  Fotografía {idx + 1}
                                </p>
                                <p className="tabular-nums m-0 text-[11px] text-text-secondary">
                                  {ev.mime_type.replace("image/", "").toUpperCase()} ·{" "}
                                  {formatFileSize(ev.file_size_bytes)}
                                </p>
                              </div>

                              <button
                                type="button"
                                aria-label={`Quitar fotografía ${idx + 1}`}
                                disabled={removingEvidenceId === ev.id}
                                onClick={() => handleRemoveEvidence(ev.id)}
                                className="inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-lg border border-sos/30 bg-bg-surface text-sos-text hover:bg-sos-soft disabled:opacity-50"
                              >
                                <Trash2 aria-hidden="true" className="h-4 w-4" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-7 flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas"
                  >
                    <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                    <span>Atrás</span>
                  </button>

                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={handleSaveWitnessesClick}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-canvas px-4 py-2 text-sm font-semibold text-text-primary hover:bg-primary-soft hover:text-primary disabled:opacity-60"
                  >
                    <Save aria-hidden="true" className="h-4 w-4" />
                    <span>{savingDraft ? "Guardando..." : "Guardar borrador"}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={handleContinueToStep4}
                  className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
                >
                  <span>Continuar a Denunciante</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </section>
          )}

          {step === 4 && (
            <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
                >
                  4. Datos del Denunciante, Instancia y Vista Previa
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                    isStep4Ready
                      ? "bg-secondary-soft text-secondary-text"
                      : "bg-sos-soft text-sos-text"
                  }`}
                >
                  {isStep4Ready ? "Listo para emitir" : "Completa tus datos"}
                </span>
              </div>

              <form onSubmit={handleRefreshProfileAndPreview} className="mt-5 space-y-5">
                <div className="rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5">
                  <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                    Identificación del Denunciante
                  </h3>
                  <p className="mt-0.5 mb-0 text-xs text-text-secondary">
                    Requerida por la Ley N.º 700/2015 para emitir el Documento de Denuncia en PDF.
                  </p>

                  <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="wizard-first-names"
                        className="mb-1 block text-xs font-semibold text-text-primary"
                      >
                        Nombre(s) *
                      </label>
                      <input
                        ref={firstNamesInputRef}
                        id="wizard-first-names"
                        name="first_names"
                        type="text"
                        autoComplete="given-name"
                        enterKeyHint="next"
                        value={firstNames}
                        onChange={(e) => {
                          setFirstNames(e.target.value);
                          clearFieldError("firstNames");
                        }}
                        aria-invalid={fieldErrors.firstNames ? "true" : "false"}
                        aria-describedby={
                          fieldErrors.firstNames ? "wizard-first-names-error" : undefined
                        }
                        className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary sm:text-sm"
                      />
                      {fieldErrors.firstNames && (
                        <p
                          id="wizard-first-names-error"
                          className="mt-1 mb-0 text-xs font-medium text-sos-text"
                        >
                          {fieldErrors.firstNames}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="wizard-last-names"
                        className="mb-1 block text-xs font-semibold text-text-primary"
                      >
                        Apellido(s) *
                      </label>
                      <input
                        ref={lastNamesInputRef}
                        id="wizard-last-names"
                        name="last_names"
                        type="text"
                        autoComplete="family-name"
                        enterKeyHint="next"
                        value={lastNames}
                        onChange={(e) => {
                          setLastNames(e.target.value);
                          clearFieldError("lastNames");
                        }}
                        aria-invalid={fieldErrors.lastNames ? "true" : "false"}
                        aria-describedby={
                          fieldErrors.lastNames ? "wizard-last-names-error" : undefined
                        }
                        className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary sm:text-sm"
                      />
                      {fieldErrors.lastNames && (
                        <p
                          id="wizard-last-names-error"
                          className="mt-1 mb-0 text-xs font-medium text-sos-text"
                        >
                          {fieldErrors.lastNames}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="wizard-ci"
                          className="mb-1 block text-xs font-semibold text-text-primary"
                        >
                          Nro. CI *
                        </label>
                        <input
                          ref={ciInputRef}
                          id="wizard-ci"
                          name="ci_number"
                          type="text"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          enterKeyHint="next"
                          value={ciNumberOnly}
                          placeholder="Ej. 7482910"
                          onChange={(e) => {
                            setCiNumberOnly(e.target.value);
                            clearFieldError("ciNumberOnly");
                          }}
                          aria-invalid={fieldErrors.ciNumberOnly ? "true" : "false"}
                          aria-describedby={fieldErrors.ciNumberOnly ? "wizard-ci-error" : undefined}
                          className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                        />
                        {fieldErrors.ciNumberOnly && (
                          <p
                            id="wizard-ci-error"
                            className="mt-1 mb-0 text-xs font-medium text-sos-text"
                          >
                            {fieldErrors.ciNumberOnly}
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="wizard-ci-ext"
                          className="mb-1 block text-xs font-semibold text-text-primary"
                        >
                          Extensión *
                        </label>
                        <select
                          id="wizard-ci-ext"
                          name="ci_extension"
                          value={ciExtension}
                          onChange={(e) => setCiExtension(e.target.value as CiExtension)}
                          className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2.5 text-base font-semibold text-text-primary sm:text-sm"
                        >
                          {CI_EXTENSIONS.map((ext) => (
                            <option key={ext} value={ext}>
                              {ext}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="wizard-domicile"
                        className="mb-1 block text-xs font-semibold text-text-primary"
                      >
                        Domicilio *
                      </label>
                      <input
                        ref={domicileInputRef}
                        id="wizard-domicile"
                        name="address"
                        type="text"
                        autoComplete="street-address"
                        enterKeyHint="done"
                        value={domicileAddress}
                        placeholder="Ej. Av. Hernando Siles 350, Zona Central"
                        onChange={(e) => {
                          setDomicileAddress(e.target.value);
                          clearFieldError("domicileAddress");
                        }}
                        aria-invalid={fieldErrors.domicileAddress ? "true" : "false"}
                        aria-describedby={
                          fieldErrors.domicileAddress ? "wizard-domicile-error" : undefined
                        }
                        className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                      />
                      {fieldErrors.domicileAddress && (
                        <p
                          id="wizard-domicile-error"
                          className="mt-1 mb-0 text-xs font-medium text-sos-text"
                        >
                          {fieldErrors.domicileAddress}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <fieldset
                  ref={authorityFieldsetRef}
                  tabIndex={-1}
                  aria-describedby={
                    fieldErrors.targetAuthority ? "wizard-authority-error" : undefined
                  }
                  className="rounded-2xl border border-border bg-bg-canvas p-4 focus:outline-none sm:p-5"
                >
                  <legend className="px-1 font-display text-sm font-bold text-text-primary">
                    Instancia a la cual dirigirás la denuncia *
                  </legend>
                  <p className="mt-0.5 mb-0 text-xs text-text-secondary">
                    El Documento de Denuncia se emitirá dirigido únicamente a la institución que selecciones.
                  </p>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(["FISCALIA", "FELCDA"] as const).map((authKey) => {
                      const meta = TARGET_AUTHORITY_META[authKey];
                      const selected = targetAuthority === authKey;
                      const radioId = `authority-radio-${authKey.toLowerCase()}`;
                      return (
                        <label
                          key={authKey}
                          htmlFor={radioId}
                          className={[
                            "flex min-h-[88px] cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition-all",
                            selected
                              ? "border-primary bg-primary-soft/65 shadow-xs"
                              : "border-border bg-bg-surface hover:border-primary/40",
                          ].join(" ")}
                        >
                          <input
                            id={radioId}
                            type="radio"
                            name="target_authority"
                            value={authKey}
                            checked={selected}
                            onChange={() => void handleSelectAuthority(authKey)}
                            className="mt-1 h-4 w-4 shrink-0 accent-primary"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-bold text-text-primary">
                                {meta.label}
                              </span>
                              <span className="rounded-full bg-bg-canvas px-2 py-0.5 text-[10px] font-semibold text-text-secondary">
                                {meta.badge}
                              </span>
                            </div>
                            <p className="mt-1 mb-0 text-xs leading-relaxed text-text-secondary">
                              {meta.subtitle}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                  {fieldErrors.targetAuthority && (
                    <p
                      id="wizard-authority-error"
                      className="mt-2 mb-0 text-xs font-medium text-sos-text"
                    >
                      {fieldErrors.targetAuthority}
                    </p>
                  )}
                </fieldset>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProfile || loadingPreview}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-4 py-2 text-xs font-semibold text-primary hover:bg-primary-soft disabled:opacity-60"
                  >
                    <Save aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>
                      {savingProfile || loadingPreview
                        ? "Actualizando vista previa..."
                        : "Guardar datos y actualizar vista previa"}
                    </span>
                  </button>
                </div>
              </form>

              <div className="mt-6">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                    Vista Previa Oficial del Documento de Denuncia
                  </h3>
                  <span className="tabular-nums text-xs text-text-secondary">
                    {evidences.length} fotografía(s) en Anexo Fotográfico
                  </span>
                </div>

                {loadingPreview ? (
                  <div className="flex min-h-[340px] items-center justify-center rounded-2xl border border-border bg-bg-canvas p-6 text-sm text-text-secondary">
                    Generando vista previa del Documento de Denuncia...
                  </div>
                ) : previewData ? (
                  <iframe
                    title="Vista previa oficial del Documento de Denuncia"
                    srcDoc={previewData.html_preview}
                    sandbox=""
                    className="h-[460px] w-full rounded-2xl border border-border bg-white shadow-inner sm:h-[540px]"
                  />
                ) : (
                  <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-bg-canvas p-6 text-center">
                    <p className="m-0 text-sm text-text-secondary">
                      Actualiza tus datos para renderizar el Documento de Denuncia.
                    </p>
                    {draftComplaint && (
                      <button
                        type="button"
                        onClick={() => void loadHtmlPreview(draftComplaint.id)}
                        className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                      >
                        Cargar vista previa
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-7 flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas"
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                  <span>Volver a Pruebas</span>
                </button>

                <button
                  type="button"
                  disabled={savingProfile || submittingFinal}
                  onClick={handleRequestSubmitDialog}
                  className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-sos px-6 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60"
                >
                  <ShieldAlert aria-hidden="true" className="h-4 w-4" />
                  <span>Emitir Documento de Denuncia (PDF)</span>
                </button>
              </div>
            </section>
          )}

          {step === 5 && submittedComplaint && (
            <section className="rounded-3xl border border-secondary/35 bg-bg-surface p-5 shadow-xs sm:p-8">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-secondary-soft text-secondary-text">
                  <CheckCircle2 aria-hidden="true" className="h-6 w-6" />
                </span>
                <div>
                  <p className="m-0 text-xs font-bold uppercase tracking-wide text-secondary-text">
                    Documento Emitido e Inmutable
                  </p>
                  <h2
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="mt-0.5 mb-0 font-display text-2xl font-bold text-text-primary focus:outline-none"
                  >
                    Tu Documento de Denuncia está listo
                  </h2>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-border bg-bg-canvas p-5">
                <p className="m-0 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  Código correlativo de referencia del documento
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <span className="tabular-nums font-display text-2xl font-extrabold tracking-tight text-primary">
                    {submittedComplaint.tracking_code ?? "Emitido"}
                  </span>
                  {submittedComplaint.tracking_code && (
                    <button
                      type="button"
                      onClick={() => handleCopyCode(submittedComplaint.tracking_code ?? "")}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-primary-soft hover:text-primary"
                    >
                      <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{copiedCode ? "Copiado" : "Copiar código"}</span>
                    </button>
                  )}
                </div>
                <p className="mt-2 mb-0 text-xs text-text-secondary">
                  Dirigido a{" "}
                  <strong>
                    {submittedComplaint.target_authority
                      ? TARGET_AUTHORITY_META[submittedComplaint.target_authority].label
                      : "la instancia seleccionada"}
                  </strong>{" "}
                  con sustento jurídico y{" "}
                  <strong className="tabular-nums">{evidences.length} fotografía(s)</strong> en el Anexo Fotográfico.
                </p>
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <button
                  type="button"
                  onClick={() => handlePrintPreview(submittedComplaint.id)}
                  className="inline-flex min-h-[50px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-primary/30 bg-bg-surface px-5 py-3 text-sm font-semibold text-primary hover:bg-primary-soft"
                >
                  <Printer aria-hidden="true" className="h-5 w-5" />
                  <span>Imprimir documento</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => handleDownloadPdf(submittedComplaint.id)}
                  className="inline-flex min-h-[50px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
                >
                  <Download aria-hidden="true" className="h-5 w-5" />
                  <span>
                    {downloadingPdf
                      ? "Generando descarga..."
                      : "Descargar Documento de Denuncia (PDF)"}
                  </span>
                </button>

                <a
                  href="/mis-denuncias"
                  className="inline-flex min-h-[50px] items-center justify-center rounded-xl border border-border bg-bg-surface px-5 py-3 text-sm font-semibold text-text-primary no-underline hover:bg-bg-canvas"
                >
                  Ver en Mis Denuncias
                </a>
              </div>

              <FilingAddressCard authority={submittedComplaint.target_authority} />

              <div className="mt-6">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                    Vista Previa del Documento Emitido
                  </h3>
                  <span className="tabular-nums text-xs text-text-secondary">
                    {submittedComplaint.tracking_code}
                  </span>
                </div>

                {loadingPreview ? (
                  <div className="flex min-h-[340px] items-center justify-center rounded-2xl border border-border bg-bg-canvas p-6 text-sm text-text-secondary">
                    Cargando vista previa final del Documento de Denuncia...
                  </div>
                ) : previewData ? (
                  <iframe
                    ref={finalPreviewIframeRef}
                    title="Vista previa definitiva del Documento de Denuncia"
                    srcDoc={previewData.html_preview}
                    sandbox="allow-same-origin allow-modals"
                    className="h-[480px] w-full rounded-2xl border border-border bg-white shadow-inner sm:h-[560px]"
                  />
                ) : (
                  <div className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-bg-canvas p-6 text-center">
                    <p className="m-0 text-sm text-text-secondary">
                      No pudimos cargar la vista previa automáticamente.
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadHtmlPreview(submittedComplaint.id)}
                      className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      Reintentar vista previa
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <a
                  href="/centros-de-atencion"
                  className="text-xs font-semibold text-secondary-text no-underline hover:underline"
                >
                  Ver Veterinarias y Zoonosis cercanas →
                </a>
                <button
                  type="button"
                  onClick={handleStartAnother}
                  className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-border bg-bg-canvas px-4 py-2 text-xs font-semibold text-text-primary hover:bg-primary-soft hover:text-primary"
                >
                  Redactar nueva denuncia
                </button>
              </div>
            </section>
          )}
      </div>

      <dialog
        ref={confirmDialogRef}
        aria-labelledby="confirm-submit-title"
        onCancel={(event) => {
          if (submittingFinal) {
            event.preventDefault();
          }
        }}
        onClose={() => {
          if (confirmDialogRef.current) {
            confirmDialogRef.current.returnValue = "";
          }
        }}
        className="w-full max-w-lg rounded-3xl border border-border bg-bg-surface p-6 text-text-primary shadow-xl"
      >
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sos-soft text-sos-text">
            <Info aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <h2 id="confirm-submit-title" className="m-0 font-display text-lg font-bold text-text-primary">
              ¿Emitir el Documento de Denuncia definitivo?
            </h2>
            <p className="mt-2 mb-0 text-sm leading-relaxed text-text-secondary">
              Se generará el PDF oficial dirigido a{" "}
              <strong>
                {targetAuthority ? TARGET_AUTHORITY_META[targetAuthority].label : "la instancia seleccionada"}
              </strong>{" "}
              con código correlativo único y tus <strong>{evidences.length} fotografía(s)</strong> en el Anexo Fotográfico. Luego no podrá modificarse ni eliminarse.
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            ref={cancelConfirmButtonRef}
            type="button"
            disabled={submittingFinal}
            onClick={closeSubmitDialog}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:opacity-60"
          >
            Cancelar y revisar
          </button>

          <button
            type="button"
            disabled={submittingFinal}
            onClick={handleFinalSubmit}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-sos px-5 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            <Lock aria-hidden="true" className="h-4 w-4" />
            <span>{submittingFinal ? "Generando PDF..." : "Sí, emitir Documento de Denuncia"}</span>
          </button>
        </div>
      </dialog>
    </div>
  );
}
