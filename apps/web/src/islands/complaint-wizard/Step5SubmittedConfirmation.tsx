import { CheckCircle2, Copy, Download, Lock, Printer } from "lucide-react";
import type { RefObject } from "react";
import { COMPLAINT_STATUS_META, TARGET_AUTHORITY_META } from "../../services/complaintLabels";
import type { ComplaintPreviewResponse, ComplaintRead } from "../../types";
import ComplaintPreviewFrame from "./ComplaintPreviewFrame";
import FilingAddressCard from "./FilingAddressCard";

export interface Step5SubmittedConfirmationProps {
  stepHeadingRef: RefObject<HTMLHeadingElement | null>;
  submittedComplaint: ComplaintRead;
  evidencesCount: number;
  copiedCode: boolean;
  downloadingPdf: boolean;
  loadingPreview: boolean;
  previewData: ComplaintPreviewResponse | null;
  onCopyCode: (code: string) => void;
  onPrintPreview: (complaintId: string) => void;
  onDownloadPdf: (complaintId: string) => void;
  onRetryPreview: (complaintId: string) => void;
  onStartAnother: () => void;
}

export default function Step5SubmittedConfirmation({
  stepHeadingRef,
  submittedComplaint,
  evidencesCount,
  copiedCode,
  downloadingPdf,
  loadingPreview,
  previewData,
  onCopyCode,
  onPrintPreview,
  onDownloadPdf,
  onRetryPreview,
  onStartAnother,
}: Step5SubmittedConfirmationProps) {
  return (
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
              onClick={() => onCopyCode(submittedComplaint.tracking_code ?? "")}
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
          <strong className="tabular-nums">{evidencesCount} fotografía(s)</strong> en el Anexo Fotográfico.
        </p>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={() => onPrintPreview(submittedComplaint.id)}
          className="inline-flex min-h-[50px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-primary/30 bg-bg-surface px-5 py-3 text-sm font-semibold text-primary hover:bg-primary-soft"
        >
          <Printer aria-hidden="true" className="h-5 w-5" />
          <span>Imprimir documento</span>
        </button>

        <button
          type="button"
          disabled={downloadingPdf}
          onClick={() => onDownloadPdf(submittedComplaint.id)}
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

        <ComplaintPreviewFrame
          previewData={previewData}
          loadingPreview={loadingPreview}
          iframeTitle="Vista previa definitiva del Documento de Denuncia"
          loadingMessage="Cargando vista previa final del Documento de Denuncia..."
          loadingMinHeightClassName="min-h-[340px]"
          iframeHeightClassName="h-[480px] sm:h-[560px]"
          fallbackMinHeightClassName="min-h-[180px]"
          fallbackMessage="No pudimos cargar la vista previa automáticamente."
          retryLabel="Reintentar vista previa"
          onRetry={() => onRetryPreview(submittedComplaint.id)}
        />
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
          onClick={onStartAnother}
          className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-border bg-bg-canvas px-4 py-2 text-xs font-semibold text-text-primary hover:bg-primary-soft hover:text-primary"
        >
          Redactar nueva denuncia
        </button>
      </div>
    </section>
  );
}

export interface AlreadySubmittedViewProps {
  complaint: ComplaintRead;
  stepError: string | null;
  downloadingPdf: boolean;
  loadingPreview: boolean;
  previewData: ComplaintPreviewResponse | null;
  onPrintPreview: (complaintId: string) => void;
  onDownloadPdf: (complaintId: string) => void;
}

export function AlreadySubmittedView({
  complaint,
  stepError,
  downloadingPdf,
  loadingPreview,
  previewData,
  onPrintPreview,
  onDownloadPdf,
}: AlreadySubmittedViewProps) {
  const statusMeta = COMPLAINT_STATUS_META[complaint.status];

  return (
    <div className="mx-auto max-w-5xl space-y-6 rounded-3xl border border-border bg-bg-surface p-6 shadow-xs sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
        >
          <Lock aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{statusMeta.label}</span>
        </span>
        {complaint.tracking_code && (
          <span className="tabular-nums text-xs font-bold text-text-primary">
            {complaint.tracking_code}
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
          onClick={() => onPrintPreview(complaint.id)}
          className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-primary/30 bg-bg-surface px-5 py-2.5 text-sm font-semibold text-primary hover:bg-primary-soft"
        >
          <Printer aria-hidden="true" className="h-4 w-4" />
          <span>Imprimir documento</span>
        </button>

        <button
          type="button"
          disabled={downloadingPdf}
          onClick={() => onDownloadPdf(complaint.id)}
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

      <FilingAddressCard authority={complaint.target_authority} />

      <div>
        <h2 className="mb-2 font-display text-sm font-bold text-text-primary">
          Vista Previa del Documento Emitido
        </h2>
        <ComplaintPreviewFrame
          previewData={previewData}
          loadingPreview={loadingPreview}
          iframeTitle="Vista previa del Documento de Denuncia emitido"
          loadingMessage="Cargando vista previa del documento emitido..."
          loadingMinHeightClassName="min-h-[300px]"
          iframeHeightClassName="h-[480px] sm:h-[560px]"
        />
      </div>
    </div>
  );
}
