/**
 * Panneau de la carte (version complète et agriculteur) : bouton pour la replier, recherche de lieu,
 * carte des parcelles, puis l'îlot sélectionné et les parcelles sauvegardées.
 * Repliée, elle s'ouvre au survol du bord droit ou se ré-ancre par son bouton.
 */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type { RpgFeature } from "../../lib/data/rpg";
import { ParcelSummaryCard } from "../ParcelCard";
import SavedParcelsCard, { type SavedParcel } from "../SavedParcelsCard";
import BarreRecherche, { type useRecherche } from "../BarreRecherche";

interface ProprietesPanneauCarte {
  mapOpen: boolean;
  setMapOpen: Dispatch<SetStateAction<boolean>>;
  mapPeek: boolean;
  setMapPeek: Dispatch<SetStateAction<boolean>>;
  recherche: ReturnType<typeof useRecherche>;
  /** Carte des parcelles, chargée à part (voir App) */
  carte: ReactNode;
  activeParcel: RpgFeature | null;
  selectedParcels: RpgFeature[];
  handleRemoveParcel: (id: string) => void;
  handleClearParcels: () => void;
  savedParcels: SavedParcel[];
  handleSaveCurrent: () => void;
  handleRemoveSaved: (id: string) => void;
}

export default function PanneauCarte({
  mapOpen,
  setMapOpen,
  mapPeek,
  setMapPeek,
  recherche,
  carte,
  activeParcel,
  selectedParcels,
  handleRemoveParcel,
  handleClearParcels,
  savedParcels,
  handleSaveCurrent,
  handleRemoveSaved,
}: Readonly<ProprietesPanneauCarte>) {
  return (
    <>
      {!mapOpen && (
        <>
          <div
            className="map-edge-trigger"
            onMouseEnter={() => setMapPeek(true)}
            aria-hidden="true"
          />
          {!mapPeek && (
            <button
              type="button"
              className="map-reopen-btn"
              onClick={() => {
                setMapOpen(true);
                setMapPeek(false);
              }}
              title="Ré-ancrer la carte"
              aria-label="Ré-ancrer la carte"
            >
              <PanelRightOpen size={16} />
            </button>
          )}
        </>
      )}

      <section
        className={`app-map ${!mapOpen && mapPeek ? "is-peek" : ""}`}
        aria-label="Carte"
        aria-hidden={!mapOpen && !mapPeek}
        onMouseLeave={() => setMapPeek(false)}
      >
        <button
          type="button"
          className="map-collapse-btn"
          onClick={() => {
            setMapOpen((v) => !v);
            setMapPeek(false);
          }}
          title={mapOpen ? "Replier la carte" : "Ré-ancrer la carte"}
          aria-label={mapOpen ? "Replier la carte" : "Ré-ancrer la carte"}
        >
          {mapOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
        <BarreRecherche recherche={recherche} />

        <section className="map-section" aria-label="Carte des parcelles">
                {carte}
              </section>

        <div className="map-below">
          {activeParcel && selectedParcels.length > 1 && (
                <ParcelSummaryCard
                  parcel={activeParcel}
                  parcels={selectedParcels}
                  onRemoveParcel={handleRemoveParcel}
                  onClearParcels={handleClearParcels}
                />
              )}

              <SavedParcelsCard
                saved={savedParcels}
                currentParcel={activeParcel}
                onSaveCurrent={handleSaveCurrent}
                onRemoveSaved={handleRemoveSaved}
              />
        </div>
      </section>
    </>
  );
}
