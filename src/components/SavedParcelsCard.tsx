import { Bookmark } from "lucide-react";
import { areaHa, centroidOf } from "../lib/geo";
import { cropLabel, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";

export interface SavedParcel {
  id: string;
  label: string;
  surfaceHa: number;
  source: string;
  lon: number;
  lat: number;
  feature: RpgFeature;
}

interface SavedParcelsCardProps {
  saved: SavedParcel[];
  currentParcel: RpgFeature | null;
  onSaveCurrent: () => void;
}

export default function SavedParcelsCard({
  saved,
  currentParcel,
  onSaveCurrent,
}: SavedParcelsCardProps) {
  const currentId = currentParcel ? String(currentParcel.properties.id_parcel) : null;
  const alreadySaved = currentId ? saved.some((s) => s.id === currentId) : false;

  return (
    <section className="block-card saved-card" aria-label="Sauvegarder la parcelle">
      <button
        type="button"
        className="btn-save-parcel"
        onClick={onSaveCurrent}
        disabled={!currentParcel || alreadySaved}
        style={{ width: "100%", justifyContent: "center" }}
      >
        <Bookmark size={15} />
        <span>{alreadySaved ? "Déjà sauvegardée" : "Sauvegarder"}</span>
      </button>
    </section>
  );
}

export function toSavedParcel(parcel: RpgFeature): SavedParcel {
  const [lon, lat] = centroidOf(parcel.geometry);
  const ha =
    parcel.properties.surf_parc > 0
      ? parcel.properties.surf_parc
      : areaHa(parcel.geometry);
  return {
    id: String(parcel.properties.id_parcel),
    label: cropLabel(parcel.properties.code_cultu),
    surfaceHa: ha,
    source: parcel.properties.source ?? `RPG ${RPG_LATEST}`,
    lon,
    lat,
    feature: parcel,
  };
}
