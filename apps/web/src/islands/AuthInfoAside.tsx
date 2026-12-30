import { Scale, ShieldCheck } from "lucide-react";

export default function AuthInfoAside() {
  return (
    <aside className="min-w-0 space-y-4 lg:col-span-5">
      <div className="rounded-3xl border border-border bg-primary-soft p-6">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-bg-surface text-primary shadow-xs">
          <Scale aria-hidden="true" className="h-5 w-5" />
        </div>
        <h2 className="mt-4 font-display text-lg font-semibold text-text-primary">
          Denuncia ciudadana con respaldo jurídico
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          En pocos pasos podrás tipificar hechos de maltrato animal (Art. 350 bis) o biocidio
          (Art. 350 ter), adjuntar pruebas y generar tu <strong>Documento de Denuncia</strong> en
          PDF para Fiscalía o FELCDA.
        </p>
      </div>

      <div className="rounded-3xl border border-border bg-bg-surface p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary-soft text-secondary-text">
            <ShieldCheck aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <h2 className="m-0 font-display text-base font-semibold text-text-primary">
              ¿Necesitas atención veterinaria inmediata?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              No necesitas iniciar sesión para consultar Zoonosis y clínicas veterinarias cercanas en Sucre.
            </p>
            <a
              href="/centros-de-atencion"
              className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-border bg-bg-canvas px-3.5 py-2 text-xs font-semibold text-text-primary no-underline transition-colors hover:bg-primary-soft hover:text-primary"
            >
              Explorar mapa veterinario
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
