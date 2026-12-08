import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  MapPin,
  Phone,
} from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import {
  ATTENTION_CENTERS,
  SUCRE_DEFAULT_COORDINATES,
} from "../data/centers";
import type { AttentionCenterItem } from "../types/centers";

// Custom Leaflet Icons to prevent broken standard asset images
function createCustomPin(
  color: string,
  symbolType: "vet" | "institution" | "selected",
): L.DivIcon {
  const isSelected = symbolType === "selected";
  const size = isSelected ? 42 : 34;
  const height = isSelected ? 50 : 42;

  let innerSvg = "";
  if (symbolType === "institution") {
    // Shield icon for legal/police
    innerSvg = `<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="#FFFFFF"/>`;
  } else if (symbolType === "selected") {
    // Star/pulse icon
    innerSvg = `<circle cx="12" cy="12" r="5" fill="#FFFFFF"/>`;
  } else {
    // Cross/vet icon
    innerSvg = `<path d="M12 7v10M7 12h10" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>`;
  }

  return L.divIcon({
    className: "sos-center-pin",
    iconSize: [size, height],
    iconAnchor: [size / 2, height],
    popupAnchor: [0, -height + 6],
    html: `
      <div style="position:relative; width:${size}px; height:${height}px; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.3));">
        <svg width="${size}" height="${height}" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M16 2C8.82 2 3 7.82 3 15c0 9.6 13 23 13 23s13-13.4 13-23c0-7.18-5.82-13-13-13Z" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>
        </svg>
        <div style="position:absolute; top:${isSelected ? 9 : 7}px; left:${isSelected ? 11 : 7}px; width:18px; height:18px; display:flex; align-items:center; justify-content:center;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            ${innerSvg}
          </svg>
        </div>
      </div>
    `,
  });
}

const vetPinIcon = createCustomPin("#0D9488", "vet"); // Teal
const institutionPinIcon = createCustomPin("#E11D48", "institution"); // Rose/Red
const selectedPinIcon = createCustomPin("#5B21B6", "selected"); // Violet

// Controller to fly the map and open its marker popup when a center is selected
interface MapControllerProps {
  selectedCenter: AttentionCenterItem | null;
  flyTrigger: number;
  markerRefs: RefObject<Record<string, L.Marker | null>>;
}

function MapController({
  selectedCenter,
  flyTrigger,
  markerRefs,
}: MapControllerProps) {
  const map = useMap();

  useEffect(() => {
    if (!selectedCenter) return;

    const target = L.latLng(selectedCenter.latitude, selectedCenter.longitude);
    const marker = markerRefs.current[selectedCenter.id];
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (map.getZoom() === 16 && map.getCenter().distanceTo(target) < 10) {
      if (marker && !marker.isPopupOpen()) {
        marker.openPopup();
      }
      return;
    }

    const handleMoveEnd = () => {
      if (marker && !marker.isPopupOpen()) {
        marker.openPopup();
      }
    };

    map.once("moveend", handleMoveEnd);
    map.flyTo(
      target,
      16,
      prefersReducedMotion ? { animate: false } : { duration: 0.8 },
    );

    return () => {
      map.off("moveend", handleMoveEnd);
    };
  }, [selectedCenter, flyTrigger, map, markerRefs]);

  return null;
}

function MapResizeController() {
  const map = useMap();

  useEffect(() => {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    });

    observer.observe(map.getContainer());

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map]);

  return null;
}

export default function CentersMapIsland() {
  const [selectedCenterId, setSelectedCenterId] = useState<string | null>(null);
  const [flyTrigger, setFlyTrigger] = useState<number>(0);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const markerRefs = useRef<Record<string, L.Marker | null>>({});

  const getScrollBehavior = (): ScrollBehavior =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";

  const scrollToCard = (centerId: string) => {
    const el = cardRefs.current[centerId];
    if (el) {
      el.scrollIntoView({ behavior: getScrollBehavior(), block: "center" });
    }
  };

  const scrollToMapOnMobile = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    mapSectionRef.current?.scrollIntoView({
      behavior: getScrollBehavior(),
      block: "start",
    });
  };

  const veterinaryCenters = useMemo(
    () =>
      ATTENTION_CENTERS.filter(
        (c) => c.section === "CEMZOO_Y_VETERINARIAS",
      ),
    [],
  );

  const institutionCenters = useMemo(
    () =>
      ATTENTION_CENTERS.filter(
        (c) => c.section === "INSTITUCIONES_DENUNCIA",
      ),
    [],
  );

  const selectedCenter = useMemo(
    () =>
      ATTENTION_CENTERS.find((c) => c.id === selectedCenterId) ?? null,
    [selectedCenterId],
  );

  const handleSelectCenter = (
    center: AttentionCenterItem,
    options?: { scrollToCard?: boolean; scrollToMap?: boolean },
  ) => {
    setSelectedCenterId(center.id);
    setFlyTrigger((prev) => prev + 1);

    if (options?.scrollToCard) {
      scrollToCard(center.id);
    } else if (options?.scrollToMap) {
      scrollToMapOnMobile();
    }
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Left Column: Cards List */}
      <div className="min-w-0 space-y-10 lg:col-span-7 xl:col-span-7">
        {/* CEMZOO Y CENTROS DE ATENCIÓN VETERINARIA */}
        {veterinaryCenters.length > 0 && (
          <section
            aria-labelledby="heading-veterinarias"
            className="space-y-5"
          >
            <div className="border-b border-teal-100 pb-3">
              <h2
                id="heading-veterinarias"
                className="mt-0 text-xl font-extrabold text-slate-900 sm:text-2xl"
              >
                CEMZOO y Centros de Atención Veterinaria
              </h2>
            </div>

            <div className="space-y-6">
              {veterinaryCenters.map((center) => (
                <CenterCard
                  key={center.id}
                  center={center}
                  isSelected={selectedCenterId === center.id}
                  onSelect={() => handleSelectCenter(center)}
                  onViewOnMap={() =>
                    handleSelectCenter(center, { scrollToMap: true })
                  }
                  refCallback={(el) => {
                    cardRefs.current[center.id] = el;
                  }}
                />
              ))}
            </div>
          </section>
        )}

        {/* INSTITUCIONES EN LAS QUE PUEDES DENUNCIAR */}
        {institutionCenters.length > 0 && (
          <section
            aria-labelledby="heading-instituciones"
            className="space-y-5"
          >
            <div className="border-b border-rose-100 pb-3">
              <h2
                id="heading-instituciones"
                className="mt-0 text-xl font-extrabold text-slate-900 sm:text-2xl"
              >
                Centros en los que puedes Denunciar
              </h2>
            </div>

            <div className="space-y-6">
              {institutionCenters.map((center) => (
                <CenterCard
                  key={center.id}
                  center={center}
                  isSelected={selectedCenterId === center.id}
                  onSelect={() => handleSelectCenter(center)}
                  onViewOnMap={() =>
                    handleSelectCenter(center, { scrollToMap: true })
                  }
                  refCallback={(el) => {
                    cardRefs.current[center.id] = el;
                  }}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Right Column: Interactive Map */}
      <div
        ref={mapSectionRef}
        id="centers-map-panel"
        className="min-w-0 scroll-mt-20 lg:col-span-5 xl:col-span-5"
      >
        <div className="sticky top-24 space-y-3">
          <div className="flex items-center justify-between gap-2 px-1 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              Mapa georreferenciado de Sucre
            </span>
            {selectedCenter && (
              <button
                type="button"
                onClick={() => scrollToCard(selectedCenter.id)}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-primary/30 bg-primary-soft px-3 py-1 text-xs font-semibold text-primary transition hover:bg-primary hover:text-white lg:hidden"
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Volver a la ficha</span>
              </button>
            )}
            <span
              className={`text-[11px] text-slate-400 ${
                selectedCenter ? "hidden lg:inline" : ""
              }`}
            >
              {ATTENTION_CENTERS.length} centros mostrados
            </span>
          </div>

          <div className="h-[380px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm lg:h-[calc(100vh-10rem)]">
            <MapContainer
              center={SUCRE_DEFAULT_COORDINATES}
              zoom={14}
              scrollWheelZoom={true}
              className="h-full w-full"
            >
              <MapResizeController />
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              <MapController
                selectedCenter={selectedCenter}
                flyTrigger={flyTrigger}
                markerRefs={markerRefs}
              />

              {/* Center Pins */}
              {ATTENTION_CENTERS.map((center) => {
                  const isSelected = selectedCenterId === center.id;
                  let icon =
                    center.section === "INSTITUCIONES_DENUNCIA"
                      ? institutionPinIcon
                      : vetPinIcon;
                  if (isSelected) {
                    icon = selectedPinIcon;
                  }

                  return (
                    <Marker
                      key={center.id}
                      ref={(marker) => {
                        markerRefs.current[center.id] = marker;
                      }}
                      position={[center.latitude, center.longitude]}
                      icon={icon}
                      eventHandlers={{
                        click: () =>
                          handleSelectCenter(center, {
                            scrollToCard: window.matchMedia("(min-width: 1024px)")
                              .matches,
                          }),
                      }}
                    >
                      <Popup>
                        <div className="max-w-[220px] space-y-1.5 p-1 text-xs">
                          <img
                            src={center.photoUrl}
                            alt={center.photoAlt}
                            className="h-20 w-full rounded object-cover"
                            loading="lazy"
                          />
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {center.badge}
                          </span>
                          <strong className="block font-bold text-slate-900 leading-snug">
                            {center.name}
                          </strong>
                          <p className="text-[11px] text-slate-600 line-clamp-2">
                            {center.address}
                          </p>
                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleSelectCenter(center, { scrollToCard: true })
                              }
                              className="cursor-pointer text-[11px] font-bold text-primary underline"
                            >
                              Ver detalles
                            </button>
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${center.latitude},${center.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-800 hover:bg-slate-200"
                            >
                              Ruta <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  );
                })}
              </MapContainer>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600 border border-slate-200/60">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
                CEMZOO / Clínicas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                Fiscalía / FELCDA
              </span>
            </div>
          </div>
        </div>
      </div>
  );
}

interface CenterCardProps {
  center: AttentionCenterItem;
  isSelected: boolean;
  onSelect: () => void;
  onViewOnMap: () => void;
  refCallback: (el: HTMLElement | null) => void;
}

function CenterCard({
  center,
  isSelected,
  onSelect,
  onViewOnMap,
  refCallback,
}: CenterCardProps) {
  const isInstitution = center.section === "INSTITUCIONES_DENUNCIA";
  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${center.latitude},${center.longitude}`;

  return (
    <article
      ref={refCallback}
      onClick={onSelect}
      className={`group relative min-w-0 scroll-mt-20 overflow-hidden rounded-2xl border transition-all duration-200 lg:scroll-mt-24 ${
        isSelected
          ? "border-primary bg-white shadow-md ring-2 ring-primary/20"
          : "border-slate-200 bg-white shadow-sm hover:border-slate-300 hover:shadow-md"
      }`}
    >
      <div className="flex min-w-0 flex-col">
        {/* Card Image */}
        <div className="relative h-64 w-full min-w-0 overflow-hidden bg-slate-100 sm:h-72">
          <img
            src={center.photoUrl}
            alt={center.photoAlt}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />

          {/* Badge over image */}
          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            <span
              className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white shadow-sm ${
                isInstitution ? "bg-rose-600" : "bg-teal-700"
              }`}
            >
              {center.categoryLabel}
            </span>

            {center.is24Hours && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-extrabold text-white shadow-sm">
                <Clock className="h-3 w-3" />
                24H
              </span>
            )}
          </div>
        </div>

        {/* Card Content */}
        <div className="flex min-w-0 flex-1 flex-col justify-between p-5 sm:p-6">
          <div className="space-y-3">
            {/* Name */}
            <h3 className="min-w-0 text-lg font-black text-slate-900 leading-snug sm:text-xl">
              {center.name}
            </h3>

            {center.specialNote && (
              <p className="text-sm leading-relaxed text-slate-600">
                {center.specialNote}
              </p>
            )}

            {/* Address */}
            <div className="space-y-1 text-xs text-slate-600">
              <p className="flex items-start gap-1.5">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>
                  <strong>Dirección:</strong> {center.address}
                </span>
              </p>
              {center.reference && (
                <p className="ml-5 text-[11px] text-slate-500">
                  <em>Ref: {center.reference}</em>
                </p>
              )}
            </div>

            {/* Hours */}
            <p className="flex items-start gap-1.5 text-xs text-slate-600">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>
                <strong>Horario:</strong> {center.openingHours}
              </span>
            </p>

            {/* Telephones */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                <Phone className="h-3.5 w-3.5 text-primary" />
                Teléfonos:
              </span>
              {center.phones.map((phone) => (
                <a
                  key={phone}
                  href={`tel:${phone.replace(/[^0-9]/g, "")}`}
                  onClick={(e) => e.stopPropagation()}
                  className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-primary transition hover:bg-primary hover:text-white"
                >
                  {phone}
                </a>
              ))}
              {center.email && (
                <span className="min-w-0 truncate text-[11px] text-slate-500">
                  ({center.email})
                </span>
              )}
            </div>

            {/* Services List */}
            <details
              name={`center-details-${center.id}`}
              className="group/details rounded-xl border border-slate-200/80 bg-slate-50/70"
            >
              <summary
                onClick={(e) => e.stopPropagation()}
                className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-700 [&::-webkit-details-marker]:hidden"
              >
                <span>
                  {isInstitution ? "Competencias y recepción" : "Servicios disponibles"}
                </span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 group-open/details:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <ul className="space-y-1.5 border-t border-slate-200/70 px-3.5 py-3 text-xs text-slate-700">
                {center.services.map((service, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <CheckCircle2
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isInstitution ? "text-rose-600" : "text-teal-600"
                      }`}
                    />
                    <span className="leading-tight">{service}</span>
                  </li>
                ))}
              </ul>
            </details>

            {/* Action Guide for Institutions */}
            {center.actionGuide && (
              <details
                name={`center-details-${center.id}`}
                className="group/details rounded-xl border border-amber-200 bg-amber-50/80"
              >
                <summary
                  onClick={(e) => e.stopPropagation()}
                  className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-amber-900 [&::-webkit-details-marker]:hidden"
                >
                  <span>¿Cómo presentar tu denuncia aquí?</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-amber-700 transition-transform duration-200 group-open/details:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="border-t border-amber-200/70 px-3.5 py-3 text-xs leading-relaxed text-amber-950">
                  {center.actionGuide}
                </p>
              </details>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onViewOnMap();
              }}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <MapPin className="h-3.5 w-3.5 text-primary" />
              <span className="lg:hidden">Ver en el mapa</span>
              <span className="hidden lg:inline">
                {isSelected ? "Centrado en mapa" : "Ver en el mapa"}
              </span>
            </button>

            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary-hover"
            >
              Cómo llegar
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}
