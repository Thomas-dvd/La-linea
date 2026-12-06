/**
 * Parcours guidé de l'exploitant : verdict, champ, duel économique, fiche imprimable et suivi de
 * saison, une étape à la fois (variantes d'affichage v5 et v6).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CalendarCheck, Check, FileText, Gauge, Map as MapIcon, Printer, Scale } from "lucide-react";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { estimateAssociationEconomics } from "../../Recommendation/economics";
import {
  aidesCulturesMixtes,
  decision,
  economie,
  resilience,
  type Annee,
  type Verdict,
} from "../lib/decision";
import { estCouvert, ficheAssociation } from "../lib/implantation";
import { etapesSaison, moisLabel } from "../lib/suivi";
import { profilApproche } from "../lib/profilStable";
import "./Parcours.css";
import { nombreFr } from "../lib/format";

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
/** Retire la première mention « (score …) » et les blancs qui la précèdent, sans expression à retour arrière */
function sansScore(a: string): string {
  const m = /\(score[^)]*\)/i.exec(a);
  return m ? a.slice(0, m.index).trimEnd() + a.slice(m.index + m[0].length) : a;
}

function enClair(alertes: string[]): string[] {
  const vus = new Set<string>();
  const out: string[] = [];
  for (const a of alertes) {
    const eau = /^Déficit hydrique[^:(]*[:(]\s*(\d+)\s*mm(?:\s*\(pic\s+(\p{L}+)\.?\))?/u.exec(a);
    const texte = eau
      ? `Il manque environ ${eau[1]} mm d'eau en été${eau[2] ? `, surtout en ${MOIS_COURT[eau[2].toLowerCase()] ?? eau[2]}` : ""} : un semis précoce ou l'irrigation limite la casse.`
      : sansScore(a);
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

/** Fait défiler la seule colonne de contenu jusqu'à un élément (scrollIntoView décalerait aussi la page entière) */
function defilerVers(el: HTMLElement | null | undefined, marge = 56) {
  const page = document.querySelector<HTMLElement>(".s2-page");
  if (!el || !page) return;
  const calme = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const haut = el.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop - marge;
  // Sur téléphone, c'est la page qui défile (la colonne n'a pas sa propre barre)
  if (page.scrollHeight > page.clientHeight + 1) page.scrollTo({ top: haut, behavior: calme ? "auto" : "smooth" });
  else window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - marge, behavior: calme ? "auto" : "smooth" });
}

const nf = (n: number, d = 0) => nombreFr(n, d, "0");
const signe = (n: number) => (n >= 0 ? "+" : "−");
const euros = (n: number) => {
  const r = Math.round(n);
  return `${signe(r)}${nf(Math.abs(r))} €`;
};

/** Chiffre qui défile jusqu'à sa nouvelle valeur (et s'affiche tout de suite si l'utilisateur préfère moins d'animation) */
function Compteur({ valeur, suffixe = "", decimales = 0 }: Readonly<{ valeur: number; suffixe?: string; decimales?: number }>) {
  const [affiche, setAffiche] = useState(valeur);
  const depart = useRef(valeur);
  useEffect(() => {
    const calme = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // une valeur non numérique ne doit pas bloquer le compteur pour la suite
    if (!Number.isFinite(valeur)) return;
    const de = Number.isFinite(depart.current) ? depart.current : valeur;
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

/** Les six interfaces du parcours : mêmes fonctions, présentation différente */
export type ModeParcours = "v5" | "v6" | "v7" | "v8" | "v9" | "v10";

const ICONES: Record<EtapeParcours, typeof Gauge> = {
  verdict: Gauge,
  champ: MapIcon,
  duel: Scale,
  fiche: FileText,
  saison: CalendarCheck,
};

/** V7 : ce que l'agriculteur répond pour passer à la suite, et ce que TERRA dit en ouvrant chaque étape */
const REPONSES: Record<Exclude<EtapeParcours, "verdict">, (ref: string) => string> = {
  champ: () => "Montrez-le-moi sur mon champ",
  duel: (ref) => `Et face à ${ref} seul, combien je gagne ?`,
  fiche: () => "Préparez-moi la fiche pour la coop",
  saison: () => "Je me lance : on fait comment ?",
};

interface ParcoursProps {
  mode?: ModeParcours;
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
  mode = "v5",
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
}: Readonly<ParcoursProps>) {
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
  const vigilance = useMemo(() => enClair(dec.vigilance), [dec.vigilance]);

  // Quand décider : un mois avant le premier semis
  const premierSemis = fiche.rows.flatMap((r) => r.semis).sort((a, b) => a - b)[0];
  const moisDecision = premierSemis ? ((premierSemis - 2 + 12) % 12) + 1 : null;
  const seche = res?.annees.find((a) => a.annee === "tres_seche");

  const idx = ETAPES.findIndex((e) => e.id === etape);
  const suivante = ETAPES[idx + 1];
  const precedente = ETAPES[idx - 1];
  const aller = (e: EtapeParcours) => {
    onEtape(e);
    requestAnimationFrame(() => {
      const page = document.querySelector<HTMLElement>(".s2-page");
      // Sur téléphone, c'est la fenêtre qui défile et non le panneau
      if (page && page.scrollHeight > page.clientHeight + 1 && getComputedStyle(page).overflowY !== "visible") {
        page.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        const pc = document.querySelector<HTMLElement>(".pc");
        if (pc) window.scrollTo({ top: Math.max(0, pc.getBoundingClientRect().top + window.scrollY - 70), behavior: "smooth" });
      }
    });
  };

  /* ---------------- Les blocs, communs à toutes les interfaces ---------------- */

  const titreVerdict = couvert
    ? "Semez un couvert :"
    : dec.verdict === "recommande"
      ? "Semez"
      : dec.verdict === "tester"
        ? "Essayez sur une bande :"
        : "Plutôt pas ici :";

  const blocGain = !couvert && eco.nonChiffre ? (
    <div className="pc-gain">
      <span>Marge non chiffrée : aucune référence économique fiable pour ces légumes en plein champ.</span>
    </div>
  ) : !couvert && (
    <div className="pc-gain">
      <strong className={eco.gainHa >= 0 ? "" : "is-neg"}>{euros(eco.gainHa)}</strong>
      <span>
        par hectare et par an, par rapport à {refBas} seul.
        <br />
        Soit <b>{euros(eco.gainHa * parcelHa)}</b> sur ce champ, tri des graines compris.
        {profilApproche(profile) && (
          <small className="note-approche">Estimation sur données approchées : un service de données n'a pas répondu.</small>
        )}
      </span>
    </div>
  );

  const blocPour = (
    <div className="pc-card">
      <h3>{dec.verdict === "recommande" ? "Pourquoi ça marche ici" : "Ce qui joue en sa faveur"}</h3>
      <ul className="pc-list">
        {dec.pour.slice(0, 3).map((p) => (
          <li key={p}>{p}</li>
        ))}
        {eco.lerMoyen > 1.02 && (
          <li>1 ha en mélange produit autant que {nf(eco.lerMoyen, 2)} ha des mêmes cultures semées séparément.</li>
        )}
      </ul>
    </div>
  );

  const blocAvant = (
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

  const blocDebouche = lienDebouche && (
    <div className="pc-card pc-ask">
      <h3>Votre coopérative collecte-t-elle ce mélange&nbsp;?</h3>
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
  );

  const blocAlternatives = alternatives.length > 1 && (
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
  );

  const badge = (
    <div className={`pc-verdict pc-verdict-${dec.verdict}`}>
      <span className="pc-badge">{niveau.label}</span>
      <span>{niveau.phrase}</span>
    </div>
  );

  const secVerdict = (titre = true) => (
    <section className="pc-sec pc-sec-verdict" aria-label="Le verdict">
      {titre && (
        <>
          <span className="pc-kicker">
            Votre champ · {nf(parcelHa, 2)} ha{commune ? ` · ${commune}` : ""}
          </span>
          <h2 className="pc-h1">
            {titreVerdict} <em>{assoc.name}</em>
          </h2>
        </>
      )}
      {badge}
      {blocGain}
      <div className="pc-grid">
        {blocPour}
        {blocAvant}
      </div>
      {blocDebouche}
      {blocAlternatives}
    </section>
  );

  // Marge par hectare affichée selon la vue (avant ou avec le mélange)

  const margeHa = apres ? eco.margeMixteHa : eco.margeActuelleHa;

  const choisirVue = (v: boolean) => {
    if (etape !== "champ") onEtape("champ");
    onApres(v);
  };

  const secChamp = (titre = true) => (
    <section className="pc-sec pc-sec-champ" aria-label="Sur mon champ">
      {titre && (
        <>
          <span className="pc-kicker">Avant / après</span>
          <h2 className="pc-h1">
            Votre champ, <em>{apres ? "avec le mélange" : `en ${refBas} seul`}</em>
          </h2>
        </>
      )}
      <div className="pc-switch" role="radiogroup" aria-label="Afficher le champ">
        <button type="button" role="radio" aria-checked={!apres} onClick={() => choisirVue(false)}>
          Aujourd'hui : {refBas} seul
        </button>
        <button type="button" role="radio" aria-checked={apres} onClick={() => choisirVue(true)}>
          Avec {assoc.name}
        </button>
      </div>
      <p className="pc-muted">
        {apres
          ? "La carte montre le mélange semé sur votre parcelle, en 3D (hauteur des plantes exagérée)."
          : "Passez sur « Avec le mélange » pour le voir pousser sur votre parcelle."}
      </p>
      <div className="pc-counters">
        <div className="pc-counter">
          <span>Marge par hectare</span>
          <strong>
            {eco.nonChiffre ? "n.d." : <Compteur valeur={margeHa} suffixe=" €" />}
          </strong>
        </div>
        <div className="pc-counter">
          <span>Azote à acheter</span>
          <strong>
            {eco.nonChiffre ? "n.d." : (
              <Compteur valeur={apres ? eco.azoteDoseKgHa - eco.azoteEviteKgHa : eco.azoteDoseKgHa} suffixe=" kg/ha" />
            )}
          </strong>
        </div>
        {seche && (
          <div className="pc-counter">
            <span>Récolte en année très sèche</span>
            <strong>
              <Compteur valeur={apres ? seche.mixte : seche.mono} suffixe=" %" />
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
  );

  const secDuel = (titre = true) => (
    <Duel
      titre={titre}
      assoc={assoc}
      econ={econ}
      res={res}
      reference={reference}
      refId={res?.reference.id ?? assoc.species[0]?.id ?? ""}
      parcelHa={parcelHa}
      aidesEur={aides.eur}
      couvert={couvert}
      margeSeuleHa={eco.margeActuelleHa}
    />
  );

  const ficheA4 = (
    <FicheA4
      assoc={assoc}
      profile={profile}
      parcelHa={parcelHa}
      commune={commune}
      parcelleId={parcelleId}
      niveau={niveau.label}
      gainHa={couvert || eco.nonChiffre ? null : eco.gainHa}
      reference={refBas}
      questions={dec.questions}
      vigilance={vigilance}
      rows={fiche.rows}
      totalKg={fiche.totalKg}
    />
  );
  const boutonImprimer = (
    <button type="button" className="pc-cta" onClick={() => window.print()}>
      <Printer size={18} /> Imprimer
    </button>
  );

  const secFiche = (titre = true) => (
    <section className="pc-sec pc-sec-fiche" aria-label="Ma fiche">
      <div className="pc-fiche-head">
        {titre ? (
          <div>
            <span className="pc-kicker">Pour vous et votre conseiller</span>
            <h2 className="pc-h1">Votre fiche, prête à imprimer</h2>
          </div>
        ) : (
          <span />
        )}
        {boutonImprimer}
      </div>
      {ficheA4}
    </section>
  );

  const secSaison = () => <div className="pc-sec pc-sec-saison">{saison}</div>;

  const BLOCS: Record<EtapeParcours, (titre?: boolean) => ReactNode> = {
    verdict: secVerdict,
    champ: secChamp,
    duel: secDuel,
    fiche: secFiche,
    saison: secSaison,
  };

  const expert = (
    <p className="pc-expert">
      Conseiller ou curieux ? <a href="./">Version complète</a> : sol détaillé, rotation, plan de la ferme, sources.
    </p>
  );

  const navBas = (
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
  );

  /* ---------------- Les interfaces ---------------- */

  if (mode === "v7")
    return (
      <Conversation
        etape={etape}
        onEtape={onEtape}
        blocs={BLOCS}
        intro={`Bonjour ! J'ai regardé votre champ de ${nf(parcelHa, 1)} ha${commune ? ` à ${commune}` : ""} : son sol, son climat, son relief. Voici ce que je vous conseille.`}
        verdictTitre={`${titreVerdict} ${assoc.name}`}
        refBas={refBas}
        expert={expert}
      />
    );

  if (mode === "v8") return <Recit etape={etape} onEtape={onEtape} blocs={BLOCS} titreVerdict={titreVerdict} assoc={assoc} expert={expert} />;

  if (mode === "v9")
    return (
      <div className="pc pc-v9">
        <header className="pc-v9-head">
          <div>
            <span className="pc-kicker">
              Parcelle {parcelleId} · {nf(parcelHa, 2)} ha{commune ? ` · ${commune}` : ""}
            </span>
            <h2 className="pc-h1">
              {titreVerdict} <em>{assoc.name}</em>
            </h2>
          </div>
          {badge}
        </header>
        <div className="pc-v9-grid">
          <div className="pc-tile pc-tile-gain">
            <h3 className="pc-tile-h">
              <Gauge size={15} /> Le verdict
            </h3>
            {blocGain}
            {blocPour}
            {blocAvant}
            {blocDebouche}
            {blocAlternatives}
          </div>
          <div className="pc-tile pc-tile-champ">
            <h3 className="pc-tile-h">
              <MapIcon size={15} /> Sur le champ
            </h3>
            {secChamp(false)}
          </div>
          <div className="pc-tile pc-tile-duel">
            <h3 className="pc-tile-h">
              <Scale size={15} /> Le duel
            </h3>
            {secDuel(false)}
          </div>
          <div className="pc-tile pc-tile-fiche">
            <h3 className="pc-tile-h">
              <FileText size={15} /> La fiche
              {boutonImprimer}
            </h3>
            <div className="pc-a4-mini">{ficheA4}</div>
          </div>
          <div className="pc-tile pc-tile-saison">
            <h3 className="pc-tile-h">
              <CalendarCheck size={15} /> La saison
            </h3>
            {secSaison()}
          </div>
        </div>
        {expert}
      </div>
    );

  if (mode === "v10")
    return (
      <div className="pc pc-v10">
        <header className="pc-v10-bar">
          <span>{ETAPES[idx].label}</span>
          <small>
            {assoc.name} · {nf(parcelHa, 1)} ha
          </small>
        </header>
        <div className="pc-v10-screen" key={etape}>
          {BLOCS[etape]()}
          {etape === "verdict" && (
            <button type="button" className="pc-cta pc-v10-go" onClick={() => aller("champ")}>
              Voir sur mon champ <ArrowRight size={18} />
            </button>
          )}
          {etape === "saison" && expert}
        </div>
        <nav className="pc-tabbar" aria-label="Sections">
          {ETAPES.map((e) => {
            const Icone = ICONES[e.id];            return (
              <button
                key={e.id}
                type="button"
                aria-current={e.id === etape ? "page" : undefined}
                className={e.id === etape ? "is-on" : ""}
                onClick={() => aller(e.id)}
              >
                <Icone size={21} strokeWidth={e.id === etape ? 2.3 : 1.8} />
                <span>{e.label}</span>
                {e.id === "saison" && suiviEnCours && <i className="pc-live" aria-label="suivi en cours" />}
              </button>
            );
          })}
        </nav>
      </div>
    );

  // V5 (et V6, carte immersive : même déroulé, dans un panneau posé sur la carte)
  return (
    <div className={`pc pc-${mode}`}>
      <nav className="pc-steps" aria-label="Étapes">
        <ol>
          {ETAPES.map((e, i) => {
            const Icone = ICONES[e.id];
            // Pastille de l'étape : icône en mode v6, sinon coche si franchie, sinon numéro
            let pastille: ReactNode = i + 1;
            if (mode === "v6") pastille = <Icone size={14} />;
            else if (i < idx) pastille = <Check size={12} />;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  className={`${e.id === etape ? "is-on" : ""} ${i < idx ? "is-done" : ""}`}
                  aria-current={e.id === etape ? "step" : undefined}
                  onClick={() => aller(e.id)}
                >
                  <span className="pc-step-n" aria-hidden="true">
                    {pastille}
                  </span>
                  <span className="pc-step-l">{e.label}</span>
                  {e.id === "saison" && suiviEnCours && <span className="pc-live" aria-label="suivi en cours" />}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div key={etape}>{BLOCS[etape]()}</div>
      {navBas}
      {expert}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* V7 : la conversation, une étape après l'autre                        */
/* ------------------------------------------------------------------ */

const DIT_TERRA: Record<EtapeParcours, string> = {
  verdict: "",
  champ: "Le voici sur la carte : d'abord tel qu'il est aujourd'hui, puis avec le mélange.",
  duel: "Faisons le calcul euro par euro. Bougez le prix ou le type d'année pour voir qui gagne.",
  fiche: "Voici votre fiche : à imprimer, ou à montrer à votre coopérative.",
  saison: "Je vous accompagne toute la saison : quoi faire et quand, avec la météo de la semaine.",
};

function Conversation({
  etape,
  onEtape,
  blocs,
  intro,
  verdictTitre,
  refBas,
  expert,
}: Readonly<{
  etape: EtapeParcours;
  onEtape: (e: EtapeParcours) => void;
  blocs: Record<EtapeParcours, (titre?: boolean) => ReactNode>;
  intro: string;
  verdictTitre: string;
  refBas: string;
  expert: ReactNode;
}>) {
  // Le fil : les étapes déjà ouvertes, dans l'ordre (une étape choisie ailleurs s'y ajoute)
  const [fil, setFil] = useState<EtapeParcours[]>(() => (etape === "verdict" ? ["verdict"] : ["verdict", etape]));
  const finRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setFil((f) => (f.includes(etape) ? f : [...f, etape]));
  }, [etape]);
  useEffect(() => {
    if (fil.length < 2) return;
    requestAnimationFrame(() => defilerVers(finRef.current, 16));
  }, [fil.length]);
  const restantes = ETAPES.filter((e) => e.id !== "verdict" && !fil.includes(e.id)).map((e) => e.id) as Exclude<
    EtapeParcours,
    "verdict"
  >[];

  return (
    <div className="pc pc-v7">
      {/* Seule la dernière phrase de TERRA est annoncée, pas toute la conversation */}
      <p className="sr-only" aria-live="polite">
        {fil.length > 1 ? DIT_TERRA[fil[fil.length - 1]] : ""}
      </p>
      {fil.map((e, i) => (
        <div key={e} className="pc-turn" ref={i === fil.length - 1 ? finRef : undefined}>
          {e !== "verdict" && (
            <p className="pc-msg pc-msg-me">{REPONSES[e](refBas)}</p>
          )}
          <div className="pc-msg pc-msg-terra">
            <span className="pc-avatar" aria-hidden="true">
              T
            </span>
            <div className="pc-msg-body">
              <p className="pc-msg-text">
                {e === "verdict" ? (
                  <>
                    {intro} <strong>{verdictTitre}</strong>
                  </>
                ) : (
                  DIT_TERRA[e]
                )}
              </p>
              <div className="pc-msg-card">{blocs[e](false)}</div>
            </div>
          </div>
        </div>
      ))}
      {restantes.length > 0 && (
        <div className="pc-replies" role="group" aria-label="Votre réponse">
          {restantes.map((e, i) => (
            <button key={e} type="button" className={i === 0 ? "is-next" : ""} onClick={() => onEtape(e)}>
              {REPONSES[e](refBas)}
            </button>
          ))}
        </div>
      )}
      {expert}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* V8 : le récit, une seule page ; la carte suit la lecture             */
/* ------------------------------------------------------------------ */

function Recit({
  etape,
  onEtape,
  blocs,
  titreVerdict,
  assoc,
  expert,
}: Readonly<{
  etape: EtapeParcours;
  onEtape: (e: EtapeParcours) => void;
  blocs: Record<EtapeParcours, (titre?: boolean) => ReactNode>;
  titreVerdict: string;
  assoc: AssociationRecommendation;
  expert: ReactNode;
}>) {
  const refs = useRef<Partial<Record<EtapeParcours, HTMLElement | null>>>({});
  const onEtapeRef = useRef(onEtape);
  onEtapeRef.current = onEtape;
  const etapeRef = useRef(etape);
  etapeRef.current = etape;
  useEffect(() => {
    // Sur téléphone la page entière défile : on observe alors par rapport à la fenêtre
    const root = window.matchMedia?.("(max-width: 900px)").matches ? null : document.querySelector(".s2-page");
    const obs = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const id = (en.target as HTMLElement).dataset.etape as EtapeParcours | undefined;
          if (en.isIntersecting && id && id !== etapeRef.current) onEtapeRef.current(id);
        }
      },
      { root, rootMargin: "-45% 0px -50% 0px" },
    );
    // Ouvert sur une autre étape (un champ suivi s'ouvre sur « Saison ») : on y va d'abord
    if (etapeRef.current !== "verdict") defilerVers(refs.current[etapeRef.current] ?? null, 50);
    Object.values(refs.current).forEach((el) => el && obs.observe(el));
    return () => obs.disconnect();
  }, []);
  const TITRES: Record<EtapeParcours, ReactNode> = {
    verdict: (
      <>
        {titreVerdict} <em>{assoc.name}</em>
      </>
    ),
    champ: "Voyez-le pousser sur votre champ",
    duel: "Le calcul, euro par euro",
    fiche: "La fiche pour votre coopérative",
    saison: "Et toute la saison, on vous suit",
  };
  const aller = (e: EtapeParcours) => defilerVers(refs.current[e], 50);
  return (
    <div className="pc pc-v8">
      <nav className="pc-v8-progress" aria-label="Chapitres">
        {ETAPES.map((e, i) => (
          <button key={e.id} type="button" className={e.id === etape ? "is-on" : ""} onClick={() => aller(e.id)} aria-current={e.id === etape ? "true" : undefined}>
            <span>{String(i + 1).padStart(2, "0")}</span> {e.label}
          </button>
        ))}
      </nav>
      {ETAPES.map((e, i) => (
        <article
          key={e.id}
          className="pc-chap"
          data-etape={e.id}
          ref={(el) => {
            refs.current[e.id] = el;
          }}
        >
          <span className="pc-chap-n">Chapitre {i + 1}</span>
          <h2 className="pc-chap-h">{TITRES[e.id]}</h2>
          {blocs[e.id](false)}
        </article>
      ))}
      {expert}
    </div>
  );
}


/* ------------------------------------------------------------------ */
/* Le duel : la culture seule contre le mélange, euro par euro          */
/* ------------------------------------------------------------------ */

/** Début de phrase du verdict selon le type d'année choisi. */
const EN_ANNEE: Record<Annee, string> = {
  normale: "En année normale",
  seche: "En année sèche",
  tres_seche: "En année très sèche",
};

function Duel({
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
            {reference} seul <span className="pc-vs">contre</span> <em>{assoc.name}</em>
          </h2>
        </>
      )}

      <div className={`pc-winner ${gagne ? "is-mix" : "is-pure"}`} role="status">
        {gagne ? (
          <>
            {EN_ANNEE[annee]}, le
            mélange rapporte <strong>{nf(ecart)} €</strong> de plus sur ce champ.
          </>
        ) : (
          <>
            {EN_ANNEE[annee]},{" "}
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
}: Readonly<{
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
}>) {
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
