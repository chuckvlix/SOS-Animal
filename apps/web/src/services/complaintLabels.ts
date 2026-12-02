import type {
  CiExtension,
  ComplaintStatus,
  OffenseMainType,
  TargetAuthority,
  UserRole,
} from "../types";

export interface BadgeMeta {
  readonly label: string;
  readonly badgeClass: string;
}

export const COMPLAINT_STATUS_META: Record<ComplaintStatus, BadgeMeta & { readonly description: string }> = {
  BORRADOR: {
    label: "Borrador editable",
    badgeClass: "border-border bg-bg-canvas text-text-secondary",
    description: "Puedes editar los hechos, las fotografías y tus datos antes de emitir el Documento de Denuncia.",
  },
  ENVIADA: {
    label: "Documento emitido",
    badgeClass: "border-primary/25 bg-primary-soft text-primary",
    description: "Documento de Denuncia emitido e inmutable con Anexo Fotográfico, listo para descargar e imprimir en PDF.",
  },
};

export const OFFENSE_MAIN_TYPE_META: Record<
  OffenseMainType,
  BadgeMeta & { readonly article: string; readonly summary: string }
> = {
  MALTRATO: {
    label: "Maltrato animal",
    article: "Código Penal Art. 350 bis (Tratos crueles)",
    badgeClass: "border-primary/25 bg-primary-soft text-primary",
    summary: "Agresiones físicas, negligencia, abandono, explotación, confinamiento o falta de atención médica.",
  },
  BIOCIDIO: {
    label: "Biocidio",
    article: "Código Penal Art. 350 ter (Biocidio)",
    badgeClass: "border-sos/25 bg-sos-soft text-sos-text",
    summary: "Muerte intencional o derivada de crueldad, ensañamiento o motivos fútiles contra uno o más animales.",
  },
};

export const USER_ROLE_META: Record<UserRole, BadgeMeta> = {
  ciudadano: {
    label: "Ciudadano",
    badgeClass: "border-border bg-bg-canvas text-text-secondary",
  },
  admin: {
    label: "Administrador",
    badgeClass: "border-primary/25 bg-primary-soft text-primary",
  },
};

export const CI_EXTENSIONS: readonly CiExtension[] = [
  "CH",
  "PO",
  "LP",
  "SC",
  "CB",
  "OR",
  "TJ",
  "BE",
  "PD",
] as const;

export const DEFAULT_CI_EXTENSION: CiExtension = "CH";

export const TARGET_AUTHORITY_META: Record<
  TargetAuthority,
  {
    readonly label: string;
    readonly shortLabel: string;
    readonly subtitle: string;
    readonly badge: string;
  }
> = {
  FISCALIA: {
    label: "Fiscalía Departamental de Chuquisaca",
    shortLabel: "Fiscalía",
    subtitle: "Ministerio Público · Denuncias penales por Maltrato (Art. 350 bis) y Biocidio (Art. 350 ter).",
    badge: "Ministerio Público",
  },
  FELCDA: {
    label: "FELCDA (Policía Boliviana)",
    shortLabel: "FELCDA",
    subtitle: "Fuerza Especial de Lucha Contra Delitos Ambientales · Recepción policial y atención 24h en flagrancia.",
    badge: "Policía Boliviana",
  },
};

export function splitFullName(fullName: string): {
  firstNames: string;
  lastNames: string;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstNames: "", lastNames: "" };
  }
  if (parts.length === 1) {
    return { firstNames: parts[0], lastNames: "" };
  }
  if (parts.length === 2) {
    return { firstNames: parts[0], lastNames: parts[1] };
  }
  if (parts.length === 3) {
    return { firstNames: parts[0], lastNames: `${parts[1]} ${parts[2]}` };
  }
  return {
    firstNames: parts.slice(0, 2).join(" "),
    lastNames: parts.slice(2).join(" "),
  };
}

export function splitCiNumber(ciNumber: string | null | undefined): {
  number: string;
  extension: CiExtension;
} {
  const cleaned = (ciNumber ?? "").trim();
  if (!cleaned) {
    return { number: "", extension: DEFAULT_CI_EXTENSION };
  }
  const match = cleaned.match(/^(.*?)\s*[-\s]+(CH|PO|LP|SC|CB|OR|TJ|BE|PD)$/i);
  if (match && match[1]) {
    const ext = match[2].toUpperCase() as CiExtension;
    return { number: match[1].trim(), extension: ext };
  }
  return { number: cleaned, extension: DEFAULT_CI_EXTENSION };
}

export function formatDateTimeDisplay(isoString: string | null | undefined): string {
  if (!isoString) {
    return "Pendiente";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatDateOnlyDisplay(isoString: string | null | undefined): string {
  if (!isoString) {
    return "Pendiente";
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(isoString)) {
    const [year, month, day] = isoString.slice(0, 10).split("-").map(Number);
    const date = new Date(year, month - 1, day);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("es-BO", {
        dateStyle: "medium",
      }).format(date);
    }
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "medium",
  }).format(date);
}

export function toLocalDateTimeInputValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function getCurrentLocalDateTimeInputValue(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function formatLocalDateTimeInputDisplay(localInput: string | null | undefined): string {
  if (!localInput || !localInput.trim()) {
    return "Pendiente";
  }
  const parsed = new Date(localInput);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha pendiente";
  }
  return formatDateTimeDisplay(parsed.toISOString());
}

export function toLocalDateInputValue(isoString: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(isoString)) {
    return isoString.slice(0, 10);
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getCurrentLocalDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatLocalDateInputDisplay(localInput: string | null | undefined): string {
  if (!localInput || !localInput.trim()) {
    return "Pendiente";
  }
  const [year, month, day] = localInput.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) {
    return "Fecha pendiente";
  }
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "medium",
  }).format(date);
}

export function openPresignedPdfDownload(downloadUrl: string): void {
  const opened = window.open(downloadUrl, "_blank", "noopener,noreferrer");
  if (!opened) {
    const anchor = document.createElement("a");
    anchor.href = downloadUrl;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }
}
