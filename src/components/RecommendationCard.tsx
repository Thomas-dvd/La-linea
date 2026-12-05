import { AlertTriangle, Box, Sparkles } from "lucide-react";
import type { RecommendationResult } from "../../Recommendation";
import { recommendationKey, topRecommendations, type UnifiedRecommendation } from "../lib/plan3d";

interface RecommendationCardProps {
  result: RecommendationResult;
  /** Recommandation affichée en 3D sur la parcelle */
  selectedKey?: string | null;
  onSelect?: (entry: UnifiedRecommendation) => void;
}

function View3DButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`view3d-btn${active ? " is-active" : ""}`}
      onClick={onClick}
      aria-pressed={active}
    >
      <Box size={13} />
      <span>{active ? "Affiché en 3D" : "Voir en 3D"}</span>
    </button>
  );
}

export default function RecommendationCard({ result, selectedKey, onSelect }: RecommendationCardProps) {
  const top3 = topRecommendations(result);

  return (
    <section className="block-card reco-card" aria-label="Prédictions et recommandations">
      <div className="reco-head">
        <div>
          <h2 className="reco-title">Prédictions & Recommandations</h2>
          <p className="reco-sub">
            Top 3 des recommandations (mixtes et simples) pour cette parcelle
          </p>
        </div>
      </div>

      {result.site_constraints.length > 0 && (
        <div className="constraints-box">
          <AlertTriangle size={15} />
          <div className="constraints-list">
            {result.site_constraints.map((c, i) => (
              <span key={i}>{c}</span>
            ))}
          </div>
        </div>
      )}

      <div className="reco-section">
        <h3 className="reco-section-title">
          <Sparkles size={16} />
          <span>Top 3 recommandé</span>
        </h3>

        <div className="assoc-list">
          {top3.map((entry, idx) =>
            entry.kind === "mixte" ? (
              <div
                key={`mixte-${entry.item.id}`}
                className={`assoc-item${selectedKey === recommendationKey(entry) ? " is-3d" : ""}`}
              >
                <div className="assoc-top">
                  <div className="reco-rank-title">
                    <span className="rank-num">#{idx + 1}</span>
                    <strong>{entry.item.name}</strong>
                    <span className="kind-badge kind-mixte">Mixte</span>
                  </div>
                  <div className="assoc-badges">
                    <span className="tag">
                      LER {entry.item.estimated_ler.min}–{entry.item.estimated_ler.max}
                    </span>
                    <span className="score-pill">{entry.score}/100</span>
                    {onSelect && (
                      <View3DButton
                        active={selectedKey === recommendationKey(entry)}
                        onClick={() => onSelect(entry)}
                      />
                    )}
                  </div>
                </div>

                <div className="assoc-species">
                  {entry.item.species.map((s) => (
                    <span key={s.id} className="species-chip">
                      {s.common_name} <small>({s.role})</small>
                    </span>
                  ))}
                </div>

                <p className="assoc-layout">{entry.item.layout_suggestion}</p>

                {entry.item.reasons.length > 0 && (
                  <ul className="assoc-reasons">
                    {entry.item.reasons.slice(0, 3).map((r, rIdx) => (
                      <li key={rIdx}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div
                key={`simple-${entry.item.id}`}
                className={`assoc-item${selectedKey === recommendationKey(entry) ? " is-3d" : ""}`}
              >
                <div className="assoc-top">
                  <div className="reco-rank-title">
                    <span className="rank-num">#{idx + 1}</span>
                    <strong>{entry.item.common_name}</strong>
                    <span className="kind-badge kind-simple">Simple</span>
                    <span className="crop-cat">{entry.item.category}</span>
                  </div>
                  <div className="assoc-badges">
                    <span className="score-pill">{entry.score}/100</span>
                    {onSelect && (
                      <View3DButton
                        active={selectedKey === recommendationKey(entry)}
                        onClick={() => onSelect(entry)}
                      />
                    )}
                  </div>
                </div>

                <div className="crop-subscores">
                  <span>Sol {entry.item.subscores.soil}</span>
                  <span>Climat {entry.item.subscores.climate}</span>
                  <span>Relief {entry.item.subscores.relief}</span>
                  <span>Rotation {entry.item.subscores.rotation}</span>
                </div>

                {entry.item.warnings.length > 0 && (
                  <p className="crop-warn">{entry.item.warnings[0]}</p>
                )}
              </div>
            ),
          )}
        </div>
      </div>
    </section>
  );
}
