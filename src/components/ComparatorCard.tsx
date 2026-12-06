/**
 * Page « Comparatif » : l'association retenue face à la culture principale seule (valeurs calculées ou
 * saisies), en marge, engrais, phytos et effets agronomiques, avec en repère la culture déclarée au RPG
 * quand elle est connue et chiffrée.
 */
import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Flower2,
  Scale,
  ShieldCheck,
  Sprout,
  TrendingUp,
  Wheat,
} from "lucide-react";
import {
  estimateAssociationEconomics,
  type AssociationEconomics,
  type AssociationRecommendation,
  type ParcelProfile,
  type RecommendationResult,
} from "../../Recommendation";
import { fmt } from "../lib/geo";
import { comparaisonsMarge, cultureSeule, HYPOTHESES_DEFAUT, type ComparaisonMarge } from "../lib/decision";
import { seul } from "../lib/secheresse";

interface ComparatorCardProps {
  profile: ParcelProfile;
  result: RecommendationResult;
  surfaceHa: number;
  /** Association retenue par l'agriculteur (en-tête) : c'est elle qui est comparée */
  assoc?: AssociationRecommendation | null;
}

interface ComparisonRow {
  id: string;
  label: string;
  currentText: string;
  projectedText: string;
  deltaText: string;
  positive: boolean;
  note: string;
  details: string;
  icon: typeof TrendingUp;
}

function buildComparisonRows(
  assoc: AssociationRecommendation,
  econ: AssociationEconomics,
  currentProfitHa: number,
  currentFertilizerHa: number,
  currentPesticideHa: number,
) {
  const profitDeltaHa = econ.grossMarginEurHa - currentProfitHa;
  const fertDeltaHa = currentFertilizerHa - econ.costs.fertilizerEurHa;
  const phytoDeltaHa = currentPesticideHa - econ.costs.phytoEurHa;

  const rows: ComparisonRow[] = [
    {
      id: "profit",
      label: "Marge brute estimée",
      currentText: `${fmt(currentProfitHa, 0)} €/ha`,
      projectedText: `${fmt(econ.grossMarginEurHa, 0)} €/ha`,
      deltaText: `${profitDeltaHa >= 0 ? "+" : ""}${fmt(profitDeltaHa, 0)} €/ha`,
      positive: profitDeltaHa >= 0,
      icon: TrendingUp,
      note: `Produit brut ${fmt(econ.grossRevenueEurHa, 0)} €/ha (${fmt(econ.totalYieldQha, 1)} q/ha) moins ${fmt(econ.costs.totalOperationalEurHa, 0)} €/ha de charges opérationnelles estimées.`,
      details:
        `Calcul basé sur le maintien du rendement en sec (bilan hydrique FAO-56, réponse du rendement FAO-33) de la parcelle, le facteur régional ${econ.agresteZone} (×${fmt(econ.agresteFactor, 2)}), des prix moyens indicatifs 2024-2026 et le LER estimé (${fmt(econ.lerMid, 2)}). ` +
        `Les charges incluent semences (${fmt(econ.costs.seedsEurHa, 0)} €), engrais (${fmt(econ.costs.fertilizerEurHa, 0)} €), phytos (${fmt(econ.costs.phytoEurHa, 0)} €), triage (${fmt(econ.costs.sortingEurHa, 0)} €) et passage de semis supplémentaire (${fmt(econ.costs.mechanizationEurHa, 0)} €). La mécanisation de base n'entre pas dans une marge brute.`,
    },
    {
      id: "fertilizer",
      label: "Engrais et azote",
      currentText: `${fmt(currentFertilizerHa, 0)} €/ha`,
      projectedText: `${fmt(econ.costs.fertilizerEurHa, 0)} €/ha`,
      deltaText:
        fertDeltaHa >= 0
          ? `-${fmt(fertDeltaHa, 0)} €/ha (-${econ.nSavingRatePct} %)`
          : `+${fmt(Math.abs(fertDeltaHa), 0)} €/ha`,
      positive: fertDeltaHa >= 0,
      icon: Sprout,
      note: `Base culture pure principale (${fmt(econ.pureBaselineCosts.fertilizerEurHa, 0)} €/ha) réduite de ${econ.nSavingRatePct} % (estimation : fixation symbiotique, d'après les fermes DEPHY).`,
      details:
        `En plus de l'économie financière estimée, réduire les apports d'azote minéral peut diminuer les émissions de protoxyde d'azote (N₂O), limiter le lessivage des nitrates vers les nappes et favoriser la vie biologique du sol.`,
    },
    {
      id: "pesticide",
      label: "Pesticides et phytos",
      currentText: `${fmt(currentPesticideHa, 0)} €/ha`,
      projectedText: `${fmt(econ.costs.phytoEurHa, 0)} €/ha`,
      deltaText:
        phytoDeltaHa >= 0
          ? `-${fmt(phytoDeltaHa, 0)} €/ha (-${econ.pSavingRatePct} %)`
          : `+${fmt(Math.abs(phytoDeltaHa), 0)} €/ha`,
      positive: phytoDeltaHa >= 0,
      icon: ShieldCheck,
      note: `Base culture pure (${fmt(econ.pureBaselineCosts.phytoEurHa, 0)} €/ha) réduite de ${econ.pSavingRatePct} % (estimation d'après les fermes DEPHY : effet barrière et couverture anti-adventices, à confirmer selon la pression de l'année).`,
      details:
        `Moins de traitements phytosanitaires, c'est un indice de fréquence de traitement (IFT) plus bas et un effet favorable possible sur les pollinisateurs, les auxiliaires naturels (carabes, syrphes) et la qualité de l'eau.`,
    },
    {
      id: "resilience",
      label: "Stabilité et biodiversité",
      currentText: "Culture seule",
      projectedText: `${assoc.species.length} espèces associées`,
      deltaText: `Résilience ${assoc.synergy_breakdown.resilience}/100`,
      positive: true,
      icon: Flower2,
      note: `Risque réparti entre espèces en cas d'aléa climatique ; bénéfices possibles pour les auxiliaires, les pollinisateurs et la structure du sol (indicateur qualitatif).`,
      details:
        `Sur le plan écologique et climatique, associer ${assoc.species.length} espèces peut offrir un couvert plus continu qui limite l'érosion, peut favoriser le stockage de carbone organique et limite les pertes si une des espèces souffre d'un aléa météo.`,
    },
  ];

  return rows;
}

/** Écart signé en euros, par hectare et sur la surface : « +120 €/ha (+1 320 €/an) » */
function texteEcart(c: ComparaisonMarge): string {
  const signe = (x: number) => (x >= 0 ? "+" : "");
  return `${signe(c.ecartHa)}${fmt(c.ecartHa, 0)} €/ha (${signe(c.ecartTotalEur)}${fmt(c.ecartTotalEur, 0)} €/an)`;
}

/**
 * Les repères de la marge du mélange : la culture déclarée au RPG quand elle est connue et chiffrée, puis la
 * culture principale seule. Chiffres du moteur, indépendants des valeurs saisies plus haut.
 */
function ComparaisonsReference({ comparaisons }: Readonly<{ comparaisons: ComparaisonMarge[] }>) {
  if (comparaisons.length === 0) return null;
  const enPlace = comparaisons.find((c) => c.kind === "culture_en_place");
  const autre = enPlace && comparaisons.some((c) => c.kind === "principale_seule");
  return (
    <div className="comp-refs" aria-label="Repères de comparaison">
      <span className="comp-refs-title">Marge du mélange comparée, chiffres calculés par TERRA</span>
      <ul>
        {comparaisons.map((c) => (
          <li key={c.kind}>
            <span>
              {c.titre} : <strong>{c.libelle}</strong>
              <small>
                {fmt(c.margeRefHa, 0)} €/ha de marge brute
                {c.rendementNonAjuste ? ", rendement moyen national non ajusté à cette parcelle" : ""}
              </small>
              {c.note ? <small>{c.note}</small> : null}
            </span>
            <span className={`comp-refs-delta ${c.ecartHa >= 0 ? "is-pos" : "is-neg"}`}>{texteEcart(c)}</span>
          </li>
        ))}
      </ul>
      <p className="comp-refs-note">
        {enPlace
          ? autre
            ? "La culture en place tourne dans la rotation : le mélange ne la remplace pas forcément. La culture principale seule compare à place égale dans la rotation ; le bandeau et le détail ci-dessous partent de ce second repère (ou de vos chiffres saisis)."
            : "Le bandeau et le détail ci-dessous partent de ce repère (ou de vos chiffres saisis)."
          : "Culture en place inconnue ou sans référence économique au RPG : seul le repère de la culture principale seule est chiffré."}
      </p>
    </div>
  );
}

export default function ComparatorCard({ profile, result, surfaceHa, assoc }: Readonly<ComparatorCardProps>) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  // null = valeur calculée sur ce champ (culture principale seule) ; une saisie la remplace
  const [profitHa, setProfitHa] = useState<string | null>(null);
  const [fertilizerHa, setFertilizerHa] = useState<string | null>(null);
  const [pesticideHa, setPesticideHa] = useState<string | null>(null);

  const selected = assoc ?? result.top_associations[0];

  // Autre association ou autre parcelle : on repart des valeurs calculées
  useEffect(() => {
    setProfitHa(null);
    setFertilizerHa(null);
    setPesticideHa(null);
  }, [result, selected?.id]);
  if (!selected) return null;

  const econ = estimateAssociationEconomics(selected, profile, surfaceHa);
  // Même base que le verdict : la culture principale seule, chiffrée par le moteur sur ce champ
  const seule = cultureSeule(selected, profile);
  const defProfit = seule ? seule.margeHa : HYPOTHESES_DEFAUT.profitHa;
  const defFert = seule ? econ.pureBaselineCosts.fertilizerEurHa : HYPOTHESES_DEFAUT.engraisHa;
  const defPest = seule ? econ.pureBaselineCosts.phytoEurHa : HYPOTHESES_DEFAUT.phytosHa;
  const valeur = (saisie: string | null, def: number) =>
    saisie === null ? def : Math.max(0, Number(saisie) || 0);
  const numProfit = valeur(profitHa, defProfit);
  const numFert = valeur(fertilizerHa, defFert);
  const numPest = valeur(pesticideHa, defPest);
  // Base de comparaison : la culture principale seule chiffrée sur ce champ (pas forcément la culture en place),
  // ou les chiffres saisis par l'agriculteur
  const nomRef = seule ? `${seule.espece} ${seul(seule.espece)}` : "Culture seule";
  const saisi = profitHa !== null || fertilizerHa !== null || pesticideHa !== null;
  const libelleRef = saisi ? "Vos chiffres" : `${nomRef} (référence)`;
  const rows = buildComparisonRows(selected, econ, numProfit, numFert, numPest);
  const comparaisons = comparaisonsMarge(econ, surfaceHa);

  const totalCurrent = Math.round(numProfit * surfaceHa);
  const totalProjected = econ.grossMarginTotalEur;
  const totalDelta = totalProjected - totalCurrent;

  return (
    <section className="block-card comp-card" aria-label="Comparatif économique et agronomique">
      <div className="comp-head">
        <div>
          <h2 className="reco-title">
            <Scale size={18} className="comp-title-icon" />
            Rendement et marge brute estimés
          </h2>
          <p className="reco-sub">
            Bilan hydrique FAO-56 et réponse du rendement FAO-33 · {econ.agresteZone} · prix moyens indicatifs 2024-2026 ({fmt(surfaceHa, 2)} ha)
          </p>
        </div>
      </div>

      <div className="comp-inputs">
        <label className="comp-field">
          <span>{profitHa === null ? `Marge ${nomRef.toLowerCase()} (€/ha)` : "Votre marge (€/ha)"}</span>
          <input
            type="number"
            min={0}
            step={10}
            value={profitHa ?? String(Math.round(defProfit))}
            onChange={(e) => setProfitHa(e.target.value)}
          />
        </label>

        <label className="comp-field">
          <span>{fertilizerHa === null ? `Coût engrais ${nomRef.toLowerCase()} (€/ha)` : "Votre coût engrais (€/ha)"}</span>
          <input
            type="number"
            min={0}
            step={10}
            value={fertilizerHa ?? String(Math.round(defFert))}
            onChange={(e) => setFertilizerHa(e.target.value)}
          />
        </label>

        <label className="comp-field">
          <span>{pesticideHa === null ? `Coût pesticides ${nomRef.toLowerCase()} (€/ha)` : "Votre coût pesticides (€/ha)"}</span>
          <input
            type="number"
            min={0}
            step={10}
            value={pesticideHa ?? String(Math.round(defPest))}
            onChange={(e) => setPesticideHa(e.target.value)}
          />
        </label>

      </div>

      {/* Détail des rendements estimés q/ha (FAO-33 x Agreste) & prix */}
      <div className="econ-yield-box">
        <div className="econ-yield-head">
          <div className="gain-card-label">
            <Wheat size={15} />
            <strong>Estimation des rendements sur la parcelle</strong>
          </div>
          <span className="tag">
            Total {fmt(econ.totalYieldQha, 1)} q/ha · Produit brut {fmt(econ.grossRevenueEurHa, 0)} €/ha
          </span>
        </div>

        <div className="econ-table-wrap">
          <table className="econ-table">
            <thead>
              <tr>
                <th>Espèce</th>
                <th>Maintien du rendement (FAO-33)</th>
                <th>Rendement pur</th>
                <th>Rendement mélange</th>
                <th>Prix</th>
                <th>Produit</th>
              </tr>
            </thead>
            <tbody>
              {econ.speciesBreakdown.map((sp) => (
                <tr key={sp.speciesId}>
                  <td>
                    <strong>{sp.commonName}</strong>
                    <span className="econ-role">{sp.role}</span>
                  </td>
                  <td className="tnum" data-label="Maintien du rendement (FAO-33)">{sp.waterRetentionPct} %</td>
                  <td className="tnum" data-label="Rendement pur">{fmt(sp.pureYieldQha, 1)} q/ha</td>
                  <td className="tnum" data-label="Rendement mélange">
                    {sp.harvested ? `${fmt(sp.mixYieldQha, 1)} q/ha` : "Couvert / gélive"}
                  </td>
                  <td className="tnum" data-label="Prix">{sp.harvested ? `${fmt(sp.priceEurPerT, 0)} €/t` : "n.d."}</td>
                  <td className="tnum" data-label="Produit">
                    <strong>{sp.harvested ? `${fmt(sp.revenueEurHa, 0)} €/ha` : "0 €"}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="econ-costs-strip">
          <span>Semences : <strong>{fmt(econ.costs.seedsEurHa, 0)} €/ha</strong></span>
          <span>Engrais : <strong>{fmt(econ.costs.fertilizerEurHa, 0)} €/ha</strong></span>
          <span>Phytos : <strong>{fmt(econ.costs.phytoEurHa, 0)} €/ha</strong></span>
          <span>Triage : <strong>{fmt(econ.costs.sortingEurHa, 0)} €/ha</strong></span>
          <span>Semis en deux passages : <strong>{fmt(econ.costs.mechanizationEurHa, 0)} €/ha</strong></span>
          <span>Total charges : <strong>{fmt(econ.costs.totalOperationalEurHa, 0)} €/ha</strong></span>
        </div>
      </div>

      <div className="comp-banner">
        <div>
          <span className="comp-banner-label">Marge brute estimée sur {fmt(surfaceHa, 2)} ha, par an</span>
          <strong className="comp-banner-value">
            {fmt(totalProjected, 0)} €{" "}
            <small>contre {fmt(totalCurrent, 0)} € {saisi ? "avec vos chiffres" : `pour ${nomRef.toLowerCase()} (référence)`}</small>
          </strong>
        </div>
        <span
          className={`comp-delta-pill ${totalDelta >= 0 ? "is-pos" : "is-neg"}`}
          style={totalDelta < 0 ? { background: "var(--danger-soft)", color: "var(--danger)" } : undefined}
        >
          {totalDelta >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
          {totalDelta >= 0 ? "+" : ""}
          {fmt(totalDelta, 0)} € / an
        </span>
      </div>

      <ComparaisonsReference comparaisons={comparaisons} />

      <div className="comp-grid">
        {rows.map((row) => {
          const Icon = row.icon;
          const isOpen = Boolean(expandedRows[row.id]);
          return (
            <article key={row.id} className="comp-row-card">
              <div className="comp-row-head">
                <div className="gain-card-label">
                  <Icon size={15} />
                  <strong>{row.label}</strong>
                </div>
                <span
                  className={`gain-pill ${row.positive ? "tone-high" : "tone-mid"}`}
                  style={
                    row.id === "profit"
                      ? {
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          ...(row.positive ? {} : { background: "var(--danger-soft)", color: "var(--danger)" }),
                        }
                      : undefined
                  }
                >
                  {row.id === "profit" && (row.positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />)}
                  {row.deltaText}
                </span>
              </div>

              <div className="comp-vs">
                <div>
                  <small>{libelleRef}</small>
                  <span>{row.currentText}</span>
                </div>
                <div className="comp-vs-arrow">→</div>
                <div>
                  <small>Avec la culture mixte</small>
                  <strong>{row.projectedText}</strong>
                </div>
              </div>

              <p className="gain-summary">{row.note}</p>
              {isOpen && <p className="gain-details">{row.details}</p>}
              <button
                type="button"
                className="gain-more-btn"
                onClick={() =>
                  setExpandedRows((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                }
                aria-expanded={isOpen}
              >
                {isOpen ? "Réduire" : "En savoir plus"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
