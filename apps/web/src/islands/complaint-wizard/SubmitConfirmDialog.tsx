import { Info, Lock } from "lucide-react";
import type { RefObject } from "react";
import { TARGET_AUTHORITY_META } from "../../services/complaintLabels";
import type { TargetAuthority } from "../../types";

export interface SubmitConfirmDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  cancelButtonRef: RefObject<HTMLButtonElement | null>;
  targetAuthority: TargetAuthority | null;
  evidencesCount: number;
  submittingFinal: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
}

export default function SubmitConfirmDialog({
  dialogRef,
  cancelButtonRef,
  targetAuthority,
  evidencesCount,
  submittingFinal,
  onClose,
  onConfirmSubmit,
}: SubmitConfirmDialogProps) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-submit-title"
      onCancel={(event) => {
        if (submittingFinal) {
          event.preventDefault();
        }
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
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
              {targetAuthority
                ? TARGET_AUTHORITY_META[targetAuthority].label
                : "la instancia seleccionada"}
            </strong>{" "}
            con código correlativo único y tus <strong>{evidencesCount} fotografía(s)</strong> en el Anexo Fotográfico. Luego no podrá modificarse ni eliminarse.
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2.5">
        <button
          ref={cancelButtonRef}
          type="button"
          disabled={submittingFinal}
          onClick={onClose}
          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas disabled:opacity-60"
        >
          Cancelar y revisar
        </button>

        <button
          type="button"
          disabled={submittingFinal}
          onClick={onConfirmSubmit}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-sos px-5 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
        >
          <Lock aria-hidden="true" className="h-4 w-4" />
          <span>{submittingFinal ? "Generando PDF..." : "Sí, emitir Documento de Denuncia"}</span>
        </button>
      </div>
    </dialog>
  );
}
