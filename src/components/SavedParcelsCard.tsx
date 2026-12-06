/**
 * Parcelles sauvegardées dans le navigateur : bouton d'enregistrement sous la carte et format stocké.
 */
import { Bookmark, Trash2 } from "lucide-react";
import { centroidOf, surfaceParcelleHa } from "../lib/geo";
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
  onRemoveSaved: (id: string) => void;
}

export default function SavedParcelsCard({
  saved,
  currentParcel,
  onSaveCurrent,
  onRemoveSaved,
}: Readonly<SavedParcelsCardProps>) {
  const currentId = currentParcel ? String(currentParcel.properties.id_parcel) : null;
  const alreadySaved = currentId ? saved.some((s) => s.id === currentId) : false;

  return (
    <section className="block-card saved-card" aria-label="Sauvegarder la parcelle">
      <button
        type="button"
        className={`btn-save-parcel ${alreadySaved ? "is-saved" : ""}`}
        onClick={() => {
          if (!currentId) return;
          if (alreadySaved) onRemoveSaved(currentId);
          else onSaveCurrent();
        }}
        disabled={!currentParcel}
        style={{ width: "100%", justifyContent: "center" }}
      >
        {alreadySaved ? <Trash2 size={15} /> : <Bookmark size={15} />}
        <span>{alreadySaved ? "Supprimer" : "Sauvegarder"}</span>
      </button>
    </section>
  );
}

export function toSavedParcel(parcel: RpgFeature): SavedParcel {
  const [lon, lat] = centroidOf(parcel.geometry);
  const ha = surfaceParcelleHa(parcel);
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
