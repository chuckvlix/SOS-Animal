import {
  type ChangeEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { findOffenseSheet } from "../../data/offenseSheets";
import { ApiError } from "../../services/api";
import {
  clearStoredAccessToken,
  fetchCurrentUser,
  isUserAuthenticated,
  updateMyProfile,
} from "../../services/auth";
import {
  DEFAULT_CI_EXTENSION,
  openPresignedPdfDownload,
  splitCiNumber,
  splitFullName,
  toLocalDateInputValue,
} from "../../services/complaintLabels";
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
} from "../../services/complaints";
import {
  MAX_PHOTOS_PER_COMPLAINT,
  inferEvidenceType,
  requestPresignedUpload,
  uploadFileToPresignedUrl,
  validateEvidenceFile,
} from "../../services/storage";
import type {
  CiExtension,
  ComplaintEvidenceRead,
  ComplaintPreviewResponse,
  ComplaintRead,
  OffenseCategoryRead,
  OffenseMainType,
  TargetAuthority,
  UserRead,
} from "../../types";
import type { Step1OffenseCategoryProps } from "./Step1OffenseCategory";
import type { Step2IncidentFactsProps } from "./Step2IncidentFacts";
import type { Step3PartiesAndEvidenceProps } from "./Step3PartiesAndEvidence";
import type { Step4ReviewAndSubmitProps } from "./Step4ReviewAndSubmit";
import type {
  AlreadySubmittedViewProps,
  Step5SubmittedConfirmationProps,
} from "./Step5SubmittedConfirmation";
import type { SubmitConfirmDialogProps } from "./SubmitConfirmDialog";
import {
  type AccusedRowErrors,
  type AccusedRowState,
  type UploadItemState,
  type WitnessRowErrors,
  type WitnessRowState,
  type WizardFieldErrors,
  type WizardFieldKey,
  createEmptyAccusedRow,
  createEmptyWitnessRow,
  getCurrentLocalDateInputValue,
  hydrateAccusedRows,
  hydrateWitnessRows,
  redirectToLoginWithNext,
  validateAccusedRowsList,
  validateFactFields,
  validateFieldValue,
  validateStep4Fields,
  validateWitnessRowsList,
} from "./wizardHelpers";

function handleUnauthorizedError(err: unknown): boolean {
  if (err instanceof ApiError && err.status === 401) {
    clearStoredAccessToken();
    redirectToLoginWithNext();
    return true;
  }
  return false;
}

export function useComplaintWizard() {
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
            if (handleUnauthorizedError(draftErr)) {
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
        if (handleUnauthorizedError(err)) {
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
      if (handleUnauthorizedError(err)) {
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

  const bindFieldChange =
    (setter: (value: string) => void, field: WizardFieldKey) => (value: string) => {
      setter(value);
      clearFieldError(field);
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

  const validateFactInputs = () => {
    const result = validateFactFields({
      incidentDateLocal,
      incidentAddress,
      description,
      animalDescription,
      selectedCategoryId,
      latitude,
      longitude,
    });
    setFieldErrors((prev) => ({
      ...prev,
      incidentDateLocal: result.errors.incidentDateLocal,
      incidentAddress: result.errors.incidentAddress,
      description: result.errors.description,
      animalDescription: result.errors.animalDescription,
    }));
    return { message: result.message, firstInvalidField: result.firstInvalidField };
  };

  const validateStep4Inputs = () => {
    const result = validateStep4Fields({
      firstNames,
      lastNames,
      ciNumberOnly,
      domicileAddress,
      targetAuthority,
    });
    setFieldErrors((prev) => ({
      ...prev,
      firstNames: result.errors.firstNames,
      lastNames: result.errors.lastNames,
      ciNumberOnly: result.errors.ciNumberOnly,
      domicileAddress: result.errors.domicileAddress,
      targetAuthority: result.errors.targetAuthority,
    }));
    return { message: result.message, firstInvalidField: result.firstInvalidField };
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

    const {
      parties,
      rowErrors,
      message: accusedMsg,
      focusRowId,
    } = validateAccusedRowsList(accusedRows);
    setAccusedRowErrors(rowErrors);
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
        if (handleUnauthorizedError(err)) {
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
    const {
      witnesses,
      rowErrors,
      message: witnessMsg,
      focusInputKey,
    } = validateWitnessRowsList(witnessRows);
    setWitnessRowErrors(rowErrors);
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
      if (handleUnauthorizedError(err)) {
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
          if (handleUnauthorizedError(err)) {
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
      if (handleUnauthorizedError(err)) {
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
    setAccusedRows((prev) =>
      prev.length <= 1 ? [createEmptyAccusedRow()] : prev.filter((row) => row.id !== rowId),
    );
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
    setWitnessRows((prev) =>
      prev.length <= 1 ? [createEmptyWitnessRow()] : prev.filter((row) => row.id !== rowId),
    );
    setWitnessRowErrors((prev) => {
      if (!prev[rowId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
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
        if (handleUnauthorizedError(err)) {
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
      if (handleUnauthorizedError(err)) {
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

  const handleDownloadPdf = async (complaintId: string) => {
    setDownloadingPdf(true);
    setStepError(null);
    try {
      const result = await fetchComplaintPdfDownloadUrl(complaintId);
      openPresignedPdfDownload(result.download_url);
    } catch (err) {
      if (handleUnauthorizedError(err)) {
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
    void handleDownloadPdf(complaintId);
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
      if (handleUnauthorizedError(err)) {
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

  const step1Props: Step1OffenseCategoryProps = {
    stepHeadingRef,
    selectedMainType,
    selectedCategoryId,
    filteredCategories,
    selectedCategory,
    selectedSheet,
    onSelectMainType: (typeKey) => {
      setSelectedMainType(typeKey);
      if (selectedCategory && selectedCategory.main_type !== typeKey) {
        setSelectedCategoryId(null);
      }
      setStepError(null);
    },
    onSelectCategoryId: (categoryId) => {
      setSelectedCategoryId(categoryId);
      setStepError(null);
    },
    onContinue: () => {
      if (!selectedMainType || !selectedCategoryId) {
        setStepError("Selecciona si se trata de Maltrato o Biocidio y elige la modalidad específica.");
        focusStepError();
        return;
      }
      goToStep(2);
    },
  };

  const step2Props: Step2IncidentFactsProps = {
    stepHeadingRef,
    selectedCategory,
    incidentDateLocal,
    incidentAddress,
    latitude,
    longitude,
    mapExpanded,
    accusedRows,
    accusedRowErrors,
    animalDescription,
    description,
    fieldErrors,
    savingDraft,
    incidentDateInputRef,
    incidentAddressInputRef,
    descriptionInputRef,
    animalDescriptionInputRef,
    setAccusedFirstNameRef: (rowId, el) => {
      accusedFirstNameRefs.current[rowId] = el;
    },
    onIncidentDateChange: bindFieldChange(setIncidentDateLocal, "incidentDateLocal"),
    onIncidentAddressChange: bindFieldChange(setIncidentAddress, "incidentAddress"),
    onToggleMapExpanded: () => setMapExpanded((prev) => !prev),
    onCoordinatesChange: (coords) => {
      setLatitude(coords.latitude);
      setLongitude(coords.longitude);
    },
    onAddAccusedRow: () => setAccusedRows((prev) => [...prev, createEmptyAccusedRow()]),
    onUpdateAccusedRow: updateAccusedRow,
    onRemoveAccusedRow: handleRemoveAccusedRow,
    onDescriptionChange: bindFieldChange(setDescription, "description"),
    onAnimalDescriptionChange: bindFieldChange(setAnimalDescription, "animalDescription"),
    onBack: () => goToStep(1),
    onSaveDraft: () => {
      void persistDraftFacts().then((saved) => {
        if (saved) {
          setStepStatusMessage(
            "Borrador guardado. Puedes continuar al Paso 3 o retomarlo luego desde Mis Denuncias.",
          );
        }
      });
    },
    onContinue: () => {
      void persistDraftFacts().then((saved) => {
        if (saved) {
          goToStep(3);
        }
      });
    },
  };

  const step3Props: Step3PartiesAndEvidenceProps = {
    stepHeadingRef,
    witnessRows,
    witnessRowErrors,
    evidences,
    localThumbnails,
    uploadQueue,
    removingEvidenceId,
    savingDraft,
    setWitnessInputRef: (inputKey, el) => {
      witnessInputRefs.current[inputKey] = el;
    },
    onAddWitnessRow: () => setWitnessRows((prev) => [...prev, createEmptyWitnessRow()]),
    onUpdateWitnessRow: updateWitnessRow,
    onRemoveWitnessRow: handleRemoveWitnessRow,
    onPhotoSelection: (event) => void handlePhotoSelection(event),
    onDismissUploadError: (localId) =>
      setUploadQueue((prev) => prev.filter((row) => row.localId !== localId)),
    onRemoveEvidence: (evidenceId) => void handleRemoveEvidence(evidenceId),
    onBack: () => goToStep(2),
    onSaveWitnesses: () => {
      void persistDraftWitnesses().then((saved) => {
        if (saved) {
          setStepStatusMessage("Pruebas y testigos guardados en tu borrador.");
        }
      });
    },
    onContinue: () => {
      void (async () => {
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
      })();
    },
  };

  const step4Props: Step4ReviewAndSubmitProps = {
    stepHeadingRef,
    isStep4Ready,
    firstNames,
    lastNames,
    ciNumberOnly,
    ciExtension,
    domicileAddress,
    targetAuthority,
    fieldErrors,
    savingProfile,
    loadingPreview,
    submittingFinal,
    previewData,
    draftComplaint,
    evidencesCount: evidences.length,
    firstNamesInputRef,
    lastNamesInputRef,
    ciInputRef,
    domicileInputRef,
    authorityFieldsetRef,
    onFirstNamesChange: bindFieldChange(setFirstNames, "firstNames"),
    onLastNamesChange: bindFieldChange(setLastNames, "lastNames"),
    onCiNumberOnlyChange: bindFieldChange(setCiNumberOnly, "ciNumberOnly"),
    onCiExtensionChange: setCiExtension,
    onDomicileAddressChange: bindFieldChange(setDomicileAddress, "domicileAddress"),
    onSelectAuthority: (nextAuthority) => {
      void (async () => {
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
      })();
    },
    onRefreshProfileAndPreview: (event?: SyntheticEvent<HTMLFormElement>) => {
      if (event) {
        event.preventDefault();
      }
      if (!draftComplaint) {
        return;
      }
      void (async () => {
        const saved = await persistProfileAndAuthority();
        if (!saved) {
          return;
        }
        await loadHtmlPreview(saved.complaint.id);
        setStepStatusMessage(
          "Datos del denunciante, instancia y vista previa del Documento de Denuncia actualizados.",
        );
      })();
    },
    onRetryPreview: (complaintId) => void loadHtmlPreview(complaintId),
    onBack: () => goToStep(3),
    onRequestSubmitDialog: () => {
      void (async () => {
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
      })();
    },
  };

  const step5Props: Omit<Step5SubmittedConfirmationProps, "submittedComplaint"> = {
    stepHeadingRef,
    evidencesCount: evidences.length,
    copiedCode,
    downloadingPdf,
    loadingPreview,
    previewData,
    onCopyCode: (code) => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopiedCode(true);
          window.setTimeout(() => setCopiedCode(false), 2400);
        } catch {
          setCopiedCode(false);
        }
      })();
    },
    onPrintPreview: handlePrintPreview,
    onDownloadPdf: (complaintId) => void handleDownloadPdf(complaintId),
    onRetryPreview: (complaintId) => void loadHtmlPreview(complaintId),
    onStartAnother: handleStartAnother,
  };

  const alreadySubmittedProps: Omit<AlreadySubmittedViewProps, "complaint"> = {
    stepError,
    downloadingPdf,
    loadingPreview,
    previewData,
    onPrintPreview: handlePrintPreview,
    onDownloadPdf: (complaintId) => void handleDownloadPdf(complaintId),
  };

  const confirmDialogProps: SubmitConfirmDialogProps = {
    dialogRef: confirmDialogRef,
    cancelButtonRef: cancelConfirmButtonRef,
    targetAuthority,
    evidencesCount: evidences.length,
    submittingFinal,
    onClose: closeSubmitDialog,
    onConfirmSubmit: () => void handleFinalSubmit(),
  };

  return {
    initializing,
    loadError,
    alreadySubmittedView,
    submittedComplaint,
    step,
    savingDraft,
    savingProfile,
    selectedCategoryId,
    draftComplaint,
    draftWarning,
    stepError,
    stepErrorRef,
    stepStatusMessage,
    handleStepperJump,
    step1Props,
    step2Props,
    step3Props,
    step4Props,
    step5Props,
    alreadySubmittedProps,
    confirmDialogProps,
  };
}
