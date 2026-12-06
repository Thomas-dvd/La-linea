/**
 * Page « Itinéraire technique » : semis, doses, récolte, triage et désherbage de l'association retenue.
 */
import { Calendar, Filter, Leaf, Sprout, Wrench } from "lucide-react";
import {
  buildTechnicalItinerary,
  type AssociationRecommendation,
  type ParcelProfile,
  type RecommendationResult,
} from "../../Recommendation";
import { libellesSemis } from "../lib/itineraireAffichage";

interface ItineraryCardProps {
  profile: ParcelProfile | null;
  result: RecommendationResult;
  assoc?: AssociationRecommendation | null;
}

export default function ItineraryCard({ profile, result, assoc }: Readonly<ItineraryCardProps>) {
  const selected = assoc ?? result.top_associations[0];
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

      <div className="itin-sections">
        {/* 1. Densités de semis recommandées */}
        <div className="itin-box">
          <h3>
            <Sprout size={15} />
            1. Densités de semis (% de la dose pure)
          </h3>
          <div className="dose-grid">
            {itinerary.seedingDensities.map((d) => {
              const l = libellesSemis(d);
              return (
                <div key={d.speciesId} className="dose-card">
                  <div className="dose-head">
                    <strong>{d.commonName}</strong>
                    <span className="score-pill">{d.pureDosePct}</span>
                  </div>
                  <span className="dose-meta">
                    {d.role} · Profondeur {d.sowingDepthCm}
                  </span>
                  <dl className="dose-facts">
                    {l.densite && (
                      <div>
                        <dt>Densité</dt>
                        <dd>{l.densite}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Dose</dt>
                      <dd>{l.dose}</dd>
                    </div>
                    <div>
                      <dt>Semis</dt>
                      <dd>{l.fenetre}</dd>
                    </div>
                  </dl>
                  <p className="dose-note">{d.note}</p>
                  <details className="dose-source">
                    <summary>Source : {l.sourceCourte}</summary>
                    <p>{l.source}</p>
                  </details>
                </div>
              );
            })}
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
              <span className={`gain-pill ${itinerary.harvestCompatibility.status === "Échelonnée" ? "tone-mid" : "tone-high"}`}>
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
