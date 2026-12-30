import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";

interface LostPetMapPreviewProps {
  latitude: number;
  longitude: number;
  label?: string;
}

function createLostPetPinIcon(): L.DivIcon {
  return L.divIcon({
    className: "sos-leaflet-pin",
    iconSize: [30, 38],
    iconAnchor: [15, 38],
    html: `<svg width="30" height="38" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M16 2C8.82 2 3 7.82 3 15c0 9.6 13 23 13 23s13-13.4 13-23c0-7.18-5.82-13-13-13Z" fill="#5B21B6" stroke="#FFFFFF" stroke-width="2.5"/>
      <circle cx="16" cy="15" r="5" fill="#FFFFFF"/>
    </svg>`,
  });
}

function InvalidateOnMount({
  latitude,
  longitude,
}: {
  latitude: number;
  longitude: number;
}) {
  const map = useMap();

  useEffect(() => {
    map.setView([latitude, longitude], 15, { animate: false });
    const timer = window.setTimeout(() => {
      map.invalidateSize();
      map.setView([latitude, longitude], 15, { animate: false });
    }, 120);
    return () => {
      window.clearTimeout(timer);
    };
  }, [latitude, longitude, map]);

  return null;
}

export default function LostPetMapPreview({
  latitude,
  longitude,
  label = "Ubicación aproximada del extravío",
}: LostPetMapPreviewProps) {
  const icon = useMemo(() => createLostPetPinIcon(), []);

  return (
    <div
      aria-label={label}
      className="h-52 w-full overflow-hidden rounded-2xl border border-border bg-bg-canvas"
    >
      <MapContainer
        center={[latitude, longitude]}
        zoom={15}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={[latitude, longitude]} icon={icon} />
        <InvalidateOnMount latitude={latitude} longitude={longitude} />
      </MapContainer>
    </div>
  );
}
