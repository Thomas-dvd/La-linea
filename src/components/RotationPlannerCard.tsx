/**
 * Page « Rotation » : enchaînement d'associations sur 3 à 5 ans proposé par le moteur.
 */
import { useState } from "react";
import { nombreFr } from "../lib/format";
import { AlertTriangle, CheckCircle2, Repeat, ShieldCheck, Sprout } from "lucide-react";
import {
  buildMultiYearRotation,
  type ParcelProfile,
  type RecommendationResult,
} from "../../Recommendation";

interface RotationPlannerCardProps {
  profile: ParcelProfile;
  result: RecommendationResult;
}

export default function RotationPlannerCard({ profile, result }: Readonly<RotationPlannerCardProps>) {
  const [horizon, setHorizon] = useState<3 | 4 | 5>(4);
  const plan = buildMultiYearRotation(profile, result, horizon);

  return (
    <section className="block-card rotation-card" aria-label="Planificateur de rotation pluriannuelle">
      <div className="rot-head">
        <div>
          <h2 className="reco-title">
            <Repeat size={17} className="comp-title-icon" />
            Rotation pluriannuelle ({horizon} ans)
          </h2>
          <p className="reco-sub">
            Enchaînement d'associations proposé pour couper les maladies, casser les adventices et respecter la BCAE 7
          </p>
        </div>

        <div className="horizon-switch" role="group" aria-label="Durée de la rotation">
          {([3, 4, 5] as const).map((yr) => (
            <button
              key={yr}
              type="button"
              className={`horizon-btn ${horizon === yr ? "is-active" : ""}`}
              onClick={() => setHorizon(yr)}
            >
              {yr} ans
            </button>
          ))}
        </div>
      </div>

      <div className={`bcae7-banner ${plan.bcae7GlobalCompliant ? "is-ok" : "is-warn"}`}>
        <div className="bcae7-top">
          <div className="bcae7-status">
            {plan.bcae7GlobalCompliant ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <strong>
              {plan.bcae7GlobalCompliant ? "Rotation conforme BCAE 7" : "Attention BCAE 7"}
            </strong>
          </div>
          <div className="bcae7-scores">
            <span className="tag">
              <ShieldCheck size={13} />
              Coupure maladies {plan.sanitaryBreakScore}/100
            </span>
            <span className="tag">
              <Sprout size={13} />
              Coupure adventices {plan.weedBreakScore}/100
            </span>
          </div>
        </div>
        <p className="bcae7-desc">{plan.bcae7Summary}</p>
      </div>

      <div className="rot-timeline">
        {plan.steps.map((step) => (
          <article key={step.yearIndex} className="rot-step">
            <div className="rot-year-col">
              <span className="rot-year-badge">An {step.yearIndex}</span>
              <span className="rot-campaign">{step.campaignLabel}</span>
            </div>

            <div className="rot-body">
              <div className="rot-step-head">
                <strong>{step.association.name}</strong>
                <div className="rot-badges">
                  <span className="tag">{step.seasonType}</span>
                  <span className="tag">
                    LER {nombreFr(step.association.estimated_ler.min, 2)}–{nombreFr(step.association.estimated_ler.max, 2)}
                  </span>
                  <span className="score-pill">{step.association.score}/100</span>
                </div>
              </div>

              <div className="rot-families">
                Familles : {step.families.join(" + ")}
              </div>

              <div className="rot-notes">
                <p>
                  <strong>Sanitaire :</strong> {step.diseaseBreakNote}
                </p>
                <p>
                  <strong>Adventices :</strong> {step.weedBreakNote}
                </p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
