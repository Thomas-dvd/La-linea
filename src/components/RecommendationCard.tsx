import { AlertTriangle, Box, Sparkles } from "lucide-react";
import type { RecommendationResult } from "../../Recommendation";
import { recommendationKey, topRecommendations, type UnifiedRecommendation } from "../lib/plan3d";

interface RecommendationCardProps {
  result: RecommendationResult;
  /** Recommandation affichée en 3D sur la parcelle */
  selectedKey?: string | null;
  onSelect?: (entry: UnifiedRecommendation) => void;
}

export default function RecommendationCard({ result, selectedKey, onSelect }: RecommendationCardProps) {
  const top3 = topRecommendations(result);

  return (
    <section className="block-card reco-card" aria-label="Prédictions et recommandations">
      <div className="reco-head">
        <div>
          <h2 className="reco-title">Prédictions & Recommandations</h2>
          <p className="reco-sub">
            Top 3 des associations mixtes recommandées pour cette parcelle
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
          <span>Top 3 mixte</span>
        </h3>

        <div className="assoc-list">
          {top3.map((entry, idx) => {
            const assoc = entry.item;
            const key = recommendationKey(entry);
            const active = selectedKey === key;
            return (
              <div key={assoc.id} className={`assoc-item${active ? " is-3d" : ""}`}>
                <div className="assoc-top">
                  <div className="reco-rank-title">
                    <span className="rank-num">#{idx + 1}</span>
                    <strong>{assoc.name}</strong>
                  </div>
                  <div className="assoc-badges">
                    <span className="tag">
                      LER {assoc.estimated_ler.min}–{assoc.estimated_ler.max}
                    </span>
                    <span className="score-pill">{assoc.score}/100</span>
                    {onSelect && (
                      <button
                        type="button"
                        className={`view3d-btn${active ? " is-active" : ""}`}
                        onClick={() => onSelect(entry)}
                        aria-pressed={active}
                      >
                        <Box size={13} />
                        <span>{active ? "Affiché en 3D" : "Voir en 3D"}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="assoc-species">
                  {assoc.species.map((s) => (
                    <span key={s.id} className="species-chip">
                      {s.common_name} <small>({s.role})</small>
                    </span>
                  ))}
                </div>

                <p className="assoc-layout">{assoc.layout_suggestion}</p>

                {assoc.reasons.length > 0 && (
                  <ul className="assoc-reasons">
                    {assoc.reasons.slice(0, 3).map((r, rIdx) => (
                      <li key={rIdx}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
