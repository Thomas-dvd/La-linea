import { useEffect, useState } from "react";
import { Calendar, Filter, Leaf, Sprout, Wrench } from "lucide-react";
import {
  buildTechnicalItinerary,
  type ParcelProfile,
  type RecommendationResult,
} from "../../Recommendation";

interface ItineraryCardProps {
  profile: ParcelProfile | null;
  result: RecommendationResult;
}

export default function ItineraryCard({ profile, result }: ItineraryCardProps) {
  const top3 = result.top_associations.slice(0, 3);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [result]);

  const selected = top3[selectedIdx] ?? top3[0];
  if (!selected) return null;

  const itinerary = buildTechnicalItinerary(selected, profile);

  return (
    <section className="block-card itinerary-card" aria-label="Itinéraire technique détaillé">
      <div className="reco-head">
        <h2 className="reco-title">
          <Wrench size={17} className="comp-title-icon" />
          Itinéraire technique du mélange
        </h2>
        <p className="reco-sub">
          Densités de semis, compatibilité de récolte, triage et désherbage sans chimie
        </p>
      </div>

      <div className="top3-tabs" role="tablist" aria-label="Choix du mélange">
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

      <div className="itin-sections">
        {/* 1. Densités de semis recommandées */}
        <div className="itin-box">
          <h3>
            <Sprout size={15} />
            1. Densités de semis (% de la dose pure)
          </h3>
          <div className="dose-grid">
            {itinerary.seedingDensities.map((d) => (
              <div key={d.speciesId} className="dose-card">
                <div className="dose-head">
                  <strong>{d.commonName}</strong>
                  <span className="score-pill">{d.pureDosePct}</span>
                </div>
                <span className="dose-meta">
                  {d.role} · Profondeur {d.sowingDepthCm}
                </span>
                <p className="dose-note">{d.note}</p>
              </div>
            ))}
          </div>
          <p className="itin-strategy">
            <strong>Stratégie d'implantation :</strong> {itinerary.sowingStrategy}
          </p>
        </div>

        {/* 2. Compatibilité de récolte & Triage */}
        <div className="itin-two-cols">
          <div className="itin-box">
            <h3>
              <Calendar size={15} />
              2. Compatibilité de récolte
            </h3>
            <div className="itin-badges">
              <span className="gain-pill tone-high">
                {itinerary.harvestCompatibility.status}
              </span>
              <span className="tag">
                Fenêtre : {itinerary.harvestCompatibility.commonMonths}
              </span>
            </div>
            <p className="itin-text">{itinerary.harvestCompatibility.detail}</p>
          </div>

          <div className="itin-box">
            <h3>
              <Filter size={15} />
              3. Triage & séparation
            </h3>
            <p className="itin-method">{itinerary.sortingAndSeparation.method}</p>
            <p className="itin-sieve">
              <strong>Réglage :</strong> {itinerary.sortingAndSeparation.sieveAdvice}
            </p>
            <p className="itin-text">{itinerary.sortingAndSeparation.detail}</p>
          </div>
        </div>

        {/* 4. Gestion des adventices sans chimie */}
        <div className="itin-box">
          <h3>
            <Leaf size={15} />
            4. Gestion des adventices sans chimie
          </h3>
          <div className="weed-steps">
            <div>
              <strong>Avant semis (faux-semis)</strong>
              <p>{itinerary.nonChemicalWeeding.preSowing}</p>
            </div>
            <div>
              <strong>Désherbage mécanique adapté au sol</strong>
              <p>{itinerary.nonChemicalWeeding.mechanicalPasses}</p>
            </div>
            <div>
              <strong>Étouffement biologique</strong>
              <p>{itinerary.nonChemicalWeeding.biologicalSuppression}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
