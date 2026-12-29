export type UserRole = "ciudadano" | "admin";

export type OffenseMainType = "MALTRATO" | "BIOCIDIO";

export type ComplaintStatus = "BORRADOR" | "ENVIADA";

export type EvidenceType = "FOTO";

export type TargetAuthority = "FISCALIA" | "FELCDA";

export type CiExtension = "CH" | "PO" | "LP" | "SC" | "CB" | "OR" | "TJ" | "BE" | "PD";

export interface AccusedParty {
  first_name: string;
  last_name?: string | null;
  address?: string | null;
}

export interface ComplaintWitness {
  first_name: string;
  last_name: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
}

export interface UserRead {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  ci_number: string | null;
  phone: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
}

export interface UserRegisterRequest {
  full_name: string;
  email: string;
  password: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
}

export interface UserProfileUpdate {
  full_name?: string;
  ci_number?: string;
  phone?: string;
  address?: string;
}

export interface UserRoleUpdate {
  role: UserRole;
}

export interface PresignedUploadRequest {
  mime_type: string;
  file_size_bytes: number;
}

export interface PresignedUploadResponse {
  upload_url: string;
  object_key: string;
  expires_in_seconds: number;
}

export interface OffenseCategoryRead {
  id: number;
  main_type: OffenseMainType;
  subtype_name: string;
  legal_basis: string;
}

export interface ComplaintEvidenceRead {
  id: string;
  complaint_id: string;
  evidence_type: EvidenceType;
  object_key: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
}

export interface ComplaintRead {
  id: string;
  tracking_code: string | null;
  user_id: string;
  offense_category_id: number;
  incident_date: string;
  incident_address: string;
  latitude: number | null;
  longitude: number | null;
  accused_parties: AccusedParty[];
  witnesses: ComplaintWitness[];
  target_authority: TargetAuthority | null;
  animal_description: string | null;
  description: string;
  status: ComplaintStatus;
  is_immutable: boolean;
  pdf_object_key: string | null;
  created_at: string;
  submitted_at: string | null;
  offense_category?: OffenseCategoryRead | null;
  evidences: ComplaintEvidenceRead[];
}

export interface ComplaintCreateRequest {
  offense_category_id: number;
  incident_date: string;
  incident_address: string;
  latitude?: number | null;
  longitude?: number | null;
  accused_parties?: AccusedParty[];
  witnesses?: ComplaintWitness[];
  target_authority?: TargetAuthority | null;
  animal_description: string;
  description: string;
}

export interface ComplaintUpdateRequest {
  offense_category_id?: number;
  incident_date?: string;
  incident_address?: string;
  latitude?: number | null;
  longitude?: number | null;
  accused_parties?: AccusedParty[];
  witnesses?: ComplaintWitness[];
  target_authority?: TargetAuthority | null;
  animal_description?: string;
  description?: string;
}

export interface ComplaintEvidenceCreateRequest {
  evidence_type: EvidenceType;
  object_key: string;
  mime_type: string;
  file_size_bytes: number;
}

export interface ComplaintPreviewResponse {
  complaint_id: string;
  title: "DOCUMENTO DE DENUNCIA";
  html_preview: string;
}

export interface ComplaintDownloadUrlResponse {
  download_url: string;
  object_key: string;
  expires_in_seconds: number;
}

export interface ComplaintCategoryStat {
  category_id: number;
  main_type: OffenseMainType;
  subtype_name: string;
  count: number;
}

export interface ComplaintStatsRead {
  total_submitted: number;
  total_maltrato: number;
  total_biocidio: number;
  total_with_coordinates: number;
  total_photos: number;
  by_category: ComplaintCategoryStat[];
}

export type LostPetSpecies = "PERRO" | "GATO" | "OTRO";

export type LostPetStatus = "EXTRAVIADA" | "ENCONTRADA" | "ARCHIVADA";

export interface LostPetPublicCardRead {
  id: string;
  name: string;
  lost_date: string;
  lost_zone: string;
  photo_url: string;
  created_at: string;
}

export interface LostPetPublicDetailRead {
  id: string;
  species: LostPetSpecies;
  name: string;
  description: string;
  lost_date: string;
  lost_zone: string;
  latitude: number | null;
  longitude: number | null;
  contact_phone: string;
  reward_amount: number | null;
  photo_url: string;
  created_at: string;
}

export interface LostPetOwnerRead extends LostPetPublicDetailRead {
  status: LostPetStatus;
  archived_reason: string | null;
  updated_at: string;
  found_at: string | null;
  archived_at: string | null;
}

export interface LostPetAdminRead extends LostPetOwnerRead {
  user_id: string;
  reporter_name: string;
  reporter_email: string;
}

export interface LostPetCreateRequest {
  species: LostPetSpecies;
  name: string;
  description: string;
  lost_date: string;
  lost_zone: string;
  latitude?: number | null;
  longitude?: number | null;
  contact_phone: string;
  reward_amount?: number | null;
  photo_object_key: string;
  photo_mime_type: string;
  photo_size_bytes: number;
}

export interface LostPetUpdateRequest {
  species?: LostPetSpecies;
  name?: string;
  description?: string;
  lost_date?: string;
  lost_zone?: string;
  latitude?: number | null;
  longitude?: number | null;
  contact_phone?: string;
  reward_amount?: number | null;
  photo_object_key?: string;
  photo_mime_type?: string;
  photo_size_bytes?: number;
}

export interface LostPetArchiveRequest {
  reason?: string | null;
}

export interface LostPetSpeciesStatRead {
  species: LostPetSpecies;
  total: number;
  active: number;
  found: number;
  archived: number;
}

export interface LostPetStatsRead {
  total_reported: number;
  total_active: number;
  total_found: number;
  total_archived: number;
  total_with_reward: number;
  total_with_coordinates: number;
  by_species: LostPetSpeciesStatRead[];
}

export type {
  AttentionCenterItem,
  CenterSectionType,
} from "./centers";
