import { ArrowLeft, ArrowRight, ChevronDown, MapPin, Plus, Save, Trash2 } from "lucide-react";
import type { RefObject } from "react";
import type { OffenseCategoryRead } from "../../types";
import IncidentLocationPicker from "../IncidentLocationPicker";
import {
  type AccusedRowErrors,
  type AccusedRowState,
  MAX_PARTY_ROWS,
  type WizardFieldErrors,
  getCurrentLocalDateInputValue,
} from "./wizardHelpers";

export interface Step2IncidentFactsProps {
  stepHeadingRef: RefObject<HTMLHeadingElement | null>;
  selectedCategory: OffenseCategoryRead | null;
  incidentDateLocal: string;
  incidentAddress: string;
  latitude: number | null;
  longitude: number | null;
  mapExpanded: boolean;
  accusedRows: AccusedRowState[];
  accusedRowErrors: Record<string, AccusedRowErrors>;
  animalDescription: string;
  description: string;
  fieldErrors: WizardFieldErrors;
  savingDraft: boolean;
  incidentDateInputRef: RefObject<HTMLInputElement | null>;
  incidentAddressInputRef: RefObject<HTMLInputElement | null>;
  descriptionInputRef: RefObject<HTMLTextAreaElement | null>;
  animalDescriptionInputRef: RefObject<HTMLTextAreaElement | null>;
  setAccusedFirstNameRef: (rowId: string, el: HTMLInputElement | null) => void;
  onIncidentDateChange: (value: string) => void;
  onIncidentAddressChange: (value: string) => void;
  onToggleMapExpanded: () => void;
  onCoordinatesChange: (coords: { latitude: number | null; longitude: number | null }) => void;
  onAddAccusedRow: () => void;
  onUpdateAccusedRow: (
    rowId: string,
    field: "firstName" | "lastName" | "address",
    value: string,
  ) => void;
  onRemoveAccusedRow: (rowId: string) => void;
  onDescriptionChange: (value: string) => void;
  onAnimalDescriptionChange: (value: string) => void;
  onBack: () => void;
  onSaveDraft: () => void;
  onContinue: () => void;
}

export default function Step2IncidentFacts({
  stepHeadingRef,
  selectedCategory,
  incidentDateLocal,
  incidentAddress,
  latitude,
  longitude,
  mapExpanded,
  accusedRows,
  accusedRowErrors,
  animalDescription,
  description,
  fieldErrors,
  savingDraft,
  incidentDateInputRef,
  incidentAddressInputRef,
  descriptionInputRef,
  animalDescriptionInputRef,
  setAccusedFirstNameRef,
  onIncidentDateChange,
  onIncidentAddressChange,
  onToggleMapExpanded,
  onCoordinatesChange,
  onAddAccusedRow,
  onUpdateAccusedRow,
  onRemoveAccusedRow,
  onDescriptionChange,
  onAnimalDescriptionChange,
  onBack,
  onSaveDraft,
  onContinue,
}: Step2IncidentFactsProps) {
  return (
    <section className="rounded-3xl border border-border bg-bg-surface p-5 shadow-xs sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={stepHeadingRef}
          tabIndex={-1}
          className="m-0 font-display text-xl font-bold text-text-primary focus:outline-none sm:text-2xl"
        >
          2. Hechos, Ubicación y Denunciado(s)
        </h2>
        {selectedCategory && (
          <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
            {selectedCategory.subtype_name}
          </span>
        )}
      </div>

      <div className="mt-5 space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="wizard-incident-date" className="text-xs font-semibold text-text-primary">
                Fecha aproximada del hecho *
              </label>
              <button
                type="button"
                onClick={() => onIncidentDateChange(getCurrentLocalDateInputValue())}
                className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold text-primary underline"
              >
                Usar fecha de hoy
              </button>
            </div>
            <input
              ref={incidentDateInputRef}
              id="wizard-incident-date"
              type="date"
              max={getCurrentLocalDateInputValue()}
              value={incidentDateLocal}
              onChange={(e) => onIncidentDateChange(e.target.value)}
              aria-invalid={fieldErrors.incidentDateLocal ? "true" : "false"}
              aria-describedby={
                fieldErrors.incidentDateLocal ? "wizard-incident-date-error" : undefined
              }
              className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary sm:text-sm"
            />
            {fieldErrors.incidentDateLocal && (
              <p
                id="wizard-incident-date-error"
                className="mt-1 mb-0 text-xs font-medium text-sos-text"
              >
                {fieldErrors.incidentDateLocal}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="wizard-incident-address"
              className="mb-1.5 block text-xs font-semibold text-text-primary"
            >
              Dirección o referencia exacta del hecho *
            </label>
            <input
              ref={incidentAddressInputRef}
              id="wizard-incident-address"
              type="text"
              maxLength={255}
              enterKeyHint="next"
              value={incidentAddress}
              onChange={(e) => onIncidentAddressChange(e.target.value)}
              placeholder="Ej. Calle Loa N.º 420, frente al mercado"
              aria-invalid={fieldErrors.incidentAddress ? "true" : "false"}
              aria-describedby={
                fieldErrors.incidentAddress ? "wizard-incident-address-error" : undefined
              }
              className="min-h-[48px] w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
            />
            {fieldErrors.incidentAddress && (
              <p
                id="wizard-incident-address-error"
                className="mt-1 mb-0 text-xs font-medium text-sos-text"
              >
                {fieldErrors.incidentAddress}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin aria-hidden="true" className="h-4 w-4 text-primary" />
              <div>
                <p className="m-0 text-xs font-semibold text-text-primary">
                  Ubicación GPS en mapa (Opcional)
                </p>
                <p className="tabular-nums m-0 text-[11px] text-text-secondary">
                  {latitude !== null && longitude !== null
                    ? `Pin fijado: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
                    : "Ayuda a localizar el punto exacto en Sucre si la dirección no es precisa."}
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-expanded={mapExpanded}
              onClick={onToggleMapExpanded}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-bg-surface px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft"
            >
              <span>{mapExpanded ? "Ocultar mapa" : "Abrir mapa GPS"}</span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 transition-transform ${mapExpanded ? "rotate-180" : ""}`}
              />
            </button>
          </div>

          {mapExpanded && (
            <div className="mt-3">
              <IncidentLocationPicker
                latitude={latitude}
                longitude={longitude}
                onChange={onCoordinatesChange}
              />
            </div>
          )}
        </div>

        <fieldset className="rounded-2xl border border-border bg-bg-canvas p-4 sm:p-5">
          <legend className="px-1 font-display text-sm font-bold text-text-primary">
            Denunciado(s) (Opcional)
          </legend>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="m-0 text-xs leading-relaxed text-text-secondary">
              Agrega los datos de uno o varios presuntos autores. Si desconoces su identidad, deja los campos vacíos y se registrará como{" "}
              <strong>“Autor o autores”</strong>.
            </p>
            <button
              type="button"
              disabled={accusedRows.length >= MAX_PARTY_ROWS}
              onClick={onAddAccusedRow}
              className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              <span>Agregar denunciado</span>
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {accusedRows.map((row, idx) => {
              const rowErr = accusedRowErrors[row.id];
              const firstId = `accused-first-${row.id}`;
              const lastId = `accused-last-${row.id}`;
              const addrId = `accused-addr-${row.id}`;
              return (
                <div
                  key={row.id}
                  className="rounded-2xl border border-border bg-bg-surface p-3.5 shadow-2xs"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="tabular-nums text-xs font-bold text-text-secondary">
                      Denunciado #{idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Quitar denunciado ${idx + 1}`}
                      onClick={() => onRemoveAccusedRow(row.id)}
                      className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-border bg-bg-canvas px-2.5 py-1 text-[11px] font-semibold text-text-secondary hover:border-sos/40 hover:bg-sos-soft hover:text-sos-text"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{accusedRows.length > 1 ? "Quitar" : "Limpiar"}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor={firstId}
                        className="mb-1 block text-xs font-semibold text-text-primary"
                      >
                        Nombre(s)
                      </label>
                      <input
                        ref={(el) => {
                          setAccusedFirstNameRef(row.id, el);
                        }}
                        id={firstId}
                        type="text"
                        maxLength={100}
                        value={row.firstName}
                        onChange={(e) => onUpdateAccusedRow(row.id, "firstName", e.target.value)}
                        placeholder="Ej. Juan Carlos o descripción"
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
                        id={lastId}
                        type="text"
                        maxLength={100}
                        value={row.lastName}
                        onChange={(e) => onUpdateAccusedRow(row.id, "lastName", e.target.value)}
                        placeholder="Opcional"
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

                    <div>
                      <label
                        htmlFor={addrId}
                        className="mb-1 block text-xs font-semibold text-text-primary"
                      >
                        Domicilio
                      </label>
                      <input
                        id={addrId}
                        type="text"
                        maxLength={255}
                        value={row.address}
                        onChange={(e) => onUpdateAccusedRow(row.id, "address", e.target.value)}
                        placeholder="Opcional (para notificación)"
                        aria-invalid={rowErr?.address ? "true" : "false"}
                        aria-describedby={rowErr?.address ? `${addrId}-error` : undefined}
                        className="min-h-[44px] w-full rounded-xl border border-border bg-bg-surface px-3 py-2 text-base text-text-primary placeholder:text-text-muted sm:text-sm"
                      />
                      {rowErr?.address && (
                        <p
                          id={`${addrId}-error`}
                          className="mt-1 mb-0 text-xs font-medium text-sos-text"
                        >
                          {rowErr.address}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="wizard-description"
              className="text-xs font-semibold text-text-primary"
            >
              Relato de los hechos *
            </label>
            <span className="tabular-nums text-[11px] text-text-secondary">
              {description.trim().length}/5000
            </span>
          </div>
          <textarea
            ref={descriptionInputRef}
            id="wizard-description"
            rows={4}
            maxLength={5000}
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder="Describe qué ocurrió, cuántos animales están afectados, situación actual de riesgo y cualquier detalle verificable."
            aria-invalid={fieldErrors.description ? "true" : "false"}
            aria-describedby={
              fieldErrors.description ? "wizard-description-error" : undefined
            }
            className="w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base leading-relaxed text-text-primary placeholder:text-text-muted sm:text-sm"
          />
          {fieldErrors.description && (
            <p
              id="wizard-description-error"
              className="mt-1 mb-0 text-xs font-medium text-sos-text"
            >
              {fieldErrors.description}
            </p>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="wizard-animal-description"
              className="text-xs font-semibold text-text-primary"
            >
              Descripción del animal o animales afectados *
            </label>
            <span className="tabular-nums text-[11px] text-text-secondary">
              {animalDescription.trim().length}/1000
            </span>
          </div>
          <textarea
            ref={animalDescriptionInputRef}
            id="wizard-animal-description"
            rows={3}
            maxLength={1000}
            required
            value={animalDescription}
            onChange={(event) => onAnimalDescriptionChange(event.target.value)}
            placeholder="Ej. Perro mestizo mediano color café, con collar rojo y herida visible en la pata derecha (mín. 15 caracteres)..."
            aria-invalid={fieldErrors.animalDescription ? "true" : "false"}
            aria-describedby={
              fieldErrors.animalDescription ? "wizard-animal-description-error" : undefined
            }
            className="w-full rounded-xl border border-border bg-bg-surface px-3.5 py-2.5 text-base leading-relaxed text-text-primary placeholder:text-text-muted sm:text-sm"
          />
          {fieldErrors.animalDescription && (
            <p
              id="wizard-animal-description-error"
              className="mt-1 mb-0 text-xs font-medium text-sos-text"
            >
              {fieldErrors.animalDescription}
            </p>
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
            onClick={onSaveDraft}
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
          <span>Continuar a Pruebas</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
