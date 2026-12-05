import { useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CloudRain, Droplets, Mountain, RefreshCw, Snowflake, Sprout, Thermometer } from "lucide-react";
import { isCompleteDiagnostic, type ParcelGeometry, type RiskIndicator, type SiteDiagnostic } from "../lib/types";
import { runDiagnostic } from "../../Soildata/diagnostic";
import { fetchForecast, type ForecastDay } from "../../Soildata/climate";
import { computeRisks } from "../lib/engine/risks";
import { assessCrop, type Suitability } from "../lib/engine/suitability";
import { CROPS, CROP_BY_ID, landEquivalentRatio } from "../lib/engine/crops";
import { evaluateOption } from "../lib/engine/economics";
import { centroidOf, doyToDate, eur, fmt } from "../lib/geo";
import { useStore } from "../lib/store";

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
/** Direction d'où vient le vent (rose à 8 secteurs). */
const windDir = (deg: number) => ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"][Math.round(((deg % 360) + 360) % 360 / 45) % 8];

export const riskColor = (s: number) => (s >= 75 ? "#c43d3d" : s >= 50 ? "#d0652a" : s >= 25 ? "#a8670f" : "#1f7a55");
const scoreColor = (s: number) => (s >= 75 ? "var(--ok)" : s >= 55 ? "var(--warn)" : "var(--danger)");

export type ParcelTab = "apercu" | "cultures" | "sol" | "meteo";
export const PARCEL_TABS: { id: ParcelTab; label: string }[] = [
  { id: "apercu", label: "Aperçu" },
  { id: "cultures", label: "Cultures" },
  { id: "sol", label: "Sol et climat" },
  { id: "meteo", label: "Météo" },
];

export function useDiagnostic(key: string | null, geometry: ParcelGeometry | null, cached?: SiteDiagnostic, onLoaded?: (d: SiteDiagnostic) => void) {
  const [diag, setDiag] = useState<SiteDiagnostic | null>(cached ?? null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!key || !geometry) return;
    if (isCompleteDiagnostic(cached) && nonce === 0) {
      setDiag(cached);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setDiag(null);
    runDiagnostic(geometry, (partial) => alive && setDiag(partial))
      .then((d) => {
        if (!alive) return;
        setDiag(d);
        onLoaded?.(d);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);
  return { diag, loading, refresh: () => setNonce((n) => n + 1) };
}

function useForecast(geometry: ParcelGeometry) {
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null);
  const [lon, lat] = centroidOf(geometry);
  useEffect(() => {
    setForecast(null);
    fetchForecast(lon, lat).then(setForecast).catch(() => setForecast([]));
  }, [lon, lat]);
  return forecast;
}

export function RiskList({ risks }: { risks: RiskIndicator[] }) {
  return (
    <div className="stack">
      {risks.map((r) => (
        <div key={r.id}>
          <div className="row between">
            <span style={{ fontWeight: 500 }}>{r.label}</span>
            <span className="small" style={{ color: riskColor(r.score), fontWeight: 600 }}>{r.level} · {r.score}/100</span>
          </div>
          <div className="risk-bar"><span style={{ width: `${Math.max(3, r.score)}%`, background: riskColor(r.score) }} /></div>
          <div className="small muted">{r.explanation}</div>
        </div>
      ))}
    </div>
  );
}

const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });

/**
 * Diagnostic d'une parcelle, découpé en onglets : aperçu (chiffres clés, risques, meilleures options),
 * cultures adaptées, sol et climat, météo à 7 jours.
 */
export default function Diagnostic({ diag, loading, geometry, irrigable, previousCropId, onRefresh, tab, onTab, soilExtra, overviewExtra }: {
  diag: SiteDiagnostic | null;
  loading: boolean;
  geometry: ParcelGeometry;
  irrigable: boolean;
  previousCropId?: string;
  onRefresh?: () => void;
  tab: ParcelTab;
  onTab: (t: ParcelTab) => void;
  /** Bloc ajouté en tête de l'onglet Sol (ex. analyse de laboratoire) */
  soilExtra?: React.ReactNode;
  /** Bloc ajouté en tête de l'aperçu (ex. historique, réglages de la parcelle) */
  overviewExtra?: React.ReactNode;
}) {
  const assumptions = useStore((s) => s.assumptions);
  const forecast = useForecast(geometry);
  const risks = useMemo(() => (diag ? computeRisks(diag) : []), [diag]);
  const ranking = useMemo(() => {
    if (!diag) return [];
    const suit: Record<string, Suitability> = Object.fromEntries(CROPS.map((c) => [c.id, assessCrop(c, diag, irrigable)]));
    const ctx = { parcelId: "x", name: "x", areaHa: 1, irrigable, previousCropId, suitability: suit };
    return CROPS.filter((c) => c.id !== "jachere_mellifere")
      .map((c) => ({ crop: c, suit: suit[c.id], ev: evaluateOption(ctx, c.id, irrigable && !!c.econ.irrigationMm, assumptions) }))
      .sort((a, b) => b.suit.score - a.suit.score || b.ev.marginPerHa - a.ev.marginPerHa);
  }, [diag, irrigable, previousCropId, assumptions]);

  if (!diag) {
    return (
      <div className="stack">

        <div className="row muted"><span className="loader" /> Analyse de la parcelle…</div>
        <p className="small muted">Sol (SoilGrids), climat sur 10 ans (ERA5 / NASA POWER) et relief (IGN). Les premiers résultats arrivent en quelques secondes.</p>
      </div>
    );
  }
  const { soil, climate, relief } = diag;
  const pending = loading ? (["soil", "climate", "relief"] as const).filter((k) => !diag[k]) : [];
  const pendingLabel = { soil: "sol", climate: "climat", relief: "relief" };
  const frostSoon = forecast?.filter((d) => d.frost) ?? [];
  const topRisks = [...risks].sort((a, b) => b.score - a.score);

  const status = (
    <>
      {pending.length > 0 && (
        <div className="alert info"><span className="loader" /> <span>Analyse en cours : {pending.map((k) => pendingLabel[k]).join(", ")}. Les résultats se complètent automatiquement.</span></div>
      )}
      {!loading && diag.errors.length > 0 && (
        <div className="alert err">
          <AlertTriangle size={14} />
          <span style={{ flex: 1 }}>Certaines sources n'ont pas répondu : {diag.errors.join(" · ")}</span>
          {onRefresh && <button className="btn sm" onClick={onRefresh}><RefreshCw size={13} /> Réessayer</button>}
        </div>
      )}
    </>
  );

  return (
    <div className="stack">
      {status}

      {tab === "apercu" && (
        <>
          {frostSoon.length > 0 && (
            <div className="alert"><Snowflake size={14} /> <span>Gel prévu : {frostSoon.map((d) => `${day(d.date)} (${fmt(d.tmin, 1)} °C)`).join(", ")}</span></div>
          )}
          <div className="stats">
            <div className="stat"><div className="k">Sol</div><div className="v">{soil ? soil.textureClass : "…"}</div></div>
            <div className="stat"><div className="k">pH</div><div className="v">{soil ? fmt(soil.ph, 1) : "…"}</div></div>
            <div className="stat"><div className="k">Pluie annuelle</div><div className="v">{climate ? fmt(climate.annualRainMm) : "…"}<small>mm</small></div></div>
            <div className="stat"><div className="k">Déficit d'été</div><div className="v">{climate ? fmt(climate.summerDeficitMm) : "…"}<small>mm</small></div></div>
            <div className="stat"><div className="k">Pente</div><div className="v">{relief ? fmt(relief.slopePct, 1) : "…"}<small>%</small></div></div>
            <div className="stat"><div className="k">Altitude</div><div className="v">{relief ? fmt(relief.elevationM) : "…"}<small>m</small></div></div>
          </div>

          <div className="section">
            <h3><Sprout size={15} /> Meilleures options</h3>
            {ranking.slice(0, 3).map(({ crop, suit, ev }) => <CropRow key={crop.id} label={crop.label} color={crop.color} score={suit.score} margin={ev.marginPerHa} />)}
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => onTab("cultures")}>Voir toutes les cultures</button>
          </div>

          <div className="section">
            <h3><AlertTriangle size={15} /> Risques climatiques</h3>
            {topRisks.length ? <RiskList risks={topRisks} /> : <span className="muted">Données insuffisantes.</span>}
          </div>
          {overviewExtra}
        </>
      )}

      {tab === "cultures" && (
        <div className="section">
          <p className="hint">Adéquation sol × climat × relief (sur 100) et marge brute estimée par hectare{irrigable ? ", parcelle irrigable" : ""}{CROP_BY_ID[previousCropId ?? ""] ? `, après ${CROP_BY_ID[previousCropId!].label.toLowerCase()}` : ""}. Survolez une culture pour le détail.</p>
          {ranking.slice(0, 16).map(({ crop, suit, ev }) => (
            <CropRow
              key={crop.id}
              label={crop.label}
              color={crop.color}
              score={suit.score}
              margin={ev.marginPerHa}
              tag={landEquivalentRatio(crop) ? `LER ${fmt(landEquivalentRatio(crop), 2)}` : undefined}
              blocked={ev.blocked ?? undefined}
              title={[...suit.factors.map((f) => `${f.label} : ${f.detail}`), ...ev.notes].filter(Boolean).join("\n")}
            />
          ))}
        </div>
      )}

      {tab === "sol" && (
        <>
          {soilExtra}
          {soil && (
            <div className="section">
              <h3><Droplets size={15} /> Sol</h3>
              <dl className="dl">
                <dt>Texture</dt><dd>{soil.textureClass}<div className="small muted">argile {fmt(soil.clayPct)} %, limon {fmt(soil.siltPct)} %, sable {fmt(soil.sandPct)} %</div></dd>
                {soil.coarseFragmentsPct != null && soil.coarseFragmentsPct >= 1 && <><dt>Cailloux</dt><dd>{fmt(soil.coarseFragmentsPct)} % du volume {soil.coarseFragmentsPct >= 15 ? <span className="small muted">(réserve en eau réduite d'autant)</span> : null}</dd></>}
                <dt>pH eau</dt><dd>{fmt(soil.ph, 1)} {soil.ph < 6 ? "(acide)" : soil.ph > 7.5 ? "(basique)" : "(neutre)"}</dd>
                <dt>Matière organique</dt><dd>≈ {fmt((soil.socGkg * 1.72) / 10, 1)} % <span className="small muted">({fmt(soil.socGkg, 1)} g C/kg)</span></dd>
                <dt>Azote total</dt><dd>{fmt(soil.nitrogenGkg, 2)} g/kg</dd>
                <dt>Densité</dt><dd>{fmt(soil.bulkDensity, 2)} kg/dm³{soil.bulkDensity > 1.55 ? " · compaction probable" : ""}</dd>
                {soil.cec != null && <><dt>CEC</dt><dd>{fmt(soil.cec, 1)} cmol(c)/kg</dd></>}
              </dl>
              <p className="src">{soil.source}. Estimation cartographique : une analyse de terre reste la référence.</p>
            </div>
          )}
          {climate && (
            <div className="section">
              <h3><CloudRain size={15} /> Climat {climate.periodLabel}</h3>
              <div style={{ height: 150, marginLeft: -8 }}>
                <ResponsiveContainer>
                  <ComposedChart data={climate.monthly.map((m) => ({ m: MONTHS[m.month - 1], pluie: Math.round(m.rainMm), etp: Math.round(m.et0Mm), t: +m.tMean.toFixed(1) }))}>
                    <CartesianGrid vertical={false} stroke="#eceeea" />
                    <XAxis dataKey="m" tick={{ fontSize: 11, fill: "#8b918d" }} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="mm" tick={{ fontSize: 11, fill: "#8b918d" }} width={34} axisLine={false} tickLine={false} />
                    <YAxis yAxisId="t" orientation="right" tick={{ fontSize: 11, fill: "#8b918d" }} width={26} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #e5e6e3", fontSize: 12 }} />
                    <Bar yAxisId="mm" dataKey="pluie" name="Pluie (mm)" fill="#7fb3d1" radius={[2, 2, 0, 0]} />
                    <Line yAxisId="mm" dataKey="etp" name="ETP (mm)" stroke="#d0652a" dot={false} strokeWidth={2} />
                    <Line yAxisId="t" dataKey="t" name="T moy (°C)" stroke="#111613" dot={false} strokeDasharray="4 3" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <dl className="dl" style={{ marginTop: 8 }}>
                <dt>Pluie</dt><dd>{fmt(climate.annualRainMm)} mm/an <span className="small muted">(avr.–sept. {fmt(climate.growingRainMm)} mm)</span></dd>
                <dt>ETP</dt><dd>{fmt(climate.annualEt0Mm)} mm/an <span className="small muted">(déficit d'été {fmt(climate.summerDeficitMm)} mm)</span></dd>
                <dt>Température</dt><dd>{fmt(climate.meanTempC, 1)} °C en moyenne</dd>
                <dt>Gel</dt><dd>{fmt(climate.frostDaysPerYear)} j/an <span className="small muted">(dernier {doyToDate(climate.lastSpringFrostDoy)}, premier {doyToDate(climate.firstAutumnFrostDoy)})</span></dd>
                <dt>Sommes de T°</dt><dd>{fmt(climate.gddWinterCrops)} °C·j <span className="small muted">(hiver)</span> · {fmt(climate.gddSummerCrops)} °C·j <span className="small muted">(été)</span></dd>
                <dt>Fortes chaleurs</dt><dd>{fmt(climate.heatDaysPerYear, 1)} j/an au-dessus de 32 °C</dd>
                {climate.sunshineHoursPerYear != null && <><dt>Ensoleillement</dt><dd>{fmt(climate.sunshineHoursPerYear)} h/an</dd></>}
                {climate.minExtremeC != null && climate.maxExtremeC != null && <><dt>Extrêmes</dt><dd>{fmt(climate.minExtremeC, 1)} °C · {fmt(climate.maxExtremeC, 1)} °C <span className="small muted">(sur 10 ans)</span></dd></>}
                {climate.maxConsecutiveDryDays != null && <><dt>Sécheresse</dt><dd>{fmt(climate.maxConsecutiveDryDays)} j sans pluie au plus long <span className="small muted">({fmt(climate.droughtEventsPerYear ?? 0, 1)} épisode(s) de 14 j/an)</span></dd></>}
                {climate.windMeanSpeedKmh != null && <><dt>Vent</dt><dd>{fmt(climate.windMeanSpeedKmh, 1)} km/h en moyenne{climate.windDominantDirDeg != null ? `, dominant ${windDir(climate.windDominantDirDeg)}` : ""}{climate.windMaxGustKmh != null && <span className="small muted"> (rafale max {fmt(climate.windMaxGustKmh)} km/h)</span>}</dd></>}
              </dl>
              <p className="src">{climate.source}</p>
            </div>
          )}
          {relief && (
            <div className="section">
              <h3><Mountain size={15} /> Relief</h3>
              <dl className="dl">
                <dt>Altitude</dt><dd>{fmt(relief.elevationM)} m</dd>
                <dt>Pente</dt><dd>{fmt(relief.slopePct, 1)} %</dd>
                <dt>Exposition</dt><dd>{relief.aspectLabel}{relief.aspectDeg != null ? ` (${fmt(relief.aspectDeg)}°)` : ""}</dd>
              </dl>
              <p className="src">{relief.source}</p>
            </div>
          )}
        </>
      )}

      {tab === "meteo" && (
        <div className="section">
          <h3><Thermometer size={15} /> Prévisions à 7 jours</h3>
          {forecast == null ? (
            <div className="row muted"><span className="loader" /> Chargement…</div>
          ) : forecast.length ? (
            <table className="t">
              <thead><tr><th>Jour</th><th className="num">Min</th><th className="num">Max</th><th className="num">Pluie</th><th className="num">ETP</th></tr></thead>
              <tbody>
                {forecast.map((d) => (
                  <tr key={d.date}>
                    <td>{new Date(`${d.date.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</td>
                    <td className="num" style={{ color: d.frost ? "var(--info)" : undefined, fontWeight: d.frost ? 600 : 400 }}>{fmt(d.tmin, 1)}°</td>
                    <td className="num">{fmt(d.tmax, 1)}°</td>
                    <td className="num">{fmt(d.rain, 1)} mm</td>
                    <td className="num">{fmt(d.et0, 1)} mm</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <span className="muted">Prévisions indisponibles pour le moment.</span>
          )}
          <p className="src">Open-Meteo (Météo-France AROME/ARPEGE, ECMWF).</p>
        </div>
      )}

      <p className="small muted" style={{ marginTop: 18 }}>Analyse du {new Date(diag.fetchedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}.</p>
    </div>
  );
}

function CropRow({ label, color, score, margin, tag, blocked, title }: { label: string; color: string; score: number; margin: number; tag?: string; blocked?: string; title?: string }) {
  return (
    <div className="crop-row" title={title}>
      <span className="name"><span className="swatch" style={{ background: color }} />{label}{tag && <span className="tag">{tag}</span>}</span>
      <span className="score" style={{ color: scoreColor(score) }}>{score}</span>
      <div className="score-bar"><span style={{ width: `${Math.max(3, score)}%`, background: scoreColor(score) }} /></div>
      <div className="sub"><span>{blocked ? <span style={{ color: "var(--danger)" }}>{blocked}</span> : "Marge brute estimée"}</span><span>{eur(margin)}/ha</span></div>
    </div>
  );
}
