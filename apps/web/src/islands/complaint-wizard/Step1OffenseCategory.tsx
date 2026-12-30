import { ArrowRight, Check, ChevronDown, Info, Scale } from "lucide-react";
import type { RefObject } from "react";
import type { OffenseSheet } from "../../data/offenseSheets";
import { OFFENSE_MAIN_TYPE_META } from "../../services/complaintLabels";
import type { OffenseCategoryRead, OffenseMainType } from "../../types";

export interface Step1OffenseCategoryProps {
  stepHeadingRef: RefObject<HTMLHeadingElement | null>;
  selectedMainType: OffenseMainType | null;
  selectedCategoryId: number | null;
  filteredCategories: OffenseCategoryRead[];
  selectedCategory: OffenseCategoryRead | null;
  selectedSheet: OffenseSheet | null;
  onSelectMainType: (typeKey: OffenseMainType) => void;
  onSelectCategoryId: (categoryId: number) => void;
  onContinue: () => void;
}

export default function Step1OffenseCategory({
  stepHeadingRef,
  selectedMainType,
  selectedCategoryId,
  filteredCategories,
  selectedCategory,
  selectedSheet,
  onSelectMainType,
  onSelectCategoryId,
  onContinue,
}: Step1OffenseCategoryProps) {
  return (
    <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={stepHeadingRef}
          tabIndex={-1}
          className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
        >
          1. Tipifica el caso y su sustento legal
        </h2>
        <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
          Código Penal · Ley N.º 700
        </span>
      </div>

      <details className="mt-3 rounded-2xl border border-border bg-bg-canvas px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-text-primary">
          <span className="inline-flex items-center gap-2">
            <Info aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>¿Cómo funciona este asistente ciudadano?</span>
          </span>
          <ChevronDown aria-hidden="true" className="h-4 w-4 text-text-secondary" />
        </summary>
        <p className="mt-2.5 mb-0 text-xs leading-relaxed text-text-secondary">
          Generarás un <strong>Documento de Denuncia</strong> en PDF con base legal automática, testigos opcionales y un{" "}
          <strong>Anexo Fotográfico</strong> opcional (hasta 3 fotos) listo para presentar ante{" "}
          <strong>Fiscalía</strong> o <strong>FELCDA</strong>.
        </p>
      </details>

      <fieldset className="mt-6 border-0 p-0">
        <legend className="text-sm font-semibold text-text-primary">
          Paso A: Selecciona el tipo principal de hecho
        </legend>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(["MALTRATO", "BIOCIDIO"] as const).map((typeKey) => {
            const meta = OFFENSE_MAIN_TYPE_META[typeKey];
            const selected = selectedMainType === typeKey;
            return (
              <button
                key={typeKey}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectMainType(typeKey)}
                className={[
                  "flex min-h-[104px] cursor-pointer flex-col justify-between rounded-2xl border-2 p-4 text-left transition-all",
                  selected
                    ? typeKey === "BIOCIDIO"
                      ? "border-sos bg-sos-soft/70 shadow-xs"
                      : "border-primary bg-primary-soft/70 shadow-xs"
                    : "border-border bg-bg-canvas hover:border-primary/40 hover:bg-bg-surface",
                ].join(" ")}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-display text-base font-bold text-text-primary">
                    {meta.label}
                  </span>
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                  >
                    {typeKey === "BIOCIDIO" ? "Art. 350 ter" : "Art. 350 bis"}
                  </span>
                </div>
                <p className="mt-2 mb-0 text-xs leading-relaxed text-text-secondary">
                  {meta.summary}
                </p>
              </button>
            );
          })}
        </div>
      </fieldset>

      {selectedMainType && (
        <fieldset className="mt-6 border-0 p-0">
          <legend className="text-sm font-semibold text-text-primary">
            Paso B: Elige la modalidad específica ({filteredCategories.length} opciones)
          </legend>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredCategories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectCategoryId(cat.id)}
                  className={[
                    "flex min-h-[54px] cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors sm:text-sm",
                    active
                      ? "border-primary bg-primary text-white shadow-xs"
                      : "border-border bg-bg-surface text-text-primary hover:bg-primary-soft/60",
                  ].join(" ")}
                >
                  <span className="leading-snug">{cat.subtype_name}</span>
                  {active && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <div
        aria-live="polite"
        className="mt-6 rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5"
      >
        {selectedCategory && selectedSheet ? (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Scale
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 ${
                    selectedSheet.mainType === "BIOCIDIO" ? "text-sos" : "text-primary"
                  }`}
                />
                <h3 className="m-0 font-display text-base font-bold text-text-primary">
                  {selectedSheet.title}
                </h3>
              </div>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  OFFENSE_MAIN_TYPE_META[selectedSheet.mainType].badgeClass
                }`}
              >
                {selectedSheet.mainType === "BIOCIDIO" ? "Ficha de Biocidio" : "Ficha de Maltrato"}
              </span>
            </div>

            <p className="m-0 text-xs leading-relaxed text-text-primary sm:text-[13px]">
              {selectedSheet.definition}
            </p>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div
                className={`rounded-2xl border p-3.5 ${
                  selectedSheet.mainType === "BIOCIDIO"
                    ? "border-sos/20 bg-sos-soft/45"
                    : "border-primary/20 bg-primary-soft/50"
                }`}
              >
                <h4
                  className={`m-0 font-display text-xs font-bold uppercase tracking-wide ${
                    selectedSheet.mainType === "BIOCIDIO" ? "text-sos-text" : "text-primary"
                  }`}
                >
                  ¿Cómo podría constituir un delito?
                </h4>
                <p className="mt-1.5 mb-0 text-xs leading-relaxed text-text-primary">
                  {selectedSheet.crimeAnalysis}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-bg-surface p-3.5">
                <h4 className="m-0 font-display text-xs font-bold uppercase tracking-wide text-text-secondary">
                  Ejemplo hipotético
                </h4>
                <p className="mt-1.5 mb-0 text-xs leading-relaxed text-text-secondary">
                  {selectedSheet.hypotheticalExample}
                </p>
              </div>
            </div>
          </div>
        ) : selectedMainType ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-primary">
              <Scale aria-hidden="true" className="h-4 w-4 shrink-0" />
              <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                {OFFENSE_MAIN_TYPE_META[selectedMainType].label} ·{" "}
                <span className="font-semibold text-primary">
                  {OFFENSE_MAIN_TYPE_META[selectedMainType].article}
                </span>
              </h3>
            </div>
            <p className="m-0 text-xs leading-relaxed text-text-secondary">
              Elige una modalidad del Paso B para ver su ficha completa: definición, cuándo
              podría constituir delito y un ejemplo hipotético.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-primary">
              <Scale aria-hidden="true" className="h-4 w-4 shrink-0" />
              <h3 className="m-0 font-display text-sm font-bold text-text-primary">
                Ficha de Maltrato o Biocidio
              </h3>
            </div>
            <p className="m-0 text-xs leading-relaxed text-text-secondary">
              Selecciona el tipo principal en el Paso A y luego la modalidad específica en el
              Paso B para consultar su descripción, encuadre penal y ejemplo hipotético.
            </p>
          </div>
        )}
      </div>

      <div className="mt-7 flex flex-wrap justify-end gap-3 border-t border-border pt-5">
        <button
          type="button"
          onClick={onContinue}
          className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover sm:w-auto"
        >
          <span>Continuar a Hechos</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
