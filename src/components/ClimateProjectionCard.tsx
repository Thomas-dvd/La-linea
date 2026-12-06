/**
 * Page « Climat 2050 » : climat de la parcelle aujourd'hui et projeté (2040 ou 2050), et associations
 * qui gagnent ou perdent leur place.
 */
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Droplets, ThermometerSun, TrendingUp } from "lucide-react";
import {
  compareClimateHorizons,
  type ClimateHorizon,
  type ParcelProfile,
} from "../../Recommendation";
import { fmt } from "../lib/geo";
import { arrondi } from "../lib/format";

/** Écart signé : « + » seulement s'il est positif, pour ne jamais afficher « +-3 » */
const ecart = (n: number, d = 0) => `${(arrondi(n, d) ?? 0) > 0 ? "+" : ""}${fmt(n, d)}`;

interface ClimateProjectionCardProps {
  profile: ParcelProfile;
}

export default function ClimateProjectionCard({ profile }: Readonly<ClimateProjectionCardProps>) {
  const [horizon, setHorizon] = useState<ClimateHorizon>("2050");
  const proj = compareClimateHorizons(profile, horizon);
  const d = proj.climateDeltas;

  const tempDiff = d.futureMeanTempC - d.todayMeanTempC;
  const deficitDiff = d.futureSummerDeficitMm - d.todaySummerDeficitMm;
  const enHausse = proj.risingAssociations.filter((a) => a.scoreDelta > 0);

  return (
    <section className="block-card climate-proj-card" aria-label="Projections climatiques TRACC">
      <div className="rot-head">
        <div>
          <h2 className="reco-title">
            <ThermometerSun size={17} className="comp-title-icon" />
            Projections climatiques ({proj.scenarioLabel})
          </h2>
          <p className="reco-sub">
            Les associations les mieux classées aujourd'hui et à l'horizon {horizon} sur cette parcelle
          </p>
          <p className="reco-sub">{proj.referenceLabel}</p>
        </div>

        <div className="horizon-switch" role="group" aria-label="Horizon TRACC">
          {(["2040", "2050"] as const).map((h) => (
            <button
              key={h}
              type="button"
              className={`horizon-btn ${horizon === h ? "is-active" : ""}`}
              onClick={() => setHorizon(h)}
            >
              Horizon {h}
            </button>
          ))}
        </div>
      </div>

      {/* Évolution climatique de la parcelle */}
      <div className="clim-deltas-grid">
        <div className="clim-delta-tile">
          <small>Température moyenne</small>
          <strong>
            {fmt(d.todayMeanTempC, 1)} °C → {fmt(d.futureMeanTempC, 1)} °C
          </strong>
          <span className="clim-badge is-warm">{ecart(tempDiff, 1)} °C</span>
        </div>

        <div className="clim-delta-tile">
          <small>Pluies d'été (juin à août)</small>
          <strong>
            {fmt(d.todaySummerRainMm, 0)} → {fmt(d.futureSummerRainMm, 0)} mm
          </strong>
          <span className="clim-badge is-warn">
            {ecart(d.futureSummerRainMm - d.todaySummerRainMm, 0)} mm
          </span>
        </div>

        <div className="clim-delta-tile">
          <small>Déficit hydrique estival</small>
          <strong>
            {fmt(d.todaySummerDeficitMm, 0)} → {fmt(d.futureSummerDeficitMm, 0)} mm
          </strong>
          <span className="clim-badge is-warn">{ecart(deficitDiff, 0)} mm</span>
        </div>

        <div className="clim-delta-tile">
          <small>Chaleur (&gt;32 °C) / Gel</small>
          <strong>
            {d.todayHeatDays}→{d.futureHeatDays} j · {d.todayFrostDays}→{d.futureFrostDays} j
          </strong>
          <span className="clim-badge is-neutral">
            Plus longue période sans pluie : {d.todayDryDaysMax} → {d.futureDryDaysMax}{"\u00a0"}j
          </span>
        </div>
      </div>

      {/* Comparaison côte à côte : Aujourd'hui vs 2040/2050 */}
      <div className="clim-compare-cols">
        <div className="clim-col">
          <h3>Les 3 meilleures aujourd'hui</h3>
          <div className="clim-rank-list">
            {proj.todayTop3.map((item, idx) => (
              <div key={item.id} className="clim-rank-card">
                <div className="clim-rank-head">
                  <span className="rank-num">#{idx + 1}</span>
                  <strong>{item.name}</strong>
                  <span className="score-pill">{item.todayScore}/100</span>
                </div>
                <div className="clim-rank-meta">
                  <span>En {horizon} : {item.futureScore}/100</span>
                  <span className={`delta-chip ${item.scoreDelta >= 0 ? "is-up" : "is-down"}`}>
                    {item.scoreDelta >= 0 ? "+" : ""}
                    {item.scoreDelta} pts
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="clim-col">
          <h3>Les 3 meilleures en {horizon}</h3>
          <div className="clim-rank-list">
            {proj.futureTop3.map((item, idx) => (
              <div key={item.id} className="clim-rank-card is-future">
                <div className="clim-rank-head">
                  <span className="rank-num">#{idx + 1}</span>
                  <strong>{item.name}</strong>
                  <span className="score-pill">{item.futureScore}/100</span>
                </div>
                <div className="clim-rank-meta">
                  <span>
                    {item.todayRank ? `Était #${item.todayRank}` : "Nouveau parmi les 3 premières"}
                  </span>
                  {/* « +0 pts » n'apporte rien à côté de « Nouveau dans le Top 3 » */}
                  {(item.todayRank || item.scoreDelta !== 0) && (
                    <span className={`delta-chip ${item.scoreDelta >= 0 ? "is-up" : "is-down"}`}>
                      {item.scoreDelta >= 0 ? "+" : ""}
                      {item.scoreDelta} pts
                    </span>
                  )}
                  {item.irrigationDeltaMm > 5 && (
                    <span className="clim-irr">
                      <Droplets size={12} />+{item.irrigationDeltaMm} mm d'irrigation
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Associations gagnantes et fragilisées */}
      <div className="clim-shifts">
        {/* N'afficher que les notes en hausse stricte : une baisse de 1 point n'est pas « favorisée » */}
        <div className="clim-shift-box is-rising">
            <h4>
              <ArrowUpRight size={14} />
              Associations favorisées en {horizon}
            </h4>
            {enHausse.length === 0 ? (
              <p className="clim-shift-empty">Aucune association ne gagne de points sur cette parcelle en {horizon}.</p>
            ) : (
            <ul>
              {enHausse.map((a) => (
                <li key={a.id}>
                  <strong>{a.name}</strong> : {a.todayScore} → {a.futureScore}/100 (
                  {a.scoreDelta >= 0 ? "+" : ""}
                  {a.scoreDelta} pts)
                </li>
              ))}
            </ul>
            )}
          </div>

        {proj.decliningAssociations.length > 0 && (
          <div className="clim-shift-box is-declining">
            <h4>
              <ArrowDownRight size={14} />
              Associations plus vulnérables en {horizon}
            </h4>
            <ul>
              {proj.decliningAssociations.map((a) => (
                <li key={a.id}>
                  <strong>{a.name}</strong> : {a.todayScore} → {a.futureScore}/100 ({a.scoreDelta} pts)
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="clim-summary">
        <TrendingUp size={15} />
        <p>{proj.adaptationSummary}</p>
      </div>
    </section>
  );
}
