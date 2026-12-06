/**
 * Création de l'objet carte MapLibre avec ses contrôles (navigation, géolocalisation)
 * et le repère de l'adresse recherchée.
 */
import * as maplibregl from "maplibre-gl";
import { BASE_STYLE, DEFAULT_PITCH, MAX_PITCH } from "./style";

export interface CibleCarte {
  lon: number;
  lat: number;
  zoom?: number;
  hideMarker?: boolean;
}

/** Crée la carte centrée sur la cible et pose le repère (masqué si demandé). */
export function creerCarte(container: HTMLElement, target: CibleCarte) {
  const m = new maplibregl.Map({
    container,
    style: BASE_STYLE,
    center: [target.lon, target.lat],
    zoom: target.zoom ?? 14.5,
    pitch: DEFAULT_PITCH,
    maxPitch: MAX_PITCH,
    attributionControl: { compact: true },
  });

  m.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
  m.addControl(
    new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      fitBoundsOptions: { maxZoom: 16 },
    }),
    "top-right",
  );

  const marker = new maplibregl.Marker({ color: "#365b43" })
    .setLngLat([target.lon, target.lat])
    .addTo(m);
  if (target.hideMarker) {
    marker.getElement().style.display = "none";
  }
  return { m, marker };
}
