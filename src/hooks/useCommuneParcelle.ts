/**
 * Commune de la parcelle affichée, pour l'en-tête : recherchée à chaque changement de parcelle,
 * nulle tant qu'elle n'est pas connue ou si elle est introuvable.
 */
import { useEffect, useState } from "react";
import { centroidOf } from "../lib/geo";
import { detectParcelRegion } from "../lib/data/subsidies";
import type { RpgFeature } from "../lib/data/rpg";

export function useCommuneParcelle(parcelle: RpgFeature | null): string | null {
  const [commune, setCommune] = useState<string | null>(null);
  useEffect(() => {
    setCommune(null);
    if (!parcelle) return;
    let cancelled = false;
    const [lon, lat] = centroidOf(parcelle.geometry);
    detectParcelRegion(lat, lon)
      .then((r) => {
        if (!cancelled) setCommune(r?.commune ?? null);
      })
      .catch(() => {
        // Commune introuvable : l'en-tête s'affiche sans commune
        if (!cancelled) setCommune(null);
      });
    return () => {
      cancelled = true;
    };
  }, [parcelle]);
  return commune;
}
