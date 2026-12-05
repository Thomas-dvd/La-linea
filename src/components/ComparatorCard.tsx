import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Flower2,
  Scale,
  ShieldCheck,
  Sprout,
  TrendingUp,
} from "lucide-react";
import type { AssociationRecommendation, RecommendationResult } from "../../Recommendation";
import { fmt } from "../lib/geo";

interface ComparatorCardProps {
  result: RecommendationResult;
  surfaceHa: number;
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

function computeComparison(
  assoc: AssociationRecommendation,
  surfaceHa: number,
  currentProfitHa: number,
  currentFertilizerHa: number,
  currentPesticideHa: number,
) {
  const lerMid = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;
  const lerGainPct = Math.max(0, lerMid - 1);

  // Économies estimées sur les intrants selon les scores de synergie (plafonnées de façon réaliste)
  const nSavingRate = Math.min(0.65, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.6);
  const pSavingRate = Math.min(0.55, (assoc.synergy_breakdown.pest_protection / 100) * 0.5);

  const fertilizerSavedHa = Math.round(currentFertilizerHa * nSavingRate);
  const pesticideSavedHa = Math.round(currentPesticideHa * pSavingRate);
  const projectedFertilizerHa = Math.max(0, currentFertilizerHa - fertilizerSavedHa);
  const projectedPesticideHa = Math.max(0, currentPesticideHa - pesticideSavedHa);

  // Surcoût modéré de semences/tri en mélange (~45 €/ha) compensé par le LER et les économies d'intrants
  const extraSeedSortHa = 45;
  const yieldGainHa = Math.round(currentProfitHa * lerGainPct * 0.7);
  const projectedProfitHa = Math.max(
    0,
    Math.round(currentProfitHa + yieldGainHa + fertilizerSavedHa + pesticideSavedHa - extraSeedSortHa),
  );
  const profitDeltaHa = projectedProfitHa - currentProfitHa;

  const totalCurrent = Math.round(currentProfitHa * surfaceHa);
  const totalProjected = Math.round(projectedProfitHa * surfaceHa);
  const totalDelta = totalProjected - totalCurrent;

  const rows: ComparisonRow[] = [
    {
      id: "profit",
      label: "Bénéfice net estimé",
      currentText: `${fmt(currentProfitHa, 0)} €/ha`,
      projectedText: `${fmt(projectedProfitHa, 0)} €/ha`,
      deltaText: `${profitDeltaHa >= 0 ? "+" : ""}${fmt(profitDeltaHa, 0)} €/ha`,
      positive: profitDeltaHa >= 0,
      icon: TrendingUp,
      note: `Gain de productivité combinée (LER ${assoc.estimated_ler.min}–${assoc.estimated_ler.max}) + économies d'intrants, déduction faite d'un surcoût semences/tri estimé à ${extraSeedSortHa} €/ha.`,
      details:
        `Le gain économique ne vient pas seulement du rendement supplémentaire (+${Math.round(lerGainPct * 100)} % de LER en moyenne), mais aussi de la baisse des charges d'engrais (-${fmt(fertilizerSavedHa, 0)} €/ha) et de phytos (-${fmt(pesticideSavedHa, 0)} €/ha). ` +
        `Un forfait de ${extraSeedSortHa} €/ha est déduit pour couvrir l'achat de semences associées et le tri éventuel à la récolte.`,
    },
    {
      id: "fertilizer",
      label: "Engrais & azote",
      currentText: `${fmt(currentFertilizerHa, 0)} €/ha`,
      projectedText: `${fmt(projectedFertilizerHa, 0)} €/ha`,
      deltaText: `-${fmt(fertilizerSavedHa, 0)} €/ha (-${Math.round(nSavingRate * 100)} %)`,
      positive: true,
      icon: Sprout,
      note: `Économie liée à la fixation symbiotique et à la complémentarité racinaire (score azote ${assoc.synergy_breakdown.nitrogen_facilitation}/100).`,
      details:
        `En plus de l'économie financière directe, réduire les apports d'azote minéral diminue les émissions de protoxyde d'azote (N₂O), limite le lessivage des nitrates vers les nappes et préserve la vie biologique du sol.`,
    },
    {
      id: "pesticide",
      label: "Pesticides & phytos",
      currentText: `${fmt(currentPesticideHa, 0)} €/ha`,
      projectedText: `${fmt(projectedPesticideHa, 0)} €/ha`,
      deltaText: `-${fmt(pesticideSavedHa, 0)} €/ha (-${Math.round(pSavingRate * 100)} %)`,
      positive: true,
      icon: ShieldCheck,
      note: `Réduction des traitements grâce à l'effet barrière contre les maladies/ravageurs et à la couverture contre les adventices (score ${assoc.synergy_breakdown.pest_protection}/100).`,
      details:
        `La baisse des traitements phytosanitaires réduit l'Indice de Fréquence de Traitement (IFT), protège les insectes pollinisateurs et les auxiliaires naturels (carabes, syrphes) et améliore la qualité de l'eau.`,
    },
    {
      id: "resilience",
      label: "Stabilité & biodiversité",
      currentText: "Monoculture standard",
      projectedText: `${assoc.species.length} espèces associées`,
      deltaText: `Résilience ${assoc.synergy_breakdown.resilience}/100`,
      positive: true,
      icon: Flower2,
      note: `Moins de risque de perte totale en cas d'aléa climatique et gain direct pour les auxiliaires, pollinisateurs et la structure du sol.`,
      details:
        `Sur le plan écologique et climatique, associer ${assoc.species.length} espèces offre un couvert continu qui protège le sol de l'érosion, stocke davantage de carbone organique et sécurise la récolte même si une des espèces souffre d'un aléa météo.`,
    },
  ];

  return {
    totalCurrent,
    totalProjected,
    totalDelta,
    rows,
  };
}

export default function ComparatorCard({ result, surfaceHa }: ComparatorCardProps) {
  const top3 = result.top_associations.slice(0, 3);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  const [profitHa, setProfitHa] = useState("450");
  const [fertilizerHa, setFertilizerHa] = useState("180");
  const [pesticideHa, setPesticideHa] = useState("140");

  useEffect(() => {
    setSelectedIdx(0);
  }, [result]);

  const selected = top3[selectedIdx] ?? top3[0];
  if (!selected) return null;

  const numProfit = Math.max(0, Number(profitHa) || 0);
  const numFert = Math.max(0, Number(fertilizerHa) || 0);
  const numPest = Math.max(0, Number(pesticideHa) || 0);

  const comparison = computeComparison(selected, surfaceHa, numProfit, numFert, numPest);

  return (
    <section className="block-card comp-card" aria-label="Comparatif économique et agronomique">
      <div className="comp-head">
        <div>
          <h2 className="reco-title">
            <Scale size={18} className="comp-title-icon" />
            Comparatif Actuel vs Culture Mixte
          </h2>
          <p className="reco-sub">
            Renseignez les chiffres actuels de votre parcelle ({fmt(surfaceHa, 2)} ha) pour estimer le gain potentiel
          </p>
        </div>
      </div>

      <div className="comp-inputs">
        <label className="comp-field">
          <span>Bénéfice net actuel (€/ha)</span>
          <input
            type="number"
            min={0}
            step={10}
            value={profitHa}
            onChange={(e) => setProfitHa(e.target.value)}
          />
        </label>

        <label className="comp-field">
          <span>Coût engrais actuel (€/ha)</span>
          <input
            type="number"
            min={0}
            step={10}
            value={fertilizerHa}
            onChange={(e) => setFertilizerHa(e.target.value)}
          />
        </label>

        <label className="comp-field">
          <span>Coût pesticides actuel (€/ha)</span>
          <input
            type="number"
            min={0}
            step={10}
            value={pesticideHa}
            onChange={(e) => setPesticideHa(e.target.value)}
          />
        </label>

        <label className="comp-field">
          <span>Association comparée</span>
          <select
            value={selectedIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
          >
            {top3.map((a, idx) => (
              <option key={a.id} value={idx}>
                #{idx + 1} {a.name} ({a.score}/100)
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="comp-banner">
        <div>
          <span className="comp-banner-label">Projection sur {fmt(surfaceHa, 2)} ha</span>
          <strong className="comp-banner-value">
            {fmt(comparison.totalProjected, 0)} €{" "}
            <small>contre {fmt(comparison.totalCurrent, 0)} € actuellement</small>
          </strong>
        </div>
        <span className={`comp-delta-pill ${comparison.totalDelta >= 0 ? "is-pos" : "is-neg"}`}>
          <ArrowUpRight size={15} />
          {comparison.totalDelta >= 0 ? "+" : ""}
          {fmt(comparison.totalDelta, 0)} € / an
        </span>
      </div>

      <div className="comp-grid">
        {comparison.rows.map((row) => {
          const Icon = row.icon;
          const isOpen = Boolean(expandedRows[row.id]);
          return (
            <article key={row.id} className="comp-row-card">
              <div className="comp-row-head">
                <div className="gain-card-label">
                  <Icon size={15} />
                  <strong>{row.label}</strong>
                </div>
                <span className={`gain-pill ${row.positive ? "tone-high" : "tone-mid"}`}>
                  {row.deltaText}
                </span>
              </div>

              <div className="comp-vs">
                <div>
                  <small>Actuel</small>
                  <span>{row.currentText}</span>
                </div>
                <div className="comp-vs-arrow">→</div>
                <div>
                  <small>Avec mixte</small>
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
