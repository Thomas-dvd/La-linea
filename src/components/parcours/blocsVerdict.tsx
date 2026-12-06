/**
 * Blocs de l'étape « Verdict » du parcours, communs à toutes les interfaces : gain par hectare,
 * arguments pour, points à savoir avant, question du débouché et autres mélanges possibles.
 */
import type { AssociationRecommendation } from "../../../Recommendation";
import type { Verdict } from "../../lib/decision";
import { moisLabel } from "../../lib/suivi";
import { seul } from "../../lib/secheresse";
import { euros, nf } from "./outils";

export type Debouche = "oui" | "nsp" | "non";

/** Début du titre du verdict : couvert, culture conseillée, à tester ou peu adaptée. */
export function titreDuVerdict(couvert: boolean, verdict: Verdict): string {
  if (couvert) return "Semez un couvert :";
  if (verdict === "recommande") return "Semez";
  if (verdict === "tester") return "Essayez sur une bande :";
  return "Plutôt pas ici :";
}

/** Gain du mélange par hectare et sur le champ, ou mention « non chiffrée » faute de référence. */
export function BlocGain({
  nonChiffre,
  gainHa,
  parcelHa,
  refBas,
  approche,
}: Readonly<{ nonChiffre?: boolean; gainHa: number; parcelHa: number; refBas: string; approche?: boolean }>) {
  if (nonChiffre)
    return (
      <div className="pc-gain">
        <span>Marge non chiffrée : aucune référence économique fiable pour ces légumes en plein champ.</span>
      </div>
    );
  return (
    <div className="pc-gain">
      <strong className={gainHa >= 0 ? "" : "is-neg"}>{euros(gainHa)}</strong>
      <span>
        de marge estimée par hectare et par an, par rapport à {refBas} {seul(refBas)} (prix et année de référence).
        <br />
        Soit environ <b>{euros(gainHa * parcelHa)}</b> sur ce champ, tri des graines compris.
        {approche && (
          <small className="note-approche">Estimation sur données approchées : un service de données n'a pas répondu.</small>
        )}
      </span>
    </div>
  );
}

/** Ce qui joue en faveur du mélange (trois arguments au plus, plus la surface équivalente LER). */
export function BlocPour({ verdict, pour, lerMoyen }: Readonly<{ verdict: Verdict; pour: string[]; lerMoyen: number }>) {
  return (
    <div className="pc-card">
      <h3>{verdict === "recommande" ? "Pourquoi ça marche ici" : "Ce qui joue en sa faveur"}</h3>
      <ul className="pc-list">
        {pour.slice(0, 3).map((p) => (
          <li key={p}>{p}</li>
        ))}
        {lerMoyen > 1.02 && (
          <li>Surface équivalente estimée (LER) : 1 ha en mélange produirait autant que {nf(lerMoyen, 2)} ha des mêmes cultures semées séparément (LER du catalogue, mesuré ou estimé selon l'association).</li>
        )}
      </ul>
    </div>
  );
}

/** Points de vigilance et date limite pour décider et commander les semences. */
export function BlocAvant({
  vigilance,
  premierSemis,
  moisDecision,
}: Readonly<{ vigilance: string[]; premierSemis: number; moisDecision: number | null }>) {
  return (
    <div className="pc-card">
      <h3>À savoir avant</h3>
      <ul className="pc-list pc-list-warn">
        {vigilance.slice(0, 2).map((v) => (
          <li key={v}>{v}</li>
        ))}
        {moisDecision && (
          <li>
            Semis en {moisLabel([premierSemis])} : décidez et commandez les semences d'ici{" "}
            <b>{moisLabel([moisDecision])}</b>.
          </li>
        )}
      </ul>
    </div>
  );
}

const CHOIX_DEBOUCHE = [
  ["oui", "Oui"],
  ["nsp", "Je ne sais pas"],
  ["non", "Non"],
] as const;

const REPONSE_DEBOUCHE: Record<Debouche, string> = {
  oui: "Parfait : demandez-lui le prix du mélange trié et la date de livraison, puis lancez-vous.",
  nsp: "Posez la question avant de commander les semences : c'est le premier frein des cultures mixtes. La question est sur votre fiche.",
  non: "Sans collecte, gardez le mélange pour vos animaux, faites-le trier à façon, ou choisissez un mélange en bandes que l'on récolte séparément.",
};

/** Question du débouché : la coopérative collecte-t-elle le mélange, et le conseil qui en découle. */
export function BlocDebouche({
  debouche,
  onDebouche,
}: Readonly<{ debouche: Debouche | null; onDebouche: (d: Debouche) => void }>) {
  return (
    <div className="pc-card pc-ask">
      <h3>Votre coopérative collecte-t-elle ce mélange&nbsp;?</h3>
      <div className="pc-choice" role="group" aria-label="Débouché du mélange">
        {CHOIX_DEBOUCHE.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={debouche === v} onClick={() => onDebouche(v)}>
            {l}
          </button>
        ))}
      </div>
      {debouche && (
        <p className="pc-answer" role="status">
          {REPONSE_DEBOUCHE[debouche]}
        </p>
      )}
    </div>
  );
}

/** Autres mélanges proposés, sauf celui affiché. */
export function BlocAlternatives({
  alternatives,
  assocId,
  onChoose,
}: Readonly<{ alternatives: AssociationRecommendation[]; assocId: string; onChoose: (a: AssociationRecommendation) => void }>) {
  return (
    <p className="pc-alts">
      Autres mélanges possibles :{" "}
      {alternatives
        .filter((a) => a.id !== assocId)
        .map((a) => (
          <button key={a.id} type="button" onClick={() => onChoose(a)}>
            {a.name}
          </button>
        ))}
    </p>
  );
}
