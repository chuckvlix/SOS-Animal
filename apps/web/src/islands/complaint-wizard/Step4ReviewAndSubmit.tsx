import { ArrowLeft, Save, ShieldAlert } from "lucide-react";
import type { RefObject, SyntheticEvent } from "react";
import { CI_EXTENSIONS, TARGET_AUTHORITY_META } from "../../services/complaintLabels";
import type {
  CiExtension,
  ComplaintPreviewResponse,
  ComplaintRead,
  TargetAuthority,
} from "../../types";
import ComplaintPreviewFrame from "./ComplaintPreviewFrame";
import type { WizardFieldErrors } from "./wizardHelpers";

export interface Step4ReviewAndSubmitProps {
  stepHeadingRef: RefObject<HTMLHeadingElement | null>;
  isStep4Ready: boolean;
  firstNames: string;
  lastNames: string;
  ciNumberOnly: string;
  ciExtension: CiExtension;
  domicileAddress: string;
  targetAuthority: TargetAuthority | null;
  fieldErrors: WizardFieldErrors;
  savingProfile: boolean;
  loadingPreview: boolean;
  submittingFinal: boolean;
  previewData: ComplaintPreviewResponse | null;
  draftComplaint: ComplaintRead | null;
  evidencesCount: number;
  firstNamesInputRef: RefObject<HTMLInputElement | null>;
  lastNamesInputRef: RefObject<HTMLInputElement | null>;
  ciInputRef: RefObject<HTMLInputElement | null>;
  domicileInputRef: RefObject<HTMLInputElement | null>;
  authorityFieldsetRef: RefObject<HTMLFieldSetElement | null>;
  onFirstNamesChange: (value: string) => void;
  onLastNamesChange: (value: string) => void;
  onCiNumberOnlyChange: (value: string) => void;
  onCiExtensionChange: (value: CiExtension) => void;
  onDomicileAddressChange: (value: string) => void;
  onSelectAuthority: (authority: TargetAuthority) => void;
  onRefreshProfileAndPreview: (event?: SyntheticEvent<HTMLFormElement>) => void;
  onRetryPreview: (complaintId: string) => void;
  onBack: () => void;
  onRequestSubmitDialog: () => void;
}

export default function Step4ReviewAndSubmit({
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
  evidencesCount,
  firstNamesInputRef,
  lastNamesInputRef,
  ciInputRef,
  domicileInputRef,
  authorityFieldsetRef,
  onFirstNamesChange,
  onLastNamesChange,
  onCiNumberOnlyChange,
  onCiExtensionChange,
  onDomicileAddressChange,
  onSelectAuthority,
  onRefreshProfileAndPreview,
  onRetryPreview,
  onBack,
  onRequestSubmitDialog,
}: Step4ReviewAndSubmitProps) {
  return (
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

      <form onSubmit={onRefreshProfileAndPreview} className="mt-5 space-y-5">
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
                onChange={(e) => onFirstNamesChange(e.target.value)}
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
                onChange={(e) => onLastNamesChange(e.target.value)}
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
                  onChange={(e) => onCiNumberOnlyChange(e.target.value)}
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
                  onChange={(e) => onCiExtensionChange(e.target.value as CiExtension)}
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
                onChange={(e) => onDomicileAddressChange(e.target.value)}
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
                    onChange={() => onSelectAuthority(authKey)}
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
            {evidencesCount} fotografía(s) en Anexo Fotográfico
          </span>
        </div>

        <ComplaintPreviewFrame
          previewData={previewData}
          loadingPreview={loadingPreview}
          iframeTitle="Vista previa oficial del Documento de Denuncia"
          loadingMessage="Generando vista previa del Documento de Denuncia..."
          loadingMinHeightClassName="min-h-[340px]"
          iframeHeightClassName="h-[460px] sm:h-[540px]"
          fallbackMinHeightClassName="min-h-[220px]"
          fallbackMessage="Actualiza tus datos para renderizar el Documento de Denuncia."
          retryLabel="Cargar vista previa"
          onRetry={draftComplaint ? () => onRetryPreview(draftComplaint.id) : undefined}
        />
      </div>

      <div className="mt-7 flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-bg-canvas"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>Volver a Pruebas</span>
        </button>

        <button
          type="button"
          disabled={savingProfile || submittingFinal}
          onClick={onRequestSubmitDialog}
          className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-sos px-6 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60"
        >
          <ShieldAlert aria-hidden="true" className="h-4 w-4" />
          <span>Emitir Documento de Denuncia (PDF)</span>
        </button>
      </div>
    </section>
  );
}
