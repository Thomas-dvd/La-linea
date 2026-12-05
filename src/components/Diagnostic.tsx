import { useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CloudRain, Droplets, Mountain, RefreshCw, Snowflake, Sprout, Thermometer } from "lucide-react";
import type { ParcelGeometry, RiskIndicator, SiteDiagnostic } from "../lib/types";
import { runDiagnostic } from "../lib/data/diagnostic";
import { fetchForecast, type ForecastDay } from "../lib/data/climate";
import { computeRisks } from "../lib/engine/risks";
import { assessCrop, type Suitability } from "../lib/engine/suitability";
import { CROPS, CROP_BY_ID, landEquivalentRatio } from "../lib/engine/crops";
import { evaluateOption } from "../lib/engine/economics";
import { centroidOf, doyToDate, eur, fmt } from "../lib/geo";
import { useStore } from "../lib/store";

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const riskColor = (s: number) => (s >= 75 ? "#b3412e" : s >= 50 ? "#d9622b" : s >= 25 ? "#c98a12" : "#1DA57C");

export function useDiagnostic(key: string | null, geometry: ParcelGeometry | null, cached?: SiteDiagnostic, onLoaded?: (d: SiteDiagnostic) => void) {
  const [diag, setDiag] = useState<SiteDiagnostic | null>(cached ?? null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!key || !geometry) return;
    if (cached && nonce === 0) {
      setDiag(cached);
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

export default function Diagnostic({ diag, loading, geometry, irrigable, previousCropId, onRefresh }: {
  diag: SiteDiagnostic | null; loading: boolean; geometry: ParcelGeometry; irrigable: boolean; previousCropId?: string; onRefresh?: () => void;
}) {
  const assumptions = useStore((s) => s.assumptions);
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null);
  const [lon, lat] = centroidOf(geometry);
  useEffect(() => {
    setForecast(null);
    fetchForecast(lon, lat).then(setForecast).catch(() => setForecast([]));
  }, [lon, lat]);

  const risks = useMemo(() => (diag ? computeRisks(diag) : []), [diag]);
  const ranking = useMemo(() => {
    if (!diag) return [];
    const suit: Record<string, Suitability> = Object.fromEntries(CROPS.map((c) => [c.id, assessCrop(c, diag, irrigable)]));
    const ctx = { parcelId: "x", name: "x", areaHa: 1, irrigable, previousCropId, suitability: suit };
    return CROPS.filter((c) => c.id !== "jachere_mellifere")
      .map((c) => {
        const ev = evaluateOption(ctx, c.id, irrigable && !!c.econ.irrigationMm, assumptions);
        return { crop: c, suit: suit[c.id], ev };
      })
      .sort((a, b) => b.suit.score - a.suit.score || b.ev.marginPerHa - a.ev.marginPerHa);
  }, [diag, irrigable, previousCropId, assumptions]);

  if (!diag) {
    return (
      <div className="card row"><span className="loader" /> Diagnostic en cours : sol (SoilGrids), climat 10 ans (ERA5 / NASA POWER), relief (IGN RGE ALTI)…</div>
    );
  }
  const { soil, climate, relief } = diag;
  const pending = loading ? (["soil", "climate", "relief"] as const).filter((k) => !diag[k]) : [];
  const pendingLabel = { soil: "sol (SoilGrids, jusqu'à ~1 min)", climate: "climat", relief: "relief" };
  const frostSoon = forecast?.filter((d) => d.frost) ?? [];

  return (
    <div>
      {pending.length > 0 && (
        <div className="alert" style={{ marginBottom: 12 }}>
          <span className="loader" style={{ verticalAlign: -2, marginRight: 6 }} />
          Résultats provisoires — en attente : {pending.map((k) => pendingLabel[k]).join(", ")}. Les scores se mettront à jour automatiquement.
        </div>
      )}
      {diag.errors.length > 0 && (
        <div className="alert err" style={{ marginBottom: 12 }}>
          Certaines sources n'ont pas répondu : {diag.errors.join(" · ")}
          {onRefresh && <button className="btn sm" style={{ marginLeft: 8 }} onClick={onRefresh}><RefreshCw size={13} /> Réessayer</button>}
        </div>
      )}
      {frostSoon.length > 0 && (
        <div className="alert" style={{ marginBottom: 12 }}>
          <Snowflake size={14} style={{ verticalAlign: -2 }} /> Gel prévu : {frostSoon.map((d) => `${new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })} (${d.tmin.toFixed(1)} °C)`).join(", ")}
        </div>
      )}

      <div className="card">
        <h3><AlertTriangle size={16} /> Risques agroclimatiques</h3>
        {risks.length ? <RiskList risks={risks} /> : <span className="muted">Données insuffisantes.</span>}
      </div>

      <div className="card">
        <h3><Sprout size={16} /> Cultures adaptées à cette parcelle</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Score sol × climat × relief et marge brute estimée avec vos hypothèses{irrigable ? " (parcelle irrigable)" : ""}. Survolez une ligne pour le détail.
        </p>
        <table className="t">
          <thead><tr><th>Culture</th><th className="num">Score</th><th className="num">Marge/ha</th></tr></thead>
          <tbody>
            {ranking.slice(0, 12).map(({ crop, suit, ev }) => (
              <tr key={crop.id} title={[...suit.factors.map((f) => `${f.label} : ${f.detail}`), ...ev.notes, ev.blocked ? `⚠ ${ev.blocked}` : ""].filter(Boolean).join("\n")}>
                <td>
                  <span className="row" style={{ gap: 7 }}>
                    <span className="swatch" style={{ background: crop.color }} />
                    {crop.label}
                    {landEquivalentRatio(crop) && <span className="tag">LER {fmt(landEquivalentRatio(crop), 2)}</span>}
                  </span>
                  {ev.blocked && <div className="small" style={{ color: "var(--danger)" }}>{ev.blocked}</div>}
                </td>
                <td className="num" style={{ color: suit.score >= 75 ? "var(--ok)" : suit.score >= 55 ? "var(--warn)" : "var(--danger)", fontWeight: 600 }}>{suit.score}</td>
                <td className="num">{eur(ev.marginPerHa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {soil && (
        <div className="card">
          <h3><Droplets size={16} /> Sol</h3>
          <dl className="dl">
            <dt>Texture</dt><dd>{soil.textureClass} — argile {fmt(soil.clayPct)} %, limon {fmt(soil.siltPct)} %, sable {fmt(soil.sandPct)} %</dd>
            <dt>pH eau</dt><dd>{fmt(soil.ph, 1)} {soil.ph < 6 ? "(acide)" : soil.ph > 7.5 ? "(basique / calcaire)" : "(neutre)"}</dd>
            <dt>Carbone organique</dt><dd>{fmt(soil.socGkg, 1)} g/kg (≈ {fmt(soil.socGkg * 1.72 / 10, 1)} % MO)</dd>
            <dt>Azote total</dt><dd>{fmt(soil.nitrogenGkg, 2)} g/kg</dd>
            <dt>Densité apparente</dt><dd>{fmt(soil.bulkDensity, 2)} kg/dm³ {soil.bulkDensity > 1.55 ? "— compaction probable" : ""}</dd>
            {soil.cec != null && <><dt>CEC</dt><dd>{fmt(soil.cec, 1)} cmol(c)/kg</dd></>}
          </dl>
          <p className="small muted">{soil.source}. Estimation cartographique : une analyse de terre au laboratoire reste la référence.</p>
        </div>
      )}

      {climate && (
        <div className="card">
          <h3><CloudRain size={16} /> Climat {climate.periodLabel}</h3>
          <div style={{ height: 160 }}>
            <ResponsiveContainer>
              <ComposedChart data={climate.monthly.map((m) => ({ m: MONTHS[m.month - 1], pluie: Math.round(m.rainMm), etp: Math.round(m.et0Mm), t: +m.tMean.toFixed(1) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" />
                <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="mm" tick={{ fontSize: 11 }} width={32} />
                <YAxis yAxisId="t" orientation="right" tick={{ fontSize: 11 }} width={26} />
                <Tooltip />
                <Bar yAxisId="mm" dataKey="pluie" name="Pluie (mm)" fill="#6aa9c9" radius={[3, 3, 0, 0]} />
                <Line yAxisId="mm" dataKey="etp" name="ETP (mm)" stroke="#d9622b" dot={false} strokeWidth={2} />
                <Line yAxisId="t" dataKey="t" name="T moy (°C)" stroke="#19170F" dot={false} strokeDasharray="4 3" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <dl className="dl">
            <dt>Pluie annuelle</dt><dd>{fmt(climate.annualRainMm)} mm (avril–sept. : {fmt(climate.growingRainMm)} mm)</dd>
            <dt>ETP annuelle</dt><dd>{fmt(climate.annualEt0Mm)} mm — déficit estival {fmt(climate.summerDeficitMm)} mm</dd>
            <dt>Température moyenne</dt><dd>{fmt(climate.meanTempC, 1)} °C</dd>
            <dt>Gel</dt><dd>{fmt(climate.frostDaysPerYear)} j/an — dernier gel médian {doyToDate(climate.lastSpringFrostDoy)}, premier {doyToDate(climate.firstAutumnFrostDoy)}</dd>
            <dt>Sommes de T°</dt><dd>{fmt(climate.gddWinterCrops)} °C·j (b0, céréales d'hiver) · {fmt(climate.gddSummerCrops)} °C·j (b6, cultures d'été)</dd>
            <dt>Fortes chaleurs</dt><dd>{fmt(climate.heatDaysPerYear, 1)} j/an &gt; 32 °C (mai–juillet)</dd>
            {climate.sunshineHoursPerYear != null && <><dt>Ensoleillement</dt><dd>{fmt(climate.sunshineHoursPerYear)} h/an</dd></>}
          </dl>
          <p className="small muted">{climate.source}</p>
        </div>
      )}

      {relief && (
        <div className="card">
          <h3><Mountain size={16} /> Relief</h3>
          <dl className="dl">
            <dt>Altitude moyenne</dt><dd>{fmt(relief.elevationM)} m</dd>
            <dt>Pente</dt><dd>{fmt(relief.slopePct, 1)} %</dd>
            <dt>Exposition</dt><dd>{relief.aspectLabel}{relief.aspectDeg != null ? ` (${fmt(relief.aspectDeg)}°)` : ""}</dd>
          </dl>
          <p className="small muted">{relief.source}</p>
        </div>
      )}

      {forecast && forecast.length > 0 && (
        <div className="card">
          <h3><Thermometer size={16} /> Prévisions 7 jours</h3>
          <table className="t">
            <thead><tr><th>Jour</th><th className="num">Min</th><th className="num">Max</th><th className="num">Pluie</th><th className="num">ETP</th></tr></thead>
            <tbody>
              {forecast.map((d) => (
                <tr key={d.date}>
                  <td>{new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</td>
                  <td className="num" style={{ color: d.frost ? "#2b6cb0" : undefined, fontWeight: d.frost ? 700 : 400 }}>{fmt(d.tmin, 1)} °C</td>
                  <td className="num">{fmt(d.tmax, 1)} °C</td>
                  <td className="num">{fmt(d.rain, 1)} mm</td>
                  <td className="num">{fmt(d.et0, 1)} mm</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Open-Meteo Forecast (modèles Météo-France AROME/ARPEGE, ECMWF).</p>
        </div>
      )}
      <p className="small muted">Diagnostic du {new Date(diag.fetchedAt).toLocaleString("fr-FR")}. {CROP_BY_ID[previousCropId ?? ""] ? `Précédent cultural pris en compte : ${CROP_BY_ID[previousCropId!].label}.` : ""}</p>
    </div>
  );
}
