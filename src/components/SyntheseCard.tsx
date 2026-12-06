import { useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  CloudSun,
  Download,
  Droplets,
  Landmark,
  Layers3,
  Leaf,
  Package,
  Sun,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { ANNEES, aidesCulturesMixtes, decision, economie, resilience, type Annee } from "../lib/decision";
import { implantation, monthsLabel } from "../lib/implantation";
import { planSpec, type UnifiedRecommendation } from "../lib/plan3d";
import { stripAreas } from "../lib/strips";
import { eur, fmt } from "../lib/geo";
import { askAssistant } from "./Assistant";
import "./SyntheseCard.css";

interface SyntheseCardProps {
  assoc: AssociationRecommendation;
  profile: ParcelProfile | null;
  parcelHa: number;
  /** Plan dessiné sur la carte, pour mesurer la surface réelle de chaque bande */
  plan?: FeatureCollection | null;
  onVoirPlan?: () => void;
  onDownloadPdf?: () => void;
}

const ANNEE_ICONS: Record<Annee, typeof Sun> = { normale: CloudSun, seche: Sun, tres_seche: Droplets };

export default function SyntheseCard({ assoc, profile, parcelHa, plan, onVoirPlan, onDownloadPdf }: SyntheseCardProps) {
  const choice: UnifiedRecommendation = useMemo(() => ({ kind: "mixte", score: assoc.score, item: assoc }), [assoc]);
  const eco = useMemo(() => economie(assoc, undefined, profile), [assoc, profile]);
  const aides = useMemo(() => aidesCulturesMixtes(assoc, parcelHa), [assoc, parcelHa]);
  const res = useMemo(() => (profile ? resilience(profile, assoc) : null), [profile, assoc]);
  const dec = useMemo(() => decision(assoc, eco, res, parcelHa), [assoc, eco, res, parcelHa]);
  const fiche = useMemo(() => {
    const spec = planSpec(choice);
    const mixed = spec.members.every((m) => m.defaultWidthM === 0);
    const areas = mixed
      ? {}
      : plan?.features.length
        ? stripAreas(plan as Parameters<typeof stripAreas>[0])
        : Object.fromEntries(spec.members.map((m) => [m.name, parcelHa / spec.members.length]));
    return implantation(choice, spec, mixed, areas, parcelHa);
  }, [choice, parcelHa, plan]);

  const [annee, setAnnee] = useState<Annee>("tres_seche");
  const [reponses, setReponses] = useState<Record<number, boolean | undefined>>({});

  const gainAn = eco.gainHa * parcelHa;
  const an = res?.annees.find((a) => a.annee === annee);
  const normale = res?.annees.find((a) => a.annee === "normale");
  const maxBar = Math.max(100, ...(res?.annees.flatMap((a) => [a.mono, a.mixte]) ?? [100]));
  const pretes = dec.questions.filter((_, i) => reponses[i] !== undefined).length;

  return (
    <section className="block-card syn-card" aria-label="Synthèse de la décision">
      {/* Verdict */}
      <div className={`syn-verdict is-${dec.verdict}`}>
        <div className="syn-verdict-icon">
          {dec.verdict === "recommande" ? <ThumbsUp size={22} /> : dec.verdict === "tester" ? <CircleHelp size={22} /> : <AlertTriangle size={22} />}
        </div>
        <div>
          <small>Synthèse pour cette parcelle · {fmt(parcelHa, 2)} ha</small>
          <h2>{dec.titre}</h2>
          <p>{dec.phrase}</p>
        </div>
      </div>

      {/* Chiffres clés */}
      <div className="syn-kpis">
        <div className="syn-kpi">
          <TrendingUp size={16} />
          <small>Marge en plus</small>
          <strong className={gainAn >= 0 ? "is-pos" : "is-neg"}>
            {gainAn >= 0 ? "+" : ""}
            {eur(gainAn)}/an
          </strong>
          <span>
            {eco.gainHa >= 0 ? "+" : ""}
            {fmt(eco.gainHa)} €/ha · marge {fmt(eco.margeMixteHa)} €/ha contre {fmt(eco.margeActuelleHa)}
          </span>
        </div>
        <div className="syn-kpi">
          <Landmark size={16} />
          <small>Aides culture mixte</small>
          <strong>{aides.eur > 0 ? `${eur(aides.eur)}/an` : `${aides.points} pt${aides.points > 1 ? "s" : ""}`}</strong>
          <span>
            {aides.code ? `Code telepac ${aides.code} · ` : ""}
            {aides.points} point{aides.points > 1 ? "s" : ""} d'écorégime
          </span>
        </div>
        <div className="syn-kpi">
          <Leaf size={16} />
          <small>Azote minéral évité</small>
          <strong>{fmt(eco.azoteEviteKgHa * parcelHa)} kg</strong>
          <span>≈ {fmt((eco.co2eEviteKgHa * parcelHa) / 1000, 1)} t CO₂e évitées par an</span>
        </div>
        <div className="syn-kpi">
          <Package size={16} />
          <small>Semences à commander</small>
          <strong>{fiche.totalKg > 0 ? `${fmt(fiche.totalKg)} kg` : "—"}</strong>
          <span>Semis : {monthsLabel(fiche.fenetreSemis)}</span>
        </div>
      </div>

      {/* Simulateur d'année */}
      <div className="syn-block">
        <h3 className="syn-title">
          <Droplets size={16} />
          Et si l'année est sèche ?
        </h3>
        {!res || !an || !normale ? (
          <p className="syn-muted">Simulation disponible dès que le climat mensuel de la parcelle est chargé.</p>
        ) : (
          <>
            <div className="syn-seg" role="radiogroup" aria-label="Type d'année">
              {ANNEES.map((a) => {
                const Icon = ANNEE_ICONS[a.id];
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={annee === a.id}
                    className={annee === a.id ? "active" : ""}
                    onClick={() => setAnnee(a.id)}
                  >
                    <Icon size={14} />
                    <span>{a.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="syn-muted">{ANNEES.find((a) => a.id === annee)?.detail}. Rendement relatif, 100 = {res.reference.nom.toLowerCase()} seul en année normale.</p>

            <div className="syn-bars">
              <div className="syn-bar-row">
                <span className="syn-bar-label">{res.reference.nom} seul</span>
                <div className="syn-bar-track">
                  <div className="syn-bar is-mono" style={{ width: `${(an.mono / maxBar) * 100}%` }}>
                    {an.mono}
                  </div>
                </div>
                <span className="syn-bar-loss">{an.annee === "normale" ? "" : `−${100 - Math.round((an.mono / normale.mono) * 100)} %`}</span>
              </div>
              <div className="syn-bar-row">
                <span className="syn-bar-label">Culture mixte</span>
                <div className="syn-bar-track">
                  <div className="syn-bar is-mixte" style={{ width: `${(an.mixte / maxBar) * 100}%` }}>
                    {an.mixte}
                  </div>
                </div>
                <span className="syn-bar-loss">{an.annee === "normale" ? "" : `−${100 - Math.round((an.mixte / normale.mixte) * 100)} %`}</span>
              </div>
            </div>

            <div className="syn-species">
              {an.especes.map((e) => (
                <span key={e.id}>
                  {e.nom} <b>{e.maintien} %</b>
                </span>
              ))}
            </div>
            <p className="syn-conclusion">
              {an.annee === "normale"
                ? `En année normale, l'association produit ${an.mixte - an.mono} points de plus que ${res.reference.nom.toLowerCase()} seul sur la même surface.`
                : `En ${ANNEES.find((a) => a.id === annee)?.label.toLowerCase()}, la culture mixte garde ${an.mixte} contre ${an.mono} pour ${res.reference.nom.toLowerCase()} seul : les espèces qui tiennent mieux compensent les autres.`}
            </p>
          </>
        )}
      </div>

      {/* Aide à la décision */}
      <div className="syn-two">
        <div className="syn-block">
          <h3 className="syn-title">
            <CheckCircle2 size={16} />
            Ce qui joue pour
          </h3>
          <ul className="syn-list is-pour">
            {dec.pour.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
        <div className="syn-block">
          <h3 className="syn-title">
            <AlertTriangle size={16} />
            Points de vigilance
          </h3>
          {dec.vigilance.length ? (
            <ul className="syn-list is-vigilance">
              {dec.vigilance.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : (
            <p className="syn-muted">Aucun point bloquant relevé sur cette parcelle.</p>
          )}
        </div>
      </div>

      <div className="syn-block">
        <h3 className="syn-title">
          <CircleHelp size={16} />
          Avant de vous lancer · {pretes}/{dec.questions.length}
        </h3>
        <div className="syn-questions">
          {dec.questions.map((q, i) => (
            <div key={q.question} className={`syn-q${reponses[i] === false ? " is-non" : reponses[i] ? " is-oui" : ""}`}>
              <div className="syn-q-head">
                <span>{q.question}</span>
                <div className="syn-q-btns">
                  <button type="button" className={reponses[i] === true ? "active" : ""} onClick={() => setReponses((r) => ({ ...r, [i]: true }))}>
                    Oui
                  </button>
                  <button type="button" className={reponses[i] === false ? "active" : ""} onClick={() => setReponses((r) => ({ ...r, [i]: false }))}>
                    Non
                  </button>
                </div>
              </div>
              {reponses[i] === false && (
                <p>
                  {q.aide}{" "}
                  <button type="button" className="syn-ask" onClick={() => askAssistant(`Je réponds non à : « ${q.question} ». Que me conseillez-vous pour ce champ ?`)}>
                    Demander à l'assistant
                  </button>
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="syn-actions">
        {onVoirPlan && (
          <button type="button" className="syn-btn" onClick={onVoirPlan}>
            <Layers3 size={15} />
            Voir le plan 3D et la fiche de semis
          </button>
        )}
        {onDownloadPdf && (
          <button type="button" className="syn-btn is-primary" onClick={onDownloadPdf}>
            <Download size={15} />
            Télécharger le rapport
          </button>
        )}
      </div>

      <p className="syn-note">
        Même calcul que le Comparatif : marge de la culture mixte {eco.zone ? `(${eco.zone}, rendements et cours de référence) ` : ""}
        comparée à une marge actuelle de {fmt(eco.margeActuelleHa)} €/ha. Azote de référence 160 kg N/ha, 5,6 kg CO₂e par kg d'azote
        minéral évité. Sécheresse simulée avec le bilan hydrique FAO-56 de la parcelle. Estimations à confirmer avec
        votre conseiller et sur telepac.
      </p>
    </section>
  );
}
