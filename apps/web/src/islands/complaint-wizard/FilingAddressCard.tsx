import { Building2, Clock, ExternalLink, MapPin, Phone } from "lucide-react";
import { getFilingAuthorityCenter } from "../../data/centers";
import type { TargetAuthority } from "../../types";

interface FilingAddressCardProps {
  authority: TargetAuthority | null;
}

export default function FilingAddressCard({ authority }: FilingAddressCardProps) {
  const center = authority ? getFilingAuthorityCenter(authority) : null;

  if (!center) {
    return (
      <div className="mt-6 rounded-2xl border border-primary/20 bg-primary-soft/45 p-5">
        <h3 className="m-0 font-display text-sm font-bold text-text-primary">
          ¿Dónde presentar este Documento de Denuncia de manera presencial?
        </h3>
        <p className="mt-2 mb-0 text-xs leading-relaxed text-text-secondary">
          Imprime el documento completo, fírmalo junto con una fotocopia de tu Cédula de Identidad y preséntalo ante{" "}
          <strong>Fiscalía Departamental de Chuquisaca</strong> o <strong>FELCDA (Policía Boliviana)</strong>.
        </p>
      </div>
    );
  }

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${center.latitude},${center.longitude}`,
  )}`;

  return (
    <div className="mt-6 rounded-2xl border border-primary/25 bg-primary-soft/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
            <Building2 aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-primary">
              Presentación presencial · Instancia elegida
            </p>
            <h3 className="mt-0.5 mb-0 font-display text-base font-bold text-text-primary">
              {center.name}
            </h3>
          </div>
        </div>
        <span className="rounded-full border border-primary/20 bg-bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-primary">
          {center.categoryLabel}
        </span>
      </div>

      <dl className="m-0 mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        <div className="flex items-start gap-2">
          <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <dt className="font-semibold text-text-secondary">Dirección exacta</dt>
            <dd className="m-0 mt-0.5 font-medium text-text-primary">
              {center.address}
              {center.reference ? ` (${center.reference})` : ""}
            </dd>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <dt className="font-semibold text-text-secondary">Horario de atención</dt>
            <dd className="m-0 mt-0.5 font-medium text-text-primary">{center.openingHours}</dd>
          </div>
        </div>

        {center.phones.length > 0 && (
          <div className="flex items-start gap-2">
            <Phone aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div>
              <dt className="font-semibold text-text-secondary">Teléfonos de contacto</dt>
              <dd className="tabular-nums m-0 mt-0.5 font-medium text-text-primary">
                {center.phones.join(" · ")}
              </dd>
            </div>
          </div>
        )}
      </dl>

      <ol className="mt-4 mb-0 list-decimal space-y-1 border-t border-primary/15 pt-3 pl-4 text-xs leading-relaxed text-text-secondary">
        <li>Imprime o descarga el Documento de Denuncia completo (incluye el Anexo Fotográfico al final).</li>
        <li>Fírmalo al pie y adjunta fotocopia de tu Cédula de Identidad.</li>
        <li>
          Preséntalo en <strong>{center.name}</strong> ({center.address}). SOS Animal no realiza seguimiento procesal posterior dentro de la plataforma.
        </li>
      </ol>

      <div className="mt-4 flex flex-wrap gap-2.5">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-primary/30 bg-bg-surface px-3.5 py-2 text-xs font-semibold text-primary no-underline hover:bg-primary-soft"
        >
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Abrir ubicación en Google Maps</span>
        </a>
        <a
          href="/centros-de-atencion"
          className="inline-flex min-h-[40px] items-center rounded-xl border border-border bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary no-underline hover:bg-bg-canvas"
        >
          Ver mapa y centros en Sucre
        </a>
      </div>
    </div>
  );
}
