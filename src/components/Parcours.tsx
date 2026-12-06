import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Printer } from "lucide-react";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { estimateAssociationEconomics } from "../../Recommendation/economics";
import {
  AZOTE_REF_KG_HA,
  HYPOTHESES_DEFAUT,
  aidesCulturesMixtes,
  decision,
  economie,
  resilience,
  type Annee,
  type Verdict,
} from "../lib/decision";
import { estCouvert, ficheAssociation } from "../lib/implantation";
import { etapesSaison, moisLabel } from "../lib/suivi";
import "./Parcours.css";

/** V5 : un seul parcours, une question à la fois. Verdict, puis le champ, le duel, la fiche et la saison. */
export type EtapeParcours = "verdict" | "champ" | "duel" | "fiche" | "saison";

const ETAPES: { id: EtapeParcours; label: string }[] = [
  { id: "verdict", label: "Verdict" },
  { id: "champ", label: "Mon champ" },
  { id: "duel", label: "Duel" },
  { id: "fiche", label: "Fiche" },
  { id: "saison", label: "Saison" },
];

const MOIS_COURT: Record<string, string> = {
  "janv": "janvier", "févr": "février", "mars": "mars", "avr": "avril", "mai": "mai", "juin": "juin",
  "juil": "juillet", "août": "août", "sept": "septembre", "oct": "octobre", "nov": "novembre", "déc": "décembre",
};

/** Avertissements du moteur en mots de tous les jours, sans doublon */
function enClair(alertes: string[]): string[] {
  const vus = new Set<string>();
  const out: string[] = [];
  for (const a of alertes) {
    const eau = a.match(/^Déficit hydrique[^:(]*[:(]\s*(\d+)\s*mm(?:\s*\(pic\s+([\p{L}]+)\.?\))?/u);
    const texte = eau
      ? `Il manque environ ${eau[1]} mm d'eau en été${eau[2] ? `, surtout en ${MOIS_COURT[eau[2].toLowerCase()] ?? eau[2]}` : ""} : un semis précoce ou l'irrigation limite la casse.`
      : a.replace(/\s*\(score[^)]*\)/i, "");
    const cle = eau ? "eau" : texte.slice(0, 40);
    if (vus.has(cle)) continue;
    vus.add(cle);
    out.push(texte);
  }
  return out;
}

const NIVEAU: Record<Verdict, { label: string; phrase: string }> = {
  recommande: { label: "Conseillé", phrase: "adapté à votre sol et à votre climat" },
  tester: { label: "À tester", phrase: "à essayer d'abord sur une partie du champ" },
  deconseille: { label: "Peu adapté", phrase: "le sol ou le climat le limitent ici" },
};

const ANNEES_DUEL: { id: Annee; label: string }[] = [
  { id: "normale", label: "Normale" },
  { id: "seche", label: "Sèche" },
  { id: "tres_seche", label: "Très sèche (type 2022)" },
];

const nf = (n: number, d = 0) => (Number.isFinite(n) ? n : 0).toLocaleString("fr-FR", { maximumFractionDigits: d });
const signe = (n: number) => (n >= 0 ? "+" : "−");
const euros = (n: number) => `${signe(n)}${nf(Math.abs(n))} €`;

/** Chiffre qui défile jusqu'à sa nouvelle valeur (et s'affiche tout de suite si l'utilisateur préfère moins d'animation) */
function Compteur({ valeur, suffixe = "", decimales = 0 }: { valeur: number; suffixe?: string; decimales?: number }) {
  const [affiche, setAffiche] = useState(valeur);
  const depart = useRef(valeur);
  useEffect(() => {
    const calme = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const de = depart.current;
    if (calme || de === valeur) {
      depart.current = valeur;
      setAffiche(valeur);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      const v = de + (valeur - de) * (1 - (1 - p) ** 3);
      depart.current = v;
      setAffiche(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [valeur]);
  return (
    <>
      {nf(affiche, decimales)}
      {suffixe}
    </>
  );
}

interface ParcoursProps {
  etape: EtapeParcours;
  onEtape: (e: EtapeParcours) => void;
  /** Sur mon champ : le mélange est dessiné (après) ou non (avant) */
  apres: boolean;
  onApres: (v: boolean) => void;
  assoc: AssociationRecommendation;
  alternatives: AssociationRecommendation[];
  profile: ParcelProfile | null;
  parcelHa: number;
  terresArablesHa: number;
  commune: string | null;
  parcelleId: string;
  onChoose: (a: AssociationRecommendation) => void;
  saison: ReactNode;
  suiviEnCours: boolean;
}

export default function Parcours({
  etape,
  onEtape,
  apres,
  onApres,
  assoc,
  alternatives,
  profile,
  parcelHa,
  terresArablesHa,
  commune,
  parcelleId,
  onChoose,
  saison,
  suiviEnCours,
}: ParcoursProps) {
  const eco = useMemo(() => economie(assoc, undefined, profile), [assoc, profile]);
  const res = useMemo(() => (profile ? resilience(profile, assoc) : null), [profile, assoc]);
  const dec = useMemo(() => decision(assoc, eco, res, parcelHa), [assoc, eco, res, parcelHa]);
  const aides = useMemo(() => aidesCulturesMixtes(assoc, parcelHa, terresArablesHa), [assoc, parcelHa, terresArablesHa]);
  const fiche = useMemo(() => ficheAssociation(assoc, parcelHa), [assoc, parcelHa]);
  const econ = useMemo(() => (profile ? estimateAssociationEconomics(assoc, profile, 1) : null), [assoc, profile]);
  const couvert = estCouvert(assoc);
  const reference = res?.reference.nom ?? assoc.species[0]?.common_name ?? "la culture seule";
  const refBas = reference.toLowerCase();
  const niveau = NIVEAU[dec.verdict];
  const lienDebouche = dec.questions.some((q) => q.question.includes("débouché"));
  const [debouche, setDebouche] = useState<"oui" | "nsp" | "non" | null>(null);

  // Quand décider : un mois avant le premier semis
  const premierSemis = fiche.rows.flatMap((r) => r.semis).sort((a, b) => a - b)[0];
  const moisDecision = premierSemis ? ((premierSemis - 2 + 12) % 12) + 1 : null;

  const idx = ETAPES.findIndex((e) => e.id === etape);
  const suivante = ETAPES[idx + 1];
  const precedente = ETAPES[idx - 1];
  const aller = (e: EtapeParcours) => {
    onEtape(e);
    requestAnimationFrame(() => document.querySelector(".s2-page")?.scrollTo({ top: 0, behavior: "smooth" }));
  };

  return (
    <div className="pc">
      <nav className="pc-steps" aria-label="Étapes">
        <ol>
          {ETAPES.map((e, i) => (
            <li key={e.id}>
              <button
                type="button"
                className={`${e.id === etape ? "is-on" : ""} ${i < idx ? "is-done" : ""}`}
                aria-current={e.id === etape ? "step" : undefined}
                onClick={() => aller(e.id)}
              >
                <span className="pc-step-n" aria-hidden="true">
                  {i < idx ? <Check size={12} /> : i + 1}
                </span>
                <span className="pc-step-l">{e.label}</span>
                {e.id === "saison" && suiviEnCours && <span className="pc-live" aria-label="suivi en cours" />}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {etape === "verdict" && (
        <section className="pc-sec" aria-labelledby="pc-verdict-titre">
          <span className="pc-kicker">
            Votre champ · {nf(parcelHa, 2)} ha{commune ? ` · ${commune}` : ""}
          </span>
          <h1 id="pc-verdict-titre" className="pc-h1">
            {couvert
              ? "Semez un couvert :"
              : dec.verdict === "recommande"
                ? "Semez"
                : dec.verdict === "tester"
                  ? "Essayez sur une bande :"
                  : "Plutôt pas ici :"}{" "}
            <em>{assoc.name}</em>
          </h1>
          <div className={`pc-verdict pc-verdict-${dec.verdict}`}>
            <span className="pc-badge">{niveau.label}</span>
            <span>{niveau.phrase}</span>
          </div>

          {!couvert && (
            <div className="pc-gain">
              <strong className={eco.gainHa >= 0 ? "" : "is-neg"}>{euros(eco.gainHa)}</strong>
              <span>
                par hectare et par an, par rapport à {refBas} seul.
                <br />
                Soit <b>{euros(eco.gainHa * parcelHa)}</b> sur ce champ, tri des graines compris.
              </span>
            </div>
          )}

          <div className="pc-grid">
            <div className="pc-card">
              <h2>{dec.verdict === "recommande" ? "Pourquoi ça marche ici" : "Ce qui joue en sa faveur"}</h2>
              <ul className="pc-list">
                {dec.pour.slice(0, 3).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {eco.lerMoyen > 1.02 && (
                  <li>
                    1 ha en mélange produit autant que {nf(eco.lerMoyen, 2)} ha des mêmes cultures semées séparément.
                  </li>
                )}
              </ul>
            </div>
            <div className="pc-card">
              <h2>À savoir avant</h2>
              <ul className="pc-list pc-list-warn">
                {enClair(dec.vigilance).slice(0, 2).map((v) => (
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
          </div>

          {lienDebouche && (
            <div className="pc-card pc-ask">
              <h2>Votre coopérative collecte-t-elle ce mélange&nbsp;?</h2>
              <div className="pc-choice" role="group" aria-label="Débouché du mélange">
                {(
                  [
                    ["oui", "Oui"],
                    ["nsp", "Je ne sais pas"],
                    ["non", "Non"],
                  ] as const
                ).map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={debouche === v} onClick={() => setDebouche(v)}>
                    {l}
                  </button>
                ))}
              </div>
              {debouche && (
                <p className="pc-answer" role="status">
                  {debouche === "oui"
                    ? "Parfait : demandez-lui le prix du mélange trié et la date de livraison, puis lancez-vous."
                    : debouche === "nsp"
                      ? "Posez la question avant de commander les semences : c'est le premier frein des cultures mixtes. La question est sur votre fiche."
                      : "Sans collecte, gardez le mélange pour vos animaux, faites-le trier à façon, ou choisissez un mélange en bandes que l'on récolte séparément."}
                </p>
              )}
            </div>
          )}

          {alternatives.length > 1 && (
            <p className="pc-alts">
              Autres mélanges possibles :{" "}
              {alternatives
                .filter((a) => a.id !== assoc.id)
                .map((a) => (
                  <button key={a.id} type="button" onClick={() => onChoose(a)}>
                    {a.name}
                  </button>
                ))}
            </p>
          )}
        </section>
      )}

      {etape === "champ" && (
        <section className="pc-sec" aria-labelledby="pc-champ-titre">
          <span className="pc-kicker">Avant / après</span>
          <h1 id="pc-champ-titre" className="pc-h1">
            Votre champ, <em>{apres ? "avec le mélange" : `en ${refBas} seul`}</em>
          </h1>
          <div className="pc-switch" role="radiogroup" aria-label="Afficher le champ">
            <button type="button" role="radio" aria-checked={!apres} onClick={() => onApres(false)}>
              Aujourd'hui : {refBas} seul
            </button>
            <button type="button" role="radio" aria-checked={apres} onClick={() => onApres(true)}>
              Avec {assoc.name}
            </button>
          </div>
          <p className="pc-muted">
            {apres
              ? "La carte montre le mélange semé sur votre parcelle, en 3D (hauteur des plantes exagérée)."
              : "Cliquez sur « Avec le mélange » pour le voir pousser sur votre parcelle."}
          </p>

          <div className="pc-counters">
            <div className="pc-counter">
              <span>Marge par hectare</span>
              <strong>
                <Compteur valeur={apres ? eco.margeMixteHa : eco.margeActuelleHa} suffixe=" €" />
              </strong>
            </div>
            <div className="pc-counter">
              <span>Azote à acheter</span>
              <strong>
                <Compteur valeur={apres ? AZOTE_REF_KG_HA - eco.azoteEviteKgHa : AZOTE_REF_KG_HA} suffixe=" kg/ha" />
              </strong>
            </div>
            {res && (
              <div className="pc-counter">
                <span>Récolte en année très sèche</span>
                <strong>
                  <Compteur
                    valeur={(apres ? res.annees.find((a) => a.annee === "tres_seche")?.mixte : res.annees.find((a) => a.annee === "tres_seche")?.mono) ?? 0}
                    suffixe=" %"
                  />
                </strong>
              </div>
            )}
          </div>

          {apres && (
            <ul className="pc-legend" aria-label="Légende">
              {fiche.rows.map((r) => (
                <li key={r.id}>
                  <span style={{ background: r.color }} aria-hidden="true" />
                  {r.name}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {etape === "duel" && (
        <Duel
          assoc={assoc}
          econ={econ}
          res={res}
          reference={reference}
          refId={res?.reference.id ?? assoc.species[0]?.id ?? ""}
          parcelHa={parcelHa}
          aidesEur={aides.eur}
          couvert={couvert}
        />
      )}

      {etape === "fiche" && (
        <section className="pc-sec" aria-labelledby="pc-fiche-titre">
          <div className="pc-fiche-head">
            <div>
              <span className="pc-kicker">Pour vous et votre conseiller</span>
              <h1 id="pc-fiche-titre" className="pc-h1">
                Votre fiche, prête à imprimer
              </h1>
            </div>
            <button type="button" className="pc-cta" onClick={() => window.print()}>
              <Printer size={18} /> Imprimer
            </button>
          </div>
          <FicheA4
            assoc={assoc}
            profile={profile}
            parcelHa={parcelHa}
            commune={commune}
            parcelleId={parcelleId}
            niveau={niveau.label}
            gainHa={couvert ? null : eco.gainHa}
            reference={refBas}
            questions={dec.questions}
            vigilance={enClair(dec.vigilance)}
            rows={fiche.rows}
            totalKg={fiche.totalKg}
          />
        </section>
      )}

      {etape === "saison" && <div className="pc-sec">{saison}</div>}

      <div className="pc-nav">
        {precedente ? (
          <button type="button" className="pc-back" onClick={() => aller(precedente.id)}>
            <ArrowLeft size={16} /> {precedente.label}
          </button>
        ) : (
          <span />
        )}
        {suivante && (
          <button type="button" className="pc-cta" onClick={() => aller(suivante.id)}>
            {etape === "verdict" ? "Voir sur mon champ" : suivante.label} <ArrowRight size={18} />
          </button>
        )}
      </div>

      <p className="pc-expert">
        Conseiller ou curieux ? <a href="./">Version complète</a> : sol détaillé, rotation, plan de la ferme, sources.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Le duel : la culture seule contre le mélange, euro par euro          */
/* ------------------------------------------------------------------ */

function Duel({
  assoc,
  econ,
  res,
  reference,
  refId,
  parcelHa,
  aidesEur,
  couvert,
}: {
  assoc: AssociationRecommendation;
  econ: ReturnType<typeof estimateAssociationEconomics> | null;
  res: ReturnType<typeof resilience>;
  reference: string;
  refId: string;
  parcelHa: number;
  aidesEur: number;
  couvert: boolean;
}) {
  const refBreak = econ?.speciesBreakdown.find((b) => b.speciesId === refId) ?? econ?.speciesBreakdown[0];
  const prix0 = refBreak?.priceEurPerT ?? 200;
  const [prix, setPrix] = useState(Math.round(prix0));
  const [annee, setAnnee] = useState<Annee>("normale");
  const [avecAide, setAvecAide] = useState(true);

  if (couvert || !econ || !refBreak)
    return (
      <section className="pc-sec">
        <h1 className="pc-h1">Le duel</h1>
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
  const chargesPure = Math.max(0, ventePure0 - HYPOTHESES_DEFAUT.profitHa);
  const ventePure = ventePure0 * k * fMono;
  const margePure = ventePure - chargesPure;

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
    <section className="pc-sec" aria-labelledby="pc-duel-titre">
      <span className="pc-kicker">Le duel</span>
      <h1 id="pc-duel-titre" className="pc-h1">
        {reference} seul <span className="pc-vs">contre</span> <em>{assoc.name}</em>
      </h1>

      <div className={`pc-winner ${gagne ? "is-mix" : "is-pure"}`} role="status">
        {gagne ? (
          <>
            {annee === "normale" ? "En année normale" : annee === "seche" ? "En année sèche" : "En année très sèche"}, le
            mélange rapporte <strong>{nf(ecart)} €</strong> de plus sur ce champ.
          </>
        ) : (
          <>
            {annee === "normale" ? "En année normale" : annee === "seche" ? "En année sèche" : "En année très sèche"},{" "}
            {reference.toLowerCase()} seul reste devant de <strong>{nf(Math.abs(ecart))} €</strong> sur ce champ.
          </>
        )}
      </div>

      <div className="pc-controls">
        <label className="pc-slider">
          <span>
            Prix du {reference.toLowerCase()} <b>{nf(prix)} €/t</b>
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
            <th scope="col">{reference} seul</th>
            <th scope="col" className="is-mix">
              Mélange
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Récolte vendue</th>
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
              <td>—</td>
              <td className="is-mix">−{nf(econ.costs.sortingEurHa)} €/ha</td>
            </tr>
          )}
          {aideHa > 0 && (
            <tr>
              <th scope="row">Aide PAC</th>
              <td>—</td>
              <td className="is-mix">+{nf(aideHa)} €/ha</td>
            </tr>
          )}
          <tr className="pc-total">
            <th scope="row">Sur tout le champ</th>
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
        Marge brute estimée sur {nf(parcelHa, 2)} ha, rendements de votre région et climat de la parcelle. Bougez le prix
        ou l'année : les deux colonnes se recalculent.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* La fiche A4 du conseiller, imprimable telle quelle                  */
/* ------------------------------------------------------------------ */

function FicheA4({
  assoc,
  profile,
  parcelHa,
  commune,
  parcelleId,
  niveau,
  gainHa,
  reference,
  questions,
  vigilance,
  rows,
  totalKg,
}: {
  assoc: AssociationRecommendation;
  profile: ParcelProfile | null;
  parcelHa: number;
  commune: string | null;
  parcelleId: string;
  niveau: string;
  gainHa: number | null;
  reference: string;
  questions: { question: string; aide: string }[];
  vigilance: string[];
  rows: ReturnType<typeof ficheAssociation>["rows"];
  totalKg: number;
}) {
  const etapes = useMemo(
    () => etapesSaison(assoc, parcelHa, profile, new Date().getMonth() + 1).filter((e) => !e.saisie),
    [assoc, parcelHa, profile],
  );
  const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return (
    <article className="pc-a4" aria-label="Fiche imprimable">
      <header className="pc-a4-head">
        <div>
          <span className="pc-a4-brand">TERRA</span>
          <span className="pc-a4-type">Fiche culture mixte</span>
        </div>
        <div className="pc-a4-meta">
          {commune ?? "Parcelle"} · {nf(parcelHa, 2)} ha
          <br />
          Parcelle {parcelleId} · {date}
        </div>
      </header>

      <section className="pc-a4-lead">
        <h2>{assoc.name}</h2>
        <p>
          <b>{niveau}</b>
          {gainHa != null && (
            <>
              {" "}
              · {euros(gainHa)}/ha par rapport à {reference} seul, soit {euros(gainHa * parcelHa)} sur la parcelle
            </>
          )}
        </p>
      </section>

      <section>
        <h3>Semences à commander</h3>
        <table className="pc-a4-table">
          <thead>
            <tr>
              <th scope="col">Espèce</th>
              <th scope="col">Semis</th>
              <th scope="col">Dose</th>
              <th scope="col">Pour la parcelle</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <span className="pc-a4-dot" style={{ background: r.color }} aria-hidden="true" />
                  {r.name}
                </td>
                <td>{moisLabel(r.semis)}</td>
                <td>{r.dose}</td>
                <td>{r.quantite}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {totalKg > 0 && <p className="pc-a4-note">Total : {nf(totalKg)} kg de semences.</p>}
      </section>

      <section>
        <h3>Le calendrier</h3>
        <ol className="pc-a4-steps">
          {etapes.map((e) => (
            <li key={e.id}>
              <b>{moisLabel(e.mois)}</b> {e.titre}
            </li>
          ))}
        </ol>
      </section>

      <div className="pc-a4-cols">
        <section>
          <h3>À vérifier avec la coopérative</h3>
          <ul className="pc-a4-checks">
            {questions.map((q) => (
              <li key={q.question}>
                <span aria-hidden="true" />
                {q.question}
              </li>
            ))}
          </ul>
        </section>
        {vigilance.length > 0 && (
          <section>
            <h3>Points de vigilance</h3>
            <ul className="pc-a4-list">
              {vigilance.slice(0, 3).map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="pc-a4-foot">
        <div>
          Agriculteur
          <span />
        </div>
        <div>
          Conseiller
          <span />
        </div>
        <p>
          Estimations TERRA à partir des données publiques de la parcelle (sol, climat, rendements régionaux). À
          confirmer avec votre conseiller.
        </p>
      </footer>
    </article>
  );
}
