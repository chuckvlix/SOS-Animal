import { ArrowLeft, ArrowRight, Camera, Plus, Save, Trash2, Upload, Users } from "lucide-react";
import type { ChangeEvent, RefObject } from "react";
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  MAX_EVIDENCE_FILE_SIZE_MB,
  MAX_PHOTOS_PER_COMPLAINT,
  formatFileSize,
} from "../../services/storage";
import type { ComplaintEvidenceRead } from "../../types";
import {
  MAX_PARTY_ROWS,
  type UploadItemState,
  type WitnessRowErrors,
  type WitnessRowState,
} from "./wizardHelpers";

export interface Step3PartiesAndEvidenceProps {
  stepHeadingRef: RefObject<HTMLHeadingElement | null>;
  witnessRows: WitnessRowState[];
  witnessRowErrors: Record<string, WitnessRowErrors>;
  evidences: ComplaintEvidenceRead[];
  localThumbnails: Record<string, string>;
  uploadQueue: UploadItemState[];
  removingEvidenceId: string | null;
  savingDraft: boolean;
  setWitnessInputRef: (inputKey: string, el: HTMLInputElement | null) => void;
  onAddWitnessRow: () => void;
  onUpdateWitnessRow: (rowId: string, field: "firstName" | "lastName", value: string) => void;
  onRemoveWitnessRow: (rowId: string) => void;
  onPhotoSelection: (event: ChangeEvent<HTMLInputElement>) => void;
  onDismissUploadError: (localId: string) => void;
  onRemoveEvidence: (evidenceId: string) => void;
  onBack: () => void;
  onSaveWitnesses: () => void;
  onContinue: () => void;
}

const PHOTO_ACCEPT_ATTRIBUTE = ALLOWED_EVIDENCE_MIME_TYPES.join(",");

export default function Step3PartiesAndEvidence({
  stepHeadingRef,
  witnessRows,
  witnessRowErrors,
  evidences,
  localThumbnails,
  uploadQueue,
  removingEvidenceId,
  savingDraft,
  setWitnessInputRef,
  onAddWitnessRow,
  onUpdateWitnessRow,
  onRemoveWitnessRow,
  onPhotoSelection,
  onDismissUploadError,
  onRemoveEvidence,
  onBack,
  onSaveWitnesses,
  onContinue,
}: Step3PartiesAndEvidenceProps) {
  return (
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
              onClick={onAddWitnessRow}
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
                      onClick={() => onRemoveWitnessRow(row.id)}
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
                          setWitnessInputRef(`${row.id}:first`, el);
                        }}
                        id={firstId}
                        type="text"
                        maxLength={100}
                        value={row.firstName}
                        onChange={(e) => onUpdateWitnessRow(row.id, "firstName", e.target.value)}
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
                          setWitnessInputRef(`${row.id}:last`, el);
                        }}
                        id={lastId}
                        type="text"
                        maxLength={100}
                        value={row.lastName}
                        onChange={(e) => onUpdateWitnessRow(row.id, "lastName", e.target.value)}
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
                se permiten imágenes <strong>JPG, PNG o WEBP</strong> (máx.{" "}
                {MAX_EVIDENCE_FILE_SIZE_MB} MB c/u).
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
                accept={PHOTO_ACCEPT_ATTRIBUTE}
                multiple
                disabled={evidences.length >= MAX_PHOTOS_PER_COMPLAINT || savingDraft}
                onChange={onPhotoSelection}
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
                        onClick={() => onDismissUploadError(item.localId)}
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
                        onClick={() => onRemoveEvidence(ev.id)}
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
            onClick={onBack}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            <span>Atrás</span>
          </button>

          <button
            type="button"
            disabled={savingDraft}
            onClick={onSaveWitnesses}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-canvas px-4 py-2 text-sm font-semibold text-text-primary hover:bg-primary-soft hover:text-primary disabled:opacity-60"
          >
            <Save aria-hidden="true" className="h-4 w-4" />
            <span>{savingDraft ? "Guardando..." : "Guardar borrador"}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={savingDraft}
          onClick={onContinue}
          className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
        >
          <span>Continuar a Denunciante</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
