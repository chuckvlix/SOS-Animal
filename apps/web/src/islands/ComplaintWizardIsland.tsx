import { AlertTriangle, Check, CheckCircle2 } from "lucide-react";
import Step1OffenseCategory from "./complaint-wizard/Step1OffenseCategory";
import Step2IncidentFacts from "./complaint-wizard/Step2IncidentFacts";
import Step3PartiesAndEvidence from "./complaint-wizard/Step3PartiesAndEvidence";
import Step4ReviewAndSubmit from "./complaint-wizard/Step4ReviewAndSubmit";
import Step5SubmittedConfirmation, {
  AlreadySubmittedView,
} from "./complaint-wizard/Step5SubmittedConfirmation";
import SubmitConfirmDialog from "./complaint-wizard/SubmitConfirmDialog";
import { useComplaintWizard } from "./complaint-wizard/useComplaintWizard";
import { STEP_LABELS } from "./complaint-wizard/wizardHelpers";

export default function ComplaintWizardIsland() {
  const w = useComplaintWizard();

  if (w.initializing) {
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

  if (w.loadError) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-3xl rounded-3xl border border-sos/30 bg-sos-soft p-6 text-sos-text"
      >
        <h1 className="m-0 font-display text-xl font-bold">
          No pudimos iniciar el asistente de denuncia
        </h1>
        <p className="mt-2 text-sm">{w.loadError}</p>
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

  if (w.alreadySubmittedView) {
    return <AlreadySubmittedView complaint={w.alreadySubmittedView} {...w.alreadySubmittedProps} />;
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
            Paso {w.step} de {STEP_LABELS.length}
          </span>
        </div>

        <nav aria-label="Progreso del asistente" className="mt-4">
          <ol className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
            {STEP_LABELS.map((label, idx) => {
              const stepNum = idx + 1;
              const isCurrent = stepNum === w.step;
              const isDone = stepNum < w.step || w.step === 5;
              const canJump =
                w.step < 5 &&
                !w.savingDraft &&
                !w.savingProfile &&
                (stepNum === 1 ||
                  (stepNum === 2 && Boolean(w.selectedCategoryId)) ||
                  (stepNum === 3 && Boolean(w.draftComplaint)) ||
                  (stepNum === 4 && Boolean(w.draftComplaint)));

              return (
                <li key={label} className="min-w-0">
                  <button
                    type="button"
                    disabled={!canJump && !isCurrent}
                    aria-current={isCurrent ? "step" : undefined}
                    onClick={() => {
                      if (canJump && stepNum !== w.step) {
                        void w.handleStepperJump(stepNum);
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

      {w.draftWarning && (
        <div
          role="status"
          className="rounded-2xl border border-secondary/30 bg-secondary-soft px-4 py-3 text-sm text-secondary-text"
        >
          {w.draftWarning}
        </div>
      )}

      <div className="space-y-5">
        {w.stepError && (
          <div
            ref={w.stepErrorRef}
            tabIndex={-1}
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-sos/35 bg-sos-soft p-4 text-sm text-sos-text"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="m-0 font-medium leading-relaxed">{w.stepError}</p>
          </div>
        )}

        {w.stepStatusMessage && !w.stepError && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2.5 rounded-2xl border border-secondary/30 bg-secondary-soft p-4 text-sm text-secondary-text"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="m-0 font-medium leading-relaxed">{w.stepStatusMessage}</p>
          </div>
        )}

        {w.step === 1 && <Step1OffenseCategory {...w.step1Props} />}
        {w.step === 2 && <Step2IncidentFacts {...w.step2Props} />}
        {w.step === 3 && <Step3PartiesAndEvidence {...w.step3Props} />}
        {w.step === 4 && <Step4ReviewAndSubmit {...w.step4Props} />}
        {w.step === 5 && w.submittedComplaint && (
          <Step5SubmittedConfirmation submittedComplaint={w.submittedComplaint} {...w.step5Props} />
        )}
      </div>

      <SubmitConfirmDialog {...w.confirmDialogProps} />
    </div>
  );
}
