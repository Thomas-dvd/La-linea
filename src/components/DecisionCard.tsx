/**
 * Page « Ma recommandation » de la version agriculteur : verdict sur l'association retenue, gain
 * attendu, alternatives et export du rapport.
 */
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Droplets,
  FileDown,
  Landmark,
  Loader2,
  MessageSquareText,
  ShoppingBag,
  Sprout,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { aidesCulturesMixtes, decision, economie, resilience, type Verdict } from "../lib/decision";
import { ficheAssociation, monthsLabel } from "../lib/implantation";
import { askAssistant } from "./Assistant";
import "./DecisionCard.css";
import { profilApproche } from "../lib/profilStable";
import { nombreFr, signeFr } from "../lib/format";
import { seul } from "../lib/secheresse";

interface DecisionCardProps {
  assoc: AssociationRecommendation;
  alternatives: AssociationRecommendation[];
  profile: ParcelProfile | null;
  parcelHa: number;
  onChoose: (assoc: AssociationRecommendation) => void;
  onExport: () => void;
  exporting: boolean;
  exportReady: boolean;
  onMore: () => void;
}

const VERDICT: Record<Verdict, { label: string; className: string }> = {
  recommande: { label: "Conseillé", className: "is-ok" },
  tester: { label: "À tester sur une partie", className: "is-test" },
  deconseille: { label: "Peu adapté", className: "is-no" },
};

const eur = (n: number) => `${nombreFr(n, 0, "0")} €`;

/** Ligne de détail de l'aide PAC : conditions et code de déclaration éventuel. */
function libelleAide(montant: number, code: string | null | undefined): string {
  const declaration = code ? `déclaration ${code}` : "";
  if (montant > 0) return declaration ? `sous conditions · ${declaration}` : "sous conditions";
  return declaration || "pas d'aide couplée pour ce mélange";
}

export default function DecisionCard({
  assoc,
  alternatives,
  profile,
  parcelHa,
  onChoose,
  onExport,
  exporting,
  exportReady,
  onMore,
}: Readonly<DecisionCardProps>) {
  const eco = useMemo(() => economie(assoc, undefined, profile), [assoc, profile]);
  const res = useMemo(() => (profile ? resilience(profile, assoc) : null), [profile, assoc]);
  const dec = useMemo(() => decision(assoc, eco, res, parcelHa), [assoc, eco, res, parcelHa]);
  const aides = useMemo(() => aidesCulturesMixtes(assoc, parcelHa, undefined, false), [assoc, parcelHa]);
  const fiche = useMemo(() => ficheAssociation(assoc, parcelHa), [assoc, parcelHa]);
  const [coches, setCoches] = useState<Set<number>>(new Set());

  const verdict = VERDICT[dec.verdict];
  const seche = res?.annees.find((a) => a.annee === "tres_seche");
  // Arrondi d'abord : -0,3 €/ha s'affiche « +0 € », pas « −0 € »
  const gainPositif = Math.round(eco.gainHa) >= 0;

  const toggle = (i: number) =>
    setCoches((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div className="dc">
      {/* Choix entre les trois meilleures associations */}
      {alternatives.length > 1 && (
        <div className="dc-choices" role="tablist" aria-label="Associations proposées">
          {alternatives.map((a, i) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={a.id === assoc.id}
              className={`dc-choice ${a.id === assoc.id ? "is-active" : ""}`}
              onClick={() => onChoose(a)}
              title={a.name}
            >
              <span className="dc-choice-rank">{i === 0 ? "Meilleur choix" : `Choix ${i + 1}`}</span>
              <span className="dc-choice-name">{a.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Verdict */}
      <section className={`dc-hero ${verdict.className}`}>
        <span className="dc-badge">
          {dec.verdict === "recommande" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          {verdict.label}
        </span>
        <h2 className="dc-title">{dec.titre}</h2>
        <p className="dc-assoc">
          <Sprout size={16} />
          {assoc.name}
        </p>
        <p className="dc-phrase">{dec.phrase}</p>
      </section>

      {/* Trois chiffres */}
      <section className="dc-kpis" aria-label="Chiffres clés">
        <div className="dc-kpi">
          <span className="dc-kpi-icon">{gainPositif ? <TrendingUp size={16} /> : <TrendingDown size={16} />}</span>
          <small>Écart de marge estimé</small>
          <strong className={gainPositif ? "" : "is-neg"}>
            {eco.nonChiffre ? "n.d." : (
              <>
                {gainPositif ? "+" : "−"}
                {eur(Math.abs(eco.gainHa))}
                <em> /ha</em>
              </>
            )}
          </strong>
          <span>
            {eco.nonChiffre ? (
              "pas de référence économique fiable pour ces légumes"
            ) : (
              <>
                soit {signeFr(eco.gainHa * parcelHa)}
                {eur(Math.abs(eco.gainHa * parcelHa))} par an sur ce champ, face à la culture seule (prix et année de référence)
              </>
            )}
          </span>
          {profilApproche(profile) && (
          <small className="note-approche">Estimation sur données approchées : un service de données n'a pas répondu.</small>
        )}
        </div>
        <div className="dc-kpi">
          <span className="dc-kpi-icon">
            <Landmark size={16} />
          </span>
          <small>Aide PAC possible</small>
          <strong>{aides.eur > 0 ? eur(aides.eur) : "Aucune"}<em>{aides.eur > 0 ? " /an" : ""}</em></strong>
          <span>
            {libelleAide(aides.eur, aides.code)}
          </span>
        </div>
        <div className="dc-kpi">
          <span className="dc-kpi-icon">
            <Droplets size={16} />
          </span>
          <small>Si l'année est très sèche</small>
          <strong>{seche ? `${seche.mixte}` : "n.d."}<em>{seche ? " récolte simulée (indice)" : ""}</em></strong>
          <span>
            {seche && res
              ? `contre ${seche.mono} pour ${res.reference.nom.toLowerCase()} ${seul(res.reference.nom)} (base 100 = ${res.reference.nom.toLowerCase()} ${seul(res.reference.nom)} en année normale)`
              : "en attente du climat de la parcelle"}
          </span>
        </div>
      </section>

      {/* Ce qu'il faut commander */}
      <section className="dc-block">
        <header className="dc-block-head">
          <ShoppingBag size={16} />
          <h3>Ce qu'il faut commander</h3>
          {fiche.totalKg > 0 && <span className="dc-block-meta">{Math.round(fiche.totalKg).toLocaleString("fr-FR")} kg au total</span>}
        </header>
        <ul className="dc-order">
          {fiche.rows.map((r) => (
            <li key={r.id}>
              <span className="dc-dot" style={{ background: r.color }} aria-hidden="true" />
              <span className="dc-order-name">
                <strong>{r.name}</strong>
                <small>semis : {monthsLabel(r.semis)}</small>
              </span>
              <span className="dc-order-dose">{r.dose}</span>
              <span className="dc-order-qty">{r.quantite}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Pour et vigilance */}
      <section className="dc-two">
        <div className="dc-block">
          <header className="dc-block-head">
            <CheckCircle2 size={16} />
            <h3>Les bonnes raisons</h3>
          </header>
          <ul className="dc-list is-pour">
            {dec.pour.slice(0, 4).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
        <div className="dc-block">
          <header className="dc-block-head">
            <AlertTriangle size={16} />
            <h3>À surveiller</h3>
          </header>
          <ul className="dc-list is-vigil">
            {dec.vigilance.slice(0, 4).map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Questions à vérifier */}
      {dec.questions.length > 0 && (
        <section className="dc-block">
          <header className="dc-block-head">
            <Check size={16} />
            <h3>Avant de vous lancer, vérifiez</h3>
            <span className="dc-block-meta">
              {coches.size} sur {dec.questions.length}
            </span>
          </header>
          <ul className="dc-checks">
            {dec.questions.map((q, i) => (
              <li key={q.question}>
                <button
                  type="button"
                  className={`dc-check ${coches.has(i) ? "is-done" : ""}`}
                  onClick={() => toggle(i)}
                  aria-pressed={coches.has(i)}
                >
                  <span className="dc-check-box">{coches.has(i) && <Check size={13} />}</span>
                  <span>
                    <strong>{q.question}</strong>
                    <small>{q.aide}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Actions */}
      <section className="dc-actions">
        <button type="button" className="dc-btn-main" onClick={onExport} disabled={!exportReady || exporting}>
          {exporting ? <Loader2 size={18} className="spin" /> : <FileDown size={18} />}
          {exporting ? "Préparation de votre plan…" : "Télécharger mon plan (PDF)"}
        </button>
        <button
          type="button"
          className="dc-btn"
          onClick={() => askAssistant(`Explique-moi simplement pourquoi ${assoc.name} sur mon champ.`)}
        >
          <MessageSquareText size={16} />
          Poser une question
        </button>
        <button type="button" className="dc-btn" onClick={onMore}>
          Voir le détail
        </button>
      </section>

      <p className="dc-note">
        Estimations TERRA à partir des données publiques de votre parcelle (sol, climat, rendements Agreste, notices
        telepac 2025). À confirmer avec votre conseiller ou votre coopérative.
      </p>
    </div>
  );
}
