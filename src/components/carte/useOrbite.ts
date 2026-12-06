/**
 * Petite rotation douce de la caméra autour de la parcelle ou de l'adresse, lancée à la fin
 * d'un vol et annulée par tout geste de l'utilisateur.
 */
import { useRef, type RefObject } from "react";
import type * as maplibregl from "maplibre-gl";
import { MAX_PITCH } from "./style";

export function useOrbite(mapRef: RefObject<maplibregl.Map | null>) {
  const orbitTimerRef = useRef<number | null>(null);
  const orbitApresVolRef = useRef<(() => void) | null>(null);

  /** Annule la rotation prévue (minuterie ou attente de fin de vol). */
  const clearOrbit = () => {
    if (orbitTimerRef.current !== null) {
      window.clearTimeout(orbitTimerRef.current);
      orbitTimerRef.current = null;
    }
    if (orbitApresVolRef.current) {
      mapRef.current?.off("moveend", orbitApresVolRef.current);
      orbitApresVolRef.current = null;
    }
  };

  /** Petite rotation douce de la caméra autour de la parcelle / de l'adresse sur ~2,6 s. */
  const scheduleGentleOrbit = (delayMs: number) => {
    clearOrbit();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    orbitTimerRef.current = window.setTimeout(() => {
      orbitTimerRef.current = null;
      const m = mapRef.current;
      if (!m) return;
      m.easeTo({
        bearing: m.getBearing() + 18,
        pitch: Math.min(MAX_PITCH, Math.max(m.getPitch(), 30)),
        duration: 2600,
        easing: (t) => 1 - Math.pow(1 - t, 3),
      });
    }, delayMs);
  };

  /**
   * Rotation lancée à la fin du vol (et non après un délai fixe) : sur un appareil lent ou un onglet en
   * arrière-plan, le vol durait plus que le délai et la rotation l'interrompait à mi-chemin, carte dézoomée.
   * Un geste de l'utilisateur (clearOrbit) annule la rotation prévue.
   */
  const orbitApresVol = () => {
    const m = mapRef.current;
    if (!m) return;
    const h = () => {
      orbitApresVolRef.current = null;
      scheduleGentleOrbit(20);
    };
    orbitApresVolRef.current = h;
    m.once("moveend", h);
  };

  return { clearOrbit, orbitApresVol };
}
