/**
 * Parcelle active : la sélection (une parcelle ou un îlot de plusieurs), la parcelle combinée qui
 * en résulte, et ce qu'on en affiche (surface, centre, titre, sous-titre, commune, identifiant).
 */
import { useMemo, useState } from "react";
import { centroidOf, surfaceParcelleHa } from "../lib/geo";
import { combinerParcelles } from "../lib/ilot";
import { cropLabel, cropLabelCourt, type RpgFeature } from "../lib/data/rpg";
import { useCommuneParcelle } from "./useCommuneParcelle";

/** Surface en hectares au format français, deux décimales au plus. */
export function haFr(ha: number): string {
  return ha.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
}

/** Titre de la parcelle : l'îlot et son nombre de parcelles, sinon la culture déclarée. */
function titreParcelle(selection: RpgFeature[], parcelle: RpgFeature | null, v1: boolean): string {
  if (selection.length > 1) return `Îlot de ${selection.length} parcelles`;
  if (!parcelle) return "";
  return (v1 ? cropLabelCourt : cropLabel)(parcelle.properties.code_cultu);
}

export function useParcelleActive(v1: boolean) {
  const [selectedParcels, setSelectedParcels] = useState<RpgFeature[]>([]);
  const activeParcel = useMemo(() => combinerParcelles(selectedParcels), [selectedParcels]);
  // Commune de la parcelle, pour l'en-tête
  const parcelCommuneState = useCommuneParcelle(activeParcel);

  const parcelHa = activeParcel ? surfaceParcelleHa(activeParcel) : 0;
  const parcelCoords = activeParcel ? centroidOf(activeParcel.geometry) : null;
  const parcelId = activeParcel ? String(activeParcel.properties.id_parcel) : null;
  const commune = parcelCommuneState ? " · " + parcelCommuneState : "";
  const parcelSub = activeParcel ? `${haFr(parcelHa)} ha` + commune : "";

  return {
    selectedParcels,
    setSelectedParcels,
    activeParcel,
    parcelCommuneState,
    parcelHa,
    parcelCoords,
    parcelId,
    parcelTitle: titreParcelle(selectedParcels, activeParcel, v1),
    parcelSub,
  };
}
