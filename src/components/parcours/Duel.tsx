/**
 * Étape « Duel » du parcours : la culture seule contre le mélange, euro par euro,
 * avec le prix, le type d'année et l'aide PAC réglables.
 */
import { useState } from "react";
import type { AssociationRecommendation } from "../../../Recommendation";
import type { estimateAssociationEconomics } from "../../../Recommendation/economics";
import type { Annee, resilience } from "../../lib/decision";
import { seul } from "../../lib/secheresse";
import { Compteur, nf } from "./outils";

const ANNEES_DUEL: { id: Annee; label: string }[] = [
  { id: "normale", label: "Normale" },
  { id: "seche", label: "Sèche" },
  { id: "tres_seche", label: "Très sèche" },
];

/* ------------------------------------------------------------------ */
/* Le duel : la culture seule contre le mélange, euro par euro          */
/* ------------------------------------------------------------------ */

/** Début de phrase du verdict selon le type d'année choisi. */
const EN_ANNEE: Record<Annee, string> = {
  normale: "En année normale",
  seche: "En année sèche",
  tres_seche: "En année très sèche",
};

export default function Duel({
  titre = true,
  assoc,
  econ,
  res,
  reference,
  refId,
  parcelHa,
  aidesEur,
  couvert,
  margeSeuleHa,
}: Readonly<{
  titre?: boolean;
  assoc: AssociationRecommendation;
  econ: ReturnType<typeof estimateAssociationEconomics> | null;
  res: ReturnType<typeof resilience>;
  reference: string;
  refId: string;
  parcelHa: number;
  aidesEur: number;
  couvert: boolean;
  /** Marge de la culture seule, la même que celle du verdict */
  margeSeuleHa: number;
}>) {
  const refBreak = econ?.speciesBreakdown.find((b) => b.speciesId === refId) ?? econ?.speciesBreakdown[0];
  const prix0 = refBreak?.priceEurPerT ?? 200;
  const [prix, setPrix] = useState(Math.round(prix0));
  const [annee, setAnnee] = useState<Annee>("normale");
  // L'aide n'est pas dans le gain du verdict : elle s'ajoute à la demande, pour que les deux chiffres concordent
  const [avecAide, setAvecAide] = useState(false);

  if (couvert || !econ || !refBreak)
    return (
      <section className="pc-sec">
        {titre && <h2 className="pc-h1">Le duel</h2>}
        <p className="pc-muted">
          {couvert
            ? "Un couvert ne se vend pas : il se juge sur le sol et la culture suivante, pas sur la marge."
            : "Le duel s'affiche dès que les données de la parcelle sont chargées."}
        </p>
      </section>
    );

  // Base : même calcul que le verdict (marge de la culture seule = repère TERRA, marge du mélange = moteur)
  const k = prix0 > 0 ? prix / prix0 : 1;
  const ligne = (a: Annee) => res?.annees.find((x) => x.annee === a);
  const normale = ligne("normale");
  const courante = ligne(annee);
  const fMono = normale && courante && normale.mono > 0 ? courante.mono / normale.mono : 1;
  const fMixte = normale && courante && normale.mixte > 0 ? courante.mixte / normale.mixte : 1;

  const ventePure0 = (refBreak.pureYieldQha / 10) * prix0;
  const chargesPure = Math.max(0, ventePure0 - margeSeuleHa);
  const ventePure = ventePure0 * k * fMono;
  // marge de référence du verdict, déplacée de l'écart de vente : à prix et année de base, même gain qu'au verdict
  const margePure = margeSeuleHa + (ventePure - ventePure0);

  const venteRefMix = econ.speciesBreakdown.find((b) => b.speciesId === refBreak.speciesId)?.revenueEurHa ?? 0;
  const venteMix = (venteRefMix * k + (econ.grossRevenueEurHa - venteRefMix)) * fMixte;
  const chargesMix = econ.grossRevenueEurHa - econ.grossMarginEurHa;
  const margeMix = venteMix - chargesMix;
  const aideHa = avecAide && parcelHa > 0 ? aidesEur / parcelHa : 0;

  const totPure = margePure * parcelHa;
  const totMix = (margeMix + aideHa) * parcelHa;
  const ecart = totMix - totPure;
  const gagne = ecart >= 0;

  return (
    <section className="pc-sec pc-sec-duel" aria-label="Le duel">
      {titre && (
        <>
          <span className="pc-kicker">Le duel</span>
          <h2 className="pc-h1">
            {reference} {seul(reference)} <span className="pc-vs">contre</span> <em>{assoc.name}</em>
          </h2>
        </>
      )}

      <div className={`pc-winner ${gagne ? "is-mix" : "is-pure"}`} role="status">
        {gagne ? (
          <>
            {EN_ANNEE[annee]}, le
            mélange rapporterait environ <strong>{nf(ecart)} €</strong> de plus sur ce champ (estimation).
          </>
        ) : (
          <>
            {EN_ANNEE[annee]},{" "}
            {reference.toLowerCase()} {seul(reference)} reste devant d'environ <strong>{nf(Math.abs(ecart))} €</strong> sur ce champ (estimation).
          </>
        )}
      </div>

      <div className="pc-controls">
        <label className="pc-slider">
          <span>
            Prix : {reference.toLowerCase()} <b>{nf(prix)} €/t</b>
          </span>
          <input
            type="range"
            min={Math.round(prix0 * 0.6)}
            max={Math.round(prix0 * 1.5)}
            step={5}
            value={prix}
            onChange={(e) => setPrix(Number(e.target.value))}
          />
        </label>
        <div className="pc-years" role="radiogroup" aria-label="Type d'année">
          <span>L'année</span>
          <div>
            {ANNEES_DUEL.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={annee === a.id}
                disabled={!res}
                onClick={() => setAnnee(a.id)}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>
        {aidesEur > 0 && (
          <label className="pc-check">
            <input type="checkbox" checked={avecAide} onChange={(e) => setAvecAide(e.target.checked)} />
            Compter l'aide PAC du mélange ({nf(aidesEur)} €/an, sous conditions)
          </label>
        )}
      </div>

      <table className="pc-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Poste</span>
            </th>
            <th scope="col">{reference} {seul(reference)}</th>
            <th scope="col" className="is-mix">
              Mélange
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Récolte vendue (estimée)</th>
            <td>{nf(ventePure)} €/ha</td>
            <td className="is-mix">{nf(venteMix)} €/ha</td>
          </tr>
          <tr>
            <th scope="row">
              Charges
              <small>semences, engrais, traitements{econ.costs.sortingEurHa > 0 ? ", tri" : ""}</small>
            </th>
            <td>−{nf(chargesPure)} €/ha</td>
            <td className="is-mix">−{nf(chargesMix)} €/ha</td>
          </tr>
          {econ.costs.sortingEurHa > 0 && (
            <tr className="pc-sub">
              <th scope="row">dont tri des graines</th>
              <td>0 €/ha</td>
              <td className="is-mix">−{nf(econ.costs.sortingEurHa)} €/ha</td>
            </tr>
          )}
          {aideHa > 0 && (
            <tr>
              <th scope="row">Aide PAC</th>
              <td>0 €/ha</td>
              <td className="is-mix">+{nf(aideHa)} €/ha</td>
            </tr>
          )}
          <tr className="pc-total">
            <th scope="row">Marge brute sur tout le champ, par an</th>
            <td>
              <Compteur valeur={totPure} suffixe=" €" />
            </td>
            <td className="is-mix">
              <Compteur valeur={totMix} suffixe=" €" />
            </td>
          </tr>
        </tbody>
      </table>
      <p className="pc-muted">
        Marge brute estimée sur {nf(parcelHa, 2)} ha, d'après les rendements de votre région (Agreste) et le climat de la parcelle ; vos résultats dépendront de votre conduite et de l'année. Bougez le prix
        ou l'année : les deux colonnes se recalculent.
      </p>
    </section>
  );
}

