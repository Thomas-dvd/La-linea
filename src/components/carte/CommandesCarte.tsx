/**
 * Commandes flottantes de la carte : type de vue, tracé manuel, plein écran
 * et messages d'état du chargement des parcelles.
 */
import { Check, Loader2, Map as MapIcon, Maximize2, Minimize2, Pencil, Satellite, X } from "lucide-react";
import type { ViewMode } from "./style";

const VIEW_LABELS: Record<ViewMode, string> = { plan: "Plan", satellite: "Satellite" };
const VIEW_ICONS = { plan: MapIcon, satellite: Satellite } as const;

interface CommandesCarteProps {
  mode: ViewMode;
  onMode: (m: ViewMode) => void;
  drawMode: boolean;
  nbPoints: number;
  onBasculerTrace: () => void;
  onValider: () => void;
  onAnnuler: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  loadingRpg: number;
  rpgErreur: boolean;
  zoom: number;
  minRpgZoom: number;
}

/** Choix du fond : plan ou satellite. */
function ChoixVue({ mode, onMode }: Readonly<Pick<CommandesCarteProps, "mode" | "onMode">>) {
  return (
    <div className="map-float-seg" role="radiogroup" aria-label="Type de vue">
      {(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => {
        const Icon = VIEW_ICONS[v];
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={mode === v}
            className={mode === v ? "active" : ""}
            onClick={() => onMode(v)}
            title={`Vue ${VIEW_LABELS[v]}`}
            aria-label={`Vue ${VIEW_LABELS[v]}`}
          >
            <Icon size={15} />
          </button>
        );
      })}
    </div>
  );
}

/** Consigne et boutons du tracé en cours. */
function BarreTrace({ nbPoints, onValider, onAnnuler }: Readonly<Pick<CommandesCarteProps, "nbPoints" | "onValider" | "onAnnuler">>) {
  return (
    <>
      <span className="map-float-badge">
        Cliquez sur la carte ({nbPoints} pt{nbPoints > 1 ? "s" : ""})
      </span>
      {nbPoints >= 3 && (
        <button
          type="button"
          className="map-float-btn is-confirm"
          onClick={onValider}
        >
          <Check size={14} />
          <span>Valider</span>
        </button>
      )}
      <button
        type="button"
        className="map-float-btn"
        onClick={onAnnuler}
        title="Annuler le tracé"
      >
        <X size={14} />
        <span>Annuler</span>
      </button>
    </>
  );
}

export function CommandesCarte(p: Readonly<CommandesCarteProps>) {
  const libelleAgrandir = p.isExpanded ? "Réduire la carte" : "Agrandir la carte";
  return (
    <div className="map-float-left">
      <ChoixVue mode={p.mode} onMode={p.onMode} />
      <button
        type="button"
        className={`map-float-btn map-float-icon-btn ${p.drawMode ? "is-active" : ""}`}
        onClick={p.onBasculerTrace}
        title="Tracer une parcelle manuellement"
        aria-label="Tracer une parcelle manuellement"
        aria-pressed={p.drawMode}
      >
        <Pencil size={15} />
      </button>
      <button
        type="button"
        className="map-float-btn map-float-icon-btn"
        onClick={p.onToggleExpand}
        title={libelleAgrandir}
        aria-label={libelleAgrandir}
        aria-pressed={p.isExpanded}
      >
        {p.isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
      {p.drawMode && <BarreTrace nbPoints={p.nbPoints} onValider={p.onValider} onAnnuler={p.onAnnuler} />}
      {p.loadingRpg > 0 && (
        <span className="map-float-badge">
          <Loader2 size={13} className="spin" />
          Parcelles…
        </span>
      )}
      {p.rpgErreur && p.loadingRpg === 0 && p.zoom >= p.minRpgZoom && (
        <span className="map-float-badge" role="status">
          Parcelles indisponibles pour le moment. Déplacez la carte pour réessayer.
        </span>
      )}
      {p.zoom < p.minRpgZoom && (
        <span className="map-float-badge">Zoomez pour les parcelles</span>
      )}
    </div>
  );
}
