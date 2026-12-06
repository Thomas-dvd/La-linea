import { Bookmark, MapPin, Trash2 } from "lucide-react";
import { areaHa, centroidOf, fmt } from "../lib/geo";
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
  onSelectSaved: (item: SavedParcel) => void;
  onRemoveSaved: (id: string) => void;
}

export default function SavedParcelsCard({
  saved,
  currentParcel,
  onSaveCurrent,
  onSelectSaved,
  onRemoveSaved,
}: SavedParcelsCardProps) {
  const currentId = currentParcel ? String(currentParcel.properties.id_parcel) : null;
  const alreadySaved = currentId ? saved.some((s) => s.id === currentId) : false;

  return (
    <section className="block-card saved-card" aria-label="Parcelles sauvegardées">
      <div className="saved-head">
        <div className="saved-title-row">
          <Bookmark size={15} />
          <h3>Parcelles sauvegardées</h3>
        </div>
        {currentParcel && (
          <button
            type="button"
            className="btn-save-parcel"
            onClick={onSaveCurrent}
            disabled={alreadySaved}
          >
            {alreadySaved ? "Déjà enregistrée" : "+ Sauvegarder"}
          </button>
        )}
      </div>

      {saved.length === 0 ? (
        <p className="saved-empty">
          Aucune parcelle enregistrée. Cliquez sur une parcelle puis sur « + Sauvegarder » pour y revenir en un clic.
        </p>
      ) : (
        <ul className="saved-list">
          {saved.map((item) => {
            const isActive = item.id === currentId;
            return (
              <li key={item.id} className={`saved-item ${isActive ? "is-active" : ""}`}>
                <button
                  type="button"
                  className="saved-item-btn"
                  onClick={() => onSelectSaved(item)}
                  aria-label={`Ouvrir ${item.label}, ${fmt(item.surfaceHa, 2)} ha`}
                >
                  <MapPin size={14} className="saved-pin" />
                  <span className="saved-item-meta">
                    <strong>{item.label}</strong>
                    <span>
                      {fmt(item.surfaceHa, 2)} ha · ID {item.id} · {item.source}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="saved-remove-btn"
                  onClick={() => onRemoveSaved(item.id)}
                  aria-label={`Supprimer ${item.label}`}
                  title="Supprimer"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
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
