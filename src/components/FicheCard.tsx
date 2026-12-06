/**
 * Fiche de l'association choisie : verdict, chiffres clés (marge, aides, sécheresse, carbone),
 * export PDF et accès aux pages de détail.
 */
import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Car,
  Check,
  Droplets,
  FileDown,
  Landmark,
  LayoutGrid,
  Leaf,
  Loader2,
  Repeat,
  Scale,
  Sprout,
  ThermometerSun,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { aidesCulturesMixtes, ANNEES, baissesRelatives, decision, economie, resilience, type Verdict } from "../lib/decision";
import { ficheAssociation, monthsLabel } from "../lib/implantation";
import "./FicheCard.css";
import { profilApproche } from "../lib/profilStable";
import { nombreFr, signeFr } from "../lib/format";
import { seul } from "../lib/secheresse";

/** Voiture thermique, fabrication comprise : 0,142 kg CO₂e/km (ADEME, Impact CO₂) */
const CO2E_VOITURE_KG_KM = 0.142;

type Page = "info" | "reco" | "compare" | "subsidies" | "rotation" | "climate" | "doc";

interface FicheCardProps {
  assoc: AssociationRecommendation;
  alternatives: AssociationRecommendation[];
  profile: ParcelProfile | null;
  parcelHa: number;
  commune: string | null;
  cultureActuelle: string;
  onChoose: (assoc: AssociationRecommendation) => void;
  onOpen: (page: Page) => void;
  onExport: () => void;
  exporting: boolean;
  exportReady: boolean;
  /** Masque la grille « Voir le détail » (le second site l'affiche en volets) */
  hideMore?: boolean;
  /** Surtitre au-dessus de l'association (par défaut « Votre champ ») */
  kicker?: string;
}

const NIVEAUX: { id: Verdict; label: string; phrase: string }[] = [
  { id: "deconseille", label: "Peu adapté", phrase: "Le sol ou le climat limitent cette association." },
  { id: "tester", label: "À tester", phrase: "À essayer d'abord sur une partie du champ." },
  { id: "recommande", label: "Conseillé", phrase: "Mélange adapté à votre sol et à votre climat." },
];

const DETAILS: { page: Page; label: string; desc: string; icon: LucideIcon }[] = [
  { page: "info", label: "Sol et climat", desc: "Texture, pH, réserve utile, pluie", icon: LayoutGrid },
  { page: "reco", label: "Toutes les associations", desc: "Les propositions et leur plan", icon: Sprout },
  { page: "compare", label: "Comparatif", desc: "Rendements, prix et charges", icon: Scale },
  { page: "subsidies", label: "Aides PAC", desc: "Écorégime, aides couplées, région", icon: Landmark },
  { page: "rotation", label: "Rotation", desc: "Enchaînement sur 3 à 5 ans", icon: Repeat },
  { page: "climate", label: "Climat 2050", desc: "Projection TRACC de la parcelle", icon: ThermometerSun },
  { page: "doc", label: "Méthodes et sources", desc: "Comment TERRA calcule", icon: BookOpen },
];

// Sans « -0 » ni « NaN » : une valeur arrondie à zéro s'affiche « +0 »
const nf = (n: number, d = 0) => nombreFr(n, d, "0");
const signe = (n: number) => signeFr(n);

export default function FicheCard({
  assoc,
  alternatives,
  profile,
  parcelHa,
  commune,
  cultureActuelle,
  onChoose,
  onOpen,
  onExport,
  exporting,
  exportReady,
  hideMore = false,
  kicker = "Votre champ",
}: Readonly<FicheCardProps>) {
  const eco = useMemo(() => economie(assoc, undefined, profile), [assoc, profile]);
  const res = useMemo(() => (profile ? resilience(profile, assoc) : null), [profile, assoc]);
  const dec = useMemo(() => decision(assoc, eco, res, parcelHa), [assoc, eco, res, parcelHa]);
  const aides = useMemo(() => aidesCulturesMixtes(assoc, parcelHa, undefined, false), [assoc, parcelHa]);
  const fiche = useMemo(() => ficheAssociation(assoc, parcelHa), [assoc, parcelHa]);
  const [coches, setCoches] = useState<Set<number>>(new Set());

  const niveau = NIVEAUX.find((n) => n.id === dec.verdict) ?? NIVEAUX[1];
  const seche = res?.annees.find((a) => a.annee === "tres_seche");
  // Tenue jugée sur la baisse relative (comme l'écran Sécheresse), pas sur l'écart absolu
  const baisses = res ? baissesRelatives(res, "tres_seche") : null;
  let tenueSeche = "l'association souffre plus";
  if (baisses && baisses.mixte < baisses.mono) tenueSeche = "l'association tient mieux";
  else if (baisses && baisses.mixte === baisses.mono) tenueSeche = "l'association tient autant";
  else if (seche && seche.mixte > seche.mono) tenueSeche = "l'association reste au-dessus mais perd autant ou plus en proportion";
  const gainAn = eco.gainHa * parcelHa;
  const co2eChampKg = eco.co2eEviteKgHa * parcelHa;
  const kmVoiture = co2eChampKg / CO2E_VOITURE_KG_KM;
  const reference = res?.reference.nom.toLowerCase() ?? cultureActuelle.toLowerCase();
  const maxBar = Math.max(100, ...(res?.annees.flatMap((a) => [a.mono, a.mixte]) ?? [100]));

  const toggle = (i: number) =>
    setCoches((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <article className="fp">
      {/* 1. La phrase qui dit tout */}
      <header className="fp-lead">
        <span className="fp-kicker">
          {kicker} · {nf(parcelHa, 2)} ha{commune ? ` · ${commune}` : ""}
        </span>
        <h2 className="fp-headline">
          {assoc.name}{" "}
          {!eco.nonChiffre && (
            <span className={Math.round(eco.gainHa) >= 0 ? "fp-pos" : "fp-neg"}>
              {signe(eco.gainHa)}
              {nf(Math.abs(eco.gainHa))} €/ha/an
            </span>
          )}
        </h2>
        <p className="fp-standfirst">{dec.phrase}</p>
        {profilApproche(profile) && (
          <small className="note-approche">Estimation sur données approchées : un service de données n'a pas répondu.</small>
        )}
      </header>

      {/* 2. L'étiquette, lisible sans légende */}
      <section className="fp-label" aria-label={`Verdict : ${niveau.label}`}>
        <div className="fp-scale">
          {NIVEAUX.map((n) => (
            <div key={n.id} className={`fp-step fp-step-${n.id} ${n.id === dec.verdict ? "is-on" : ""}`}>
              <span>{n.label}</span>
            </div>
          ))}
        </div>
        <p className="fp-label-text">
          <strong>{niveau.label}.</strong> {niveau.phrase}
          <span className="fp-label-score"> Score d'adaptation {assoc.score}/100.</span>
        </p>
      </section>

      {/* Autres choix */}
      {alternatives.length > 1 && (
        <nav className="fp-alts" aria-label="Autres associations">
          <span>Autres choix :</span>
          {alternatives
            .filter((a) => a.id !== assoc.id)
            .map((a) => (
              <button key={a.id} type="button" onClick={() => onChoose(a)}>
                {a.name}
              </button>
            ))}
        </nav>
      )}

      {/* 3. Trois thèmes, un chiffre chacun */}
      <section className="fp-themes">
        <div className="fp-theme">
          <span className="fp-theme-head">
            <Wallet size={15} /> Revenu
          </span>
          <strong className={Math.round(eco.gainHa) >= 0 ? "" : "fp-neg"}>
            {eco.nonChiffre ? "n.d." : (
              <>
                {signe(gainAn)}
                {nf(Math.abs(gainAn))} €<em>/an</em>
              </>
            )}
          </strong>
          <p>
            de marge estimée sur ce champ, par rapport à {cultureActuelle.toLowerCase()} (prix et année de référence).{" "}
            {aides.eur > 0
              ? `Aide PAC possible en plus : ${nf(aides.eur)} €/an, sous conditions.`
              : "Pas d'aide couplée pour ce mélange."}
          </p>
        </div>
        <div className="fp-theme">
          <span className="fp-theme-head">
            <Droplets size={15} /> Année très sèche
          </span>
          <strong>
            {seche ? `${seche.mixte}` : "n.d."}
            <em>{seche ? " récolte simulée (indice)" : ""}</em>
          </strong>
          <p>
            {seche
              ? `contre ${seche.mono} pour ${reference} ${seul(reference)} (base 100 = ${reference} ${seul(reference)} en année normale) : ${tenueSeche}.`
              : "Disponible dès que le climat de la parcelle est chargé."}
          </p>
        </div>
        <div className="fp-theme">
          <span className="fp-theme-head">
            <Leaf size={15} /> Environnement
          </span>
          <strong>
            {nf(eco.azoteEviteKgHa)} kg<em> d'azote/ha</em>
          </strong>
          <p>
            d'engrais minéral en moins par an (estimation).{" "}
            {co2eChampKg >= 1 && (
              <>
                Soit environ {nf(co2eChampKg / 1000, 1)} t CO₂e évitées par an (émissions de N₂O, facteurs GIEC 2019),{" "}
                <span className="fp-equiv">
                  <Car size={13} /> autant que {nf(kmVoiture)} km en voiture (ADEME).
                </span>
              </>
            )}
          </p>
        </div>
      </section>

      {/* 4. Avant / après selon l'année */}
      {res && (
        <section className="fp-block">
          <h3>Selon l'année</h3>
          <p className="fp-block-sub">Récolte simulée (bilan hydrique FAO-56, réponse du rendement FAO-33), en % d'une année normale en {reference} {seul(reference)}.</p>
          <div className="fp-years">
            {ANNEES.map((a) => {
              const r = res.annees.find((x) => x.annee === a.id);
              if (!r) return null;
              return (
                <div key={a.id} className="fp-year">
                  <span className="fp-year-label">{a.label}</span>
                  <div className="fp-bars">
                    <div className="fp-bar-row">
                      <span className="fp-bar-name">{res.reference.nom} {seul(res.reference.nom)}</span>
                      <span className="fp-bar">
                        <span className="fp-bar-fill is-mono" style={{ width: `${(r.mono / maxBar) * 100}%` }} />
                      </span>
                      <span className="fp-bar-val">{r.mono} %</span>
                    </div>
                    <div className="fp-bar-row">
                      <span className="fp-bar-name">Association</span>
                      <span className="fp-bar">
                        <span className="fp-bar-fill" style={{ width: `${(r.mixte / maxBar) * 100}%` }} />
                      </span>
                      <span className="fp-bar-val">{r.mixte} %</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Ce qu'il faut semer */}
      <section className="fp-block">
        <h3>Ce qu'il faut semer</h3>
        <p className="fp-block-sub">
          {fiche.totalKg > 0 ? `${nf(fiche.totalKg)} kg de semences pour la parcelle.` : "Quantités pour la parcelle."}
        </p>
        <ul className="fp-seeds">
          {fiche.rows.map((r) => (
            <li key={r.id}>
              <span className="fp-seed-dot" style={{ background: r.color }} aria-hidden="true" />
              <strong>{r.name}</strong>
              <span className="fp-seed-when">{monthsLabel(r.semis)}</span>
              <span className="fp-seed-qty">{r.quantite}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 6. À vérifier */}
      {dec.questions.length > 0 && (
        <section className="fp-block">
          <h3>
            Avant de vous lancer
            <span className="fp-count">
              {coches.size}/{dec.questions.length}
            </span>
          </h3>
          <ul className="fp-checks">
            {dec.questions.map((q, i) => (
              <li key={q.question}>
                <button
                  type="button"
                  className={coches.has(i) ? "is-done" : ""}
                  onClick={() => toggle(i)}
                  aria-pressed={coches.has(i)}
                >
                  <span className="fp-box">{coches.has(i) && <Check size={12} />}</span>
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

      <button type="button" className="fp-export" onClick={onExport} disabled={!exportReady || exporting}>
        {exporting ? <Loader2 size={18} className="spin" /> : <FileDown size={18} />}
        {exporting ? "Préparation du rapport…" : "Télécharger le rapport de la parcelle"}
      </button>

      {/* 7. Le détail, pour qui veut creuser */}
      {!hideMore && (
      <section className="fp-more">
        <h3>Voir le détail</h3>
        <div className="fp-more-grid">
          {DETAILS.map((d) => {
            const Icon = d.icon;
            return (
              <button key={d.page} type="button" className="fp-more-item" onClick={() => onOpen(d.page)}>
                <Icon size={16} />
                <span>
                  <strong>{d.label}</strong>
                  <small>{d.desc}</small>
                </span>
                <ArrowRight size={15} className="fp-more-arrow" />
              </button>
            );
          })}
        </div>
      </section>
      )}

      <p className="fp-sources">
        Estimations TERRA à partir des données publiques de la parcelle : sols SoilGrids, climat Open-Meteo,
        rendements Agreste, aides selon les notices telepac 2025, équivalence voiture ADEME Impact CO₂ (0,142 kg CO₂e/km).
        À confirmer avec votre conseiller.
      </p>
    </article>
  );
}
