import { getCurrentLocalDateInputValue } from "../../services/complaintLabels";
import type {
  AccusedParty,
  ComplaintRead,
  ComplaintWitness,
  TargetAuthority,
} from "../../types";

export { getCurrentLocalDateInputValue };

export interface UploadItemState {
  localId: string;
  fileName: string;
  fileSizeBytes: number;
  progress: number;
  status: "uploading" | "error";
  errorMessage?: string;
}

export interface AccusedRowState {
  id: string;
  firstName: string;
  lastName: string;
  address: string;
}

export interface WitnessRowState {
  id: string;
  firstName: string;
  lastName: string;
}

export interface AccusedRowErrors {
  firstName?: string;
  lastName?: string;
  address?: string;
}

export interface WitnessRowErrors {
  firstName?: string;
  lastName?: string;
}

export type FactFieldKey =
  | "incidentDateLocal"
  | "incidentAddress"
  | "description"
  | "animalDescription";

export type ProfileFieldKey =
  | "firstNames"
  | "lastNames"
  | "ciNumberOnly"
  | "domicileAddress"
  | "targetAuthority";

export type WizardFieldKey = FactFieldKey | ProfileFieldKey;
export type WizardFieldErrors = Partial<Record<WizardFieldKey, string>>;

export const MAX_PARTY_ROWS = 20;

export const STEP_LABELS = [
  "1. Tipificación",
  "2. Hechos",
  "3. Pruebas",
  "4. Denunciante y Revisión",
  "5. Emisión y Descarga",
] as const;

export const CI_NUMBER_REGEX = /^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;

export function makeRowId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyAccusedRow(): AccusedRowState {
  return { id: makeRowId("accused"), firstName: "", lastName: "", address: "" };
}

export function createEmptyWitnessRow(): WitnessRowState {
  return { id: makeRowId("witness"), firstName: "", lastName: "" };
}

export function countDigits(value: string): number {
  let count = 0;
  for (const ch of value) {
    if (ch >= "0" && ch <= "9") {
      count += 1;
    }
  }
  return count;
}

export function redirectToLoginWithNext(): void {
  const nextPath = window.location.pathname + window.location.search;
  window.location.replace(`/login?next=${encodeURIComponent(nextPath)}`);
}

export function validateFieldValue(field: WizardFieldKey, rawValue: string): string | undefined {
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

export function hydrateAccusedRows(complaint: ComplaintRead): AccusedRowState[] {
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

export function hydrateWitnessRows(complaint: ComplaintRead): WitnessRowState[] {
  if (complaint.witnesses && complaint.witnesses.length > 0) {
    return complaint.witnesses.map((witness) => ({
      id: makeRowId("witness"),
      firstName: witness.first_name ?? "",
      lastName: witness.last_name ?? "",
    }));
  }
  return [createEmptyWitnessRow()];
}

export function validateAccusedRowsList(rows: AccusedRowState[]): {
  parties: AccusedParty[] | null;
  rowErrors: Record<string, AccusedRowErrors>;
  message: string | null;
  focusRowId: string | null;
} {
  const rowErrors: Record<string, AccusedRowErrors> = {};
  const parties: AccusedParty[] = [];
  let firstMessage: string | null = null;
  let focusRowId: string | null = null;

  for (const row of rows) {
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

  if (firstMessage) {
    return { parties: null, rowErrors, message: firstMessage, focusRowId };
  }
  return { parties, rowErrors, message: null, focusRowId: null };
}

export function validateWitnessRowsList(rows: WitnessRowState[]): {
  witnesses: ComplaintWitness[] | null;
  rowErrors: Record<string, WitnessRowErrors>;
  message: string | null;
  focusInputKey: string | null;
} {
  const rowErrors: Record<string, WitnessRowErrors> = {};
  const witnesses: ComplaintWitness[] = [];
  let firstMessage: string | null = null;
  let focusInputKey: string | null = null;

  for (const row of rows) {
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

  if (firstMessage) {
    return { witnesses: null, rowErrors, message: firstMessage, focusInputKey };
  }
  return { witnesses, rowErrors, message: null, focusInputKey: null };
}

function collectFieldErrors<K extends WizardFieldKey>(
  entries: ReadonlyArray<[K, string]>,
): { errors: WizardFieldErrors; message: string | null; firstInvalidField: K | null } {
  const errors: WizardFieldErrors = {};
  let firstInvalidField: K | null = null;
  let firstMessage: string | null = null;

  for (const [key, value] of entries) {
    const error = validateFieldValue(key, value);
    if (error) {
      errors[key] = error;
      if (!firstInvalidField) {
        firstInvalidField = key;
        firstMessage = error;
      }
    }
  }

  return { errors, message: firstMessage, firstInvalidField };
}

export function validateFactFields(params: {
  incidentDateLocal: string;
  incidentAddress: string;
  description: string;
  animalDescription: string;
  selectedCategoryId: number | null;
  latitude: number | null;
  longitude: number | null;
}): {
  errors: WizardFieldErrors;
  message: string | null;
  firstInvalidField: FactFieldKey | null;
} {
  const { errors, message, firstInvalidField } = collectFieldErrors<FactFieldKey>([
    ["incidentDateLocal", params.incidentDateLocal],
    ["incidentAddress", params.incidentAddress],
    ["description", params.description],
    ["animalDescription", params.animalDescription],
  ]);

  if (message) {
    return { errors, message, firstInvalidField };
  }

  if (!params.selectedCategoryId) {
    return {
      errors,
      message: "Selecciona una tipificación y modalidad válida en el Paso 1 antes de guardar.",
      firstInvalidField: null,
    };
  }

  if ((params.latitude === null) !== (params.longitude === null)) {
    return {
      errors,
      message: "Las coordenadas GPS deben completarse o limpiarse en conjunto.",
      firstInvalidField: null,
    };
  }

  return { errors, message: null, firstInvalidField: null };
}

export function validateStep4Fields(params: {
  firstNames: string;
  lastNames: string;
  ciNumberOnly: string;
  domicileAddress: string;
  targetAuthority: TargetAuthority | null;
}): {
  errors: WizardFieldErrors;
  message: string | null;
  firstInvalidField: ProfileFieldKey | null;
} {
  return collectFieldErrors<ProfileFieldKey>([
    ["firstNames", params.firstNames],
    ["lastNames", params.lastNames],
    ["ciNumberOnly", params.ciNumberOnly],
    ["domicileAddress", params.domicileAddress],
    ["targetAuthority", params.targetAuthority ?? ""],
  ]);
}
