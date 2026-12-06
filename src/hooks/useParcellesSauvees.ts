/**
 * Parcelles sauvegardées dans le navigateur : lues au démarrage, réécrites à chaque changement,
 * avec la surface totale (terres arables connues de l'exploitation).
 */
import { useEffect, useMemo, useState } from "react";
import { ecrireStockage } from "../lib/stockage";
import { chargerParcellesSauvees, CLE_PARCELLES_SAUVEES } from "../lib/parcellesSauvees";
import type { SavedParcel } from "../components/SavedParcelsCard";

export function useParcellesSauvees() {
  const [savedParcels, setSavedParcels] = useState<SavedParcel[]>(chargerParcellesSauvees);
  useEffect(() => {
    ecrireStockage(CLE_PARCELLES_SAUVEES, JSON.stringify(savedParcels));
  }, [savedParcels]);
  const savedHa = savedParcels.reduce((s, p) => s + p.surfaceHa, 0);
  const savedParcelFeatures = useMemo(() => savedParcels.map((p) => p.feature), [savedParcels]);
  return { savedParcels, setSavedParcels, savedHa, savedParcelFeatures };
}
