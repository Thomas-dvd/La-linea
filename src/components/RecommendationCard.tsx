import { useEffect, useState } from "react";
import { AlertTriangle, Calendar, Droplets, Layers, Leaf, Sparkles } from "lucide-react";
import type { RecommendationResult } from "../../Recommendation";

interface RecommendationCardProps {
  result: RecommendationResult;
}

const MONTH_NAMES = [
  "Jan", "Fév", "Mar", "Avr", "Mai", "Juin",
  "Juil", "Août", "Sep", "Oct", "Nov", "Déc",
];

function formatMonths(months: number[]): string {
  if (!months.length) return "—";
  return months.map((m) => MONTH_NAMES[m - 1] ?? String(m)).join(", ");
}

export default function RecommendationCard({ result }: RecommendationCardProps) {
  const top3 = result.top_associations.slice(0, 3);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [result]);

  const selected = top3[selectedIdx] ?? top3[0];

  return (
    <section className="block-card reco-card" aria-label="Prédictions et recommandations">
      <div className="reco-head">
        <div>
          <h2 className="reco-title">Prédictions & Recommandations</h2>
          <p className="reco-sub">
            Sélectionnez une des 3 meilleures associations mixtes pour afficher son détail complet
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

      {/* Top 3 cliquable : uniquement nom + score */}
      <div className="top3-tabs" role="tablist" aria-label="Top 3 des associations mixtes">
        {top3.map((assoc, idx) => {
          const active = idx === selectedIdx;
          return (
            <button
              key={assoc.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`top3-tab ${active ? "is-active" : ""}`}
              onClick={() => setSelectedIdx(idx)}
            >
              <div className="top3-tab-left">
                <span className="rank-num">#{idx + 1}</span>
                <strong className="top3-tab-name">{assoc.name}</strong>
              </div>
              <span className="score-pill">{assoc.score}/100</span>
            </button>
          );
        })}
      </div>

      {/* Détail complet de l'association sélectionnée */}
      {selected && (
        <div className="assoc-detail" role="tabpanel">
          <div className="assoc-detail-head">
            <div>
              <h3 className="assoc-detail-title">{selected.name}</h3>
              <div className="assoc-detail-metrics">
                <span className="tag">
                  LER estimé : {selected.estimated_ler.min}–{selected.estimated_ler.max}
                </span>
                {selected.irrigation_needed_mm != null && (
                  <span className="tag">
                    <Droplets size={13} />
                    Irrigation : {Math.round(selected.irrigation_needed_mm)} mm/an
                  </span>
                )}
              </div>
            </div>
            <span className="score-pill score-pill-lg">{selected.score}/100</span>
          </div>

          <div className="detail-grid">
            <div className="detail-box">
              <h4>
                <Leaf size={14} />
                Espèces associées
              </h4>
              <div className="species-detail-list">
                {selected.species.map((s) => (
                  <div key={s.id} className="species-detail-row">
                    <div>
                      <strong>{s.common_name}</strong>
                      <span>{s.role}</span>
                    </div>
                    <span className="species-score">{s.individual_score}/100</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="detail-box">
              <h4>
                <Sparkles size={14} />
                Synergies
              </h4>
              <dl className="kv-list">
                <div>
                  <dt>Complémentarité de niche</dt>
                  <dd>{selected.synergy_breakdown.niche_complementarity}/100</dd>
                </div>
                <div>
                  <dt>Facilitation azote</dt>
                  <dd>{selected.synergy_breakdown.nitrogen_facilitation}/100</dd>
                </div>
                <div>
                  <dt>Protection ravageurs</dt>
                  <dd>{selected.synergy_breakdown.pest_protection}/100</dd>
                </div>
                <div>
                  <dt>Résilience</dt>
                  <dd>{selected.synergy_breakdown.resilience}/100</dd>
                </div>
              </dl>
            </div>

            <div className="detail-box">
              <h4>
                <Layers size={14} />
                Implantation & Calendrier
              </h4>
              <p className="detail-layout">{selected.layout_suggestion}</p>
              <div className="calendar-lines">
                <div>
                  <Calendar size={13} />
                  <span>
                    <strong>Semis :</strong> {formatMonths(selected.calendar.sowing_months)}
                  </span>
                </div>
                <div>
                  <Calendar size={13} />
                  <span>
                    <strong>Récolte :</strong> {formatMonths(selected.calendar.harvest_months)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {selected.reasons.length > 0 && (
            <div className="detail-reasons">
              <h4>Pourquoi cette association</h4>
              <ul>
                {selected.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {selected.warnings.length > 0 && (
            <div className="detail-warnings">
              <AlertTriangle size={14} />
              <ul>
                {selected.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {selected.sources.length > 0 && (
            <p className="detail-sources">
              Sources : {selected.sources.join(" · ")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
