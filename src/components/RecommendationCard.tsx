import { AlertTriangle, Sparkles } from "lucide-react";
import type {
  AssociationRecommendation,
  CropScore,
  RecommendationResult,
} from "../../Recommendation";

interface RecommendationCardProps {
  result: RecommendationResult;
}

type UnifiedRecommendation =
  | { kind: "mixte"; score: number; item: AssociationRecommendation }
  | { kind: "simple"; score: number; item: CropScore };

export default function RecommendationCard({ result }: RecommendationCardProps) {
  const top3: UnifiedRecommendation[] = [
    ...result.top_associations.map(
      (item): UnifiedRecommendation => ({ kind: "mixte", score: item.score, item }),
    ),
    ...result.top_crops.map(
      (item): UnifiedRecommendation => ({ kind: "simple", score: item.score, item }),
    ),
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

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
              <div key={`mixte-${entry.item.id}`} className="assoc-item">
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
              <div key={`simple-${entry.item.id}`} className="assoc-item">
                <div className="assoc-top">
                  <div className="reco-rank-title">
                    <span className="rank-num">#{idx + 1}</span>
                    <strong>{entry.item.common_name}</strong>
                    <span className="kind-badge kind-simple">Simple</span>
                    <span className="crop-cat">{entry.item.category}</span>
                  </div>
                  <div className="assoc-badges">
                    <span className="score-pill">{entry.score}/100</span>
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
