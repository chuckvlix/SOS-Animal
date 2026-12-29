import type {
  LostPetAdminRead,
  LostPetArchiveRequest,
  LostPetCreateRequest,
  LostPetOwnerRead,
  LostPetPublicCardRead,
  LostPetPublicDetailRead,
  LostPetSpecies,
  LostPetStatsRead,
  LostPetStatus,
  LostPetUpdateRequest,
} from "../types";
import { apiRequest } from "./api";
import {
  requestPresignedUpload,
  uploadFileToPresignedUrl,
  validateEvidenceFile,
} from "./storage";

export const LOST_PET_SPECIES_META: Record<
  LostPetSpecies,
  { label: string; pluralLabel: string }
> = {
  PERRO: { label: "Perro", pluralLabel: "Perros" },
  GATO: { label: "Gato", pluralLabel: "Gatos" },
  OTRO: { label: "Otro", pluralLabel: "Otros" },
};

export const LOST_PET_STATUS_META: Record<
  LostPetStatus,
  { label: string; className: string }
> = {
  EXTRAVIADA: {
    label: "Extraviada",
    className: "border border-sos/25 bg-sos-soft text-sos-text",
  },
  ENCONTRADA: {
    label: "Encontrada",
    className: "border border-secondary/25 bg-secondary-soft text-secondary-text",
  },
  ARCHIVADA: {
    label: "Archivada",
    className: "border border-border bg-slate-100 text-text-secondary",
  },
};

export function getBoliviaTodayIsoDate(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

export function formatRewardBs(amount: number): string {
  return `Bs. ${amount.toLocaleString("es-BO", {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}

export function buildWhatsAppHref(phone: string, petName: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 8 && (digits.startsWith("6") || digits.startsWith("7"))) {
    digits = `591${digits}`;
  }
  const message = `Hola, vi el reporte de "${petName}" en SOS Animal Sucre y tengo información que puede ayudar.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export interface UploadedLostPetPhoto {
  photo_object_key: string;
  photo_mime_type: string;
  photo_size_bytes: number;
}

export async function uploadLostPetPhoto(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadedLostPetPhoto> {
  const { mimeType, sizeBytes } = validateEvidenceFile(file);
  const presigned = await requestPresignedUpload({
    mime_type: mimeType,
    file_size_bytes: sizeBytes,
  });
  await uploadFileToPresignedUrl(presigned.upload_url, file, mimeType, onProgress);
  return {
    photo_object_key: presigned.object_key,
    photo_mime_type: mimeType,
    photo_size_bytes: sizeBytes,
  };
}

export interface PublicLostPetsQuery {
  species?: LostPetSpecies;
  search?: string;
  limit?: number;
  offset?: number;
}

export function fetchPublicLostPets(
  params: PublicLostPetsQuery = {},
): Promise<LostPetPublicCardRead[]> {
  const query = new URLSearchParams();
  if (params.species) {
    query.set("species", params.species);
  }
  if (params.search && params.search.trim()) {
    query.set("search", params.search.trim());
  }
  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }
  const qs = query.toString();
  return apiRequest<LostPetPublicCardRead[]>(qs ? `/lost-pets?${qs}` : "/lost-pets");
}

export function fetchPublicLostPetDetail(petId: string): Promise<LostPetPublicDetailRead> {
  return apiRequest<LostPetPublicDetailRead>(`/lost-pets/${encodeURIComponent(petId)}`);
}

export function fetchMyLostPets(limit = 50, offset = 0): Promise<LostPetOwnerRead[]> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return apiRequest<LostPetOwnerRead[]>(`/lost-pets/me?${query.toString()}`);
}

export function createLostPetReport(
  payload: LostPetCreateRequest,
): Promise<LostPetOwnerRead> {
  return apiRequest<LostPetOwnerRead>("/lost-pets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateLostPetReport(
  petId: string,
  payload: LostPetUpdateRequest,
): Promise<LostPetOwnerRead> {
  return apiRequest<LostPetOwnerRead>(`/lost-pets/${encodeURIComponent(petId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function markLostPetFound(petId: string): Promise<LostPetOwnerRead> {
  return apiRequest<LostPetOwnerRead>(`/lost-pets/${encodeURIComponent(petId)}/mark-found`, {
    method: "POST",
  });
}

export function fetchAdminLostPetStats(): Promise<LostPetStatsRead> {
  return apiRequest<LostPetStatsRead>("/lost-pets/admin/stats");
}

export interface AdminLostPetsQuery {
  status?: LostPetStatus;
  species?: LostPetSpecies;
  search?: string;
  limit?: number;
  offset?: number;
}

export function fetchAdminLostPets(
  params: AdminLostPetsQuery = {},
): Promise<LostPetAdminRead[]> {
  const query = new URLSearchParams();
  if (params.status) {
    query.set("status", params.status);
  }
  if (params.species) {
    query.set("species", params.species);
  }
  if (params.search && params.search.trim()) {
    query.set("search", params.search.trim());
  }
  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number") {
    query.set("offset", String(params.offset));
  }
  const qs = query.toString();
  return apiRequest<LostPetAdminRead[]>(qs ? `/lost-pets/admin?${qs}` : "/lost-pets/admin");
}

export function archiveAdminLostPet(
  petId: string,
  payload: LostPetArchiveRequest = {},
): Promise<LostPetAdminRead> {
  return apiRequest<LostPetAdminRead>(
    `/lost-pets/admin/${encodeURIComponent(petId)}/archive`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteAdminLostPet(petId: string): Promise<void> {
  return apiRequest<void>(`/lost-pets/admin/${encodeURIComponent(petId)}`, {
    method: "DELETE",
  });
}
