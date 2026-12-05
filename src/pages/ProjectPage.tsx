import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CloudSun, Download, Info, RotateCcw, TriangleAlert } from "lucide-react";
import { useDiagnostic } from "../components/Diagnostic";
import {
  MIX_SPECS, associationOf, candidateOptions, currentRotationPlan, optimizePlan, optionKey, optionLabel, parseOptionKey, simulatePlan,
  type Band, type Option, type PlanResult,
} from "../lib/engine/projet";
import { useProjectModel } from "../lib/useProjectModel";
import { download, toCsv } from "../lib/planning";
import { eur, fmt } from "../lib/geo";
import { useStore } from "../lib/store";

const PRUDENCE = [
  { v: 0, label: "Marge maximale", desc: "Meilleure marge moyenne, sans regarder les mauvaises années." },
  { v: 0.5, label: "Équilibré", desc: "Marge moyenne, en tenant compte à moitié des mauvaises années." },
  { v: 1, label: "Prudent", desc: "Meilleure marge des mauvaises années (1 sur 10)." },
];

const range = (b: Band, f: (n: number) => string) => `${f(b.p10)} – ${f(b.p90)}`;
const t = (n: number) => `${fmt(n, 1)} t`;

export default function ProjectPage() {
  const { parcels, diagnostics, setDiagnostic, selectedParcelId, select } = useStore();
  const [parcelId, setParcelId] = useState<string>(selectedParcelId ?? parcels[0]?.id ?? "");
  const parcel = parcels.find((p) => p.id === parcelId);
  const { diag, loading } = useDiagnostic(parcel?.id ?? null, parcel?.geometry ?? null, parcel ? diagnostics[parcel.id] : undefined, (d) => parcel && setDiagnostic(parcel.id, d));
  const { model, firstHarvestYear, weather, loadingWeather } = useProjectModel(parcel, diag);

  const [horizon, setHorizon] = useState(6);
  const [prudence, setPrudence] = useState(0.5);
  const [includeMixes, setIncludeMixes] = useState(true);
  const [includeNiche, setIncludeNiche] = useState(false);
  const [includeIndustrial, setIncludeIndustrial] = useState(false);
  const [includeForage, setIncludeForage] = useState(false);
  const [fixed, setFixed] = useState<Record<number, Option>>({});

  const options = useMemo(() => candidateOptions({ includeMixes: true, includeNiche: true, includeIndustrial: true, includeForage: true }), []);
  const plan = useMemo(
    () => (model ? optimizePlan(model, { horizon, firstHarvestYear, prudence, includeMixes, includeNiche, includeIndustrial, includeForage, fixed }) : []),
    [model, horizon, firstHarvestYear, prudence, includeMixes, includeNiche, includeIndustrial, includeForage, fixed],
  );
  const result = useMemo(() => (model && plan.length ? simulatePlan(model, plan, firstHarvestYear) : null), [model, plan, firstHarvestYear]);
  const baselinePlan = useMemo(() => (model ? currentRotationPlan(model.input.profile, horizon) : []), [model, horizon]);
  const baseline = useMemo(() => (model && baselinePlan.length ? simulatePlan(model, baselinePlan, firstHarvestYear) : null), [model, baselinePlan, firstHarvestYear]);

  if (!parcels.length) {
    return <div className="page"><div className="page-narrow"><div className="empty">Ajoutez d'abord une parcelle depuis <Link to="/carte">la carte</Link>.</div></div></div>;
  }

  const area = parcel?.areaHa ?? 1;
  const setYear = (i: number, key: string) => {
    const next = { ...fixed };
    const o = key === "auto" ? null : parseOptionKey(key);
    if (o) next[i] = o;
    else delete next[i];
    setFixed(next);
  };

  const exportCsv = () => {
    if (!result || !parcel) return;
    download(`terra-projet-${parcel.name.replace(/\W+/g, "-")}.csv`, toCsv([
      ["Parcelle", parcel.name], ["Surface (ha)", parcel.areaHa], ["Horizon (campagnes)", horizon], ["Météo", weather?.source ?? ""], [],
      ["Récolte", "Culture", "Imposée", "Produit", "Rendement bas (t/ha)", "Rendement médian (t/ha)", "Rendement haut (t/ha)", "Marge basse (€/ha)", "Marge médiane (€/ha)", "Marge haute (€/ha)", "Risque de perte (%)", "Facteur limitant", "Remarques"],
      ...result.campaigns.flatMap((c) => c.products.map((p, k) => [
        c.harvestYear, c.label, fixed[c.index] ? "oui" : "non", p.label, p.yield.p10, p.yield.p50, p.yield.p90,
        k === 0 ? Math.round(c.margin.p10) : "", k === 0 ? Math.round(c.margin.p50) : "", k === 0 ? Math.round(c.margin.p90) : "",
        k === 0 ? Math.round(c.lossProbability * 100) : "", k === 0 ? c.limiting ?? "" : "", k === 0 ? [c.blocked, ...c.notes].filter(Boolean).join(" ; ") : "",
      ])),
      [], ["Marge cumulée (€/ha)", "basse", Math.round(result.cumulative.p10), "médiane", Math.round(result.cumulative.p50), "haute", Math.round(result.cumulative.p90)],
    ]));
  };

  return (
    <div className="page">
      <div className="page-narrow stack">
        <div className="page-head">
          <div>
            <h1>Projet de la parcelle</h1>
            <div className="sub">
              Ce que la parcelle peut produire et rapporter campagne après campagne, en culture pure ou associée.
              Chaque campagne est simulée avec la météo réelle des dix dernières années : on obtient une fourchette, pas un chiffre unique.
            </div>
          </div>
          <div className="row wrap no-print">
            {Object.keys(fixed).length > 0 && <button className="btn" onClick={() => setFixed({})}><RotateCcw size={14} /> Tout recalculer</button>}
            <button className="btn" onClick={exportCsv} disabled={!result}><Download size={14} /> Export CSV</button>
          </div>
        </div>

        <div className="card no-print">
          <div className="grid c4">
            <div className="field">
              <label>Parcelle</label>
              <select value={parcelId} onChange={(e) => { setParcelId(e.target.value); select(e.target.value); setFixed({}); }}>
                {parcels.map((p) => <option key={p.id} value={p.id}>{p.name} ({fmt(p.areaHa, 2)} ha)</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="horizon">Horizon : {horizon === 1 ? "prochaine campagne" : `${horizon} campagnes`} (récoltes {firstHarvestYear}{horizon > 1 ? ` à ${firstHarvestYear + horizon - 1}` : ""})</label>
              <input id="horizon" type="range" min={1} max={15} value={horizon} onChange={(e) => setHorizon(+e.target.value)} />
            </div>
            <div className="field">
              <label>Attitude face au risque</label>
              <select value={prudence} onChange={(e) => setPrudence(+e.target.value)} title={PRUDENCE.find((p) => p.v === prudence)?.desc}>
                {PRUDENCE.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Options proposées</label>
              <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={includeMixes} onChange={(e) => setIncludeMixes(e.target.checked)} /> Cultures associées</label>
              <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={includeNiche} onChange={(e) => setIncludeNiche(e.target.checked)} /> Filières de niche (débouché sous contrat)</label>
              <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={includeIndustrial} onChange={(e) => setIncludeIndustrial(e.target.checked)} /> Betterave, pomme de terre (contrat d'usine, matériel)</label>
              <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={includeForage} onChange={(e) => setIncludeForage(e.target.checked)} /> Luzerne, prairies (élevage ou acheteur de foin)</label>
            </div>
          </div>
          <p className="small muted" style={{ margin: "10px 0 0" }}>{PRUDENCE.find((p) => p.v === prudence)?.desc} Choisissez vous-même une culture pour une campagne : les autres campagnes sont recalculées autour.</p>
        </div>

        {(loading || (loadingWeather && !model)) && <div className="card row"><span className="loader" /> {loading ? "Diagnostic de la parcelle (sol, climat, relief)…" : "Météo des dix dernières années…"}</div>}
        {!loading && !model && !loadingWeather && diag && <div className="alert">Le diagnostic de la parcelle est incomplet (sol ou climat manquant) : ouvrez-la sur <Link to="/carte">la carte</Link> pour le relancer.</div>}

        {model && result && (
          <>
            <Summary result={result} baseline={baseline} area={area} />

            <div className="card">
              <h3>Marge cumulée par hectare</h3>
              <CumulativeChart result={result} baseline={baseline} firstHarvestYear={firstHarvestYear} />
            </div>

            <div className="card" style={{ padding: 0 }}>
              <table className="t">
                <thead>
                  <tr><th>Récolte</th><th>Culture</th><th>Rendement prévu</th><th className="num">Marge prévue (€/ha)</th><th className="num">Année à perte</th><th>À surveiller</th></tr>
                </thead>
                <tbody>
                  {result.campaigns.map((c) => (
                    <tr key={c.index}>
                      <td><b>{c.harvestYear}</b>{c.index === 0 && <div className="small muted">prochaine</div>}</td>
                      <td style={{ minWidth: 220 }}>
                        <select aria-label={`Culture récoltée en ${c.harvestYear}`} value={fixed[c.index] ? optionKey(fixed[c.index]) : "auto"} onChange={(e) => setYear(c.index, e.target.value)} style={{ width: "100%" }}>
                          <option value="auto">{fixed[c.index] ? "Laisser TERRA choisir" : `Meilleur choix : ${c.label}`}</option>
                          <optgroup label="Cultures pures">
                            {options.filter((o) => o.kind === "crop").map((o) => <option key={optionKey(o)} value={optionKey(o)}>{optionLabel(o)}</option>)}
                          </optgroup>
                          <optgroup label="Cultures associées">
                            {options.filter((o) => o.kind === "mix").map((o) => <option key={optionKey(o)} value={optionKey(o)}>{optionLabel(o)}</option>)}
                          </optgroup>
                        </select>
                        <div className="small muted" style={{ marginTop: 4 }}>
                          {c.option.kind === "mix" ? "Culture associée" : "Culture pure"} · aptitude {c.score}/100
                          {fixed[c.index] ? " · choisie par vous" : ""}
                        </div>
                      </td>
                      <td className="small">
                        {c.products.map((p) => (
                          <div key={p.cropId}>{p.label} : <b>{t(p.yield.p50)}/ha</b> <span className="muted">({range(p.yield, t)})</span></div>
                        ))}
                        {c.irrigationMm && <div className="muted">Irrigation {fmt(c.irrigationMm.p50)} mm ({fmt(c.irrigationMm.p10)}–{fmt(c.irrigationMm.p90)})</div>}
                      </td>
                      <td className="num">
                        <b>{eur(c.margin.p50)}</b>
                        <div className="small muted">{range(c.margin, eur)}</div>
                      </td>
                      <td className="num" style={{ color: c.lossProbability >= 0.2 ? "var(--danger)" : undefined }}>{fmt(c.lossProbability * 100)} %</td>
                      <td className="small">
                        {c.blocked && <div style={{ color: "var(--danger)" }}><TriangleAlert size={12} style={{ verticalAlign: -1 }} /> {c.blocked}</div>}
                        {c.limiting && <div>Facteur limitant : {c.limiting.toLowerCase()}</div>}
                        {c.notes.map((n) => <div key={n} className="muted">{n}</div>)}
                        {c.option.kind === "mix" && !MIX_SPECS.find((s) => s.id === c.option.id)?.measuredShares && (
                          <div className="muted">Partage du LER entre espèces estimé (preuve {associationOf(c.option.id)?.evidence})</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card stack">
              <h3 style={{ margin: 0 }}><Info size={16} /> Comment lire ces chiffres</h3>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                <li><CloudSun size={12} style={{ verticalAlign: -1 }} /> <b>Météo :</b> {weather?.source} ({weather?.years} années). {weather?.synthetic ? "La série année par année n'a pas pu être chargée : les années sont reconstruites, la fourchette est moins fiable." : "Chaque campagne future est rejouée avec chacune de ces années."}</li>
                <li><b>Fourchette :</b> valeur basse = une mauvaise année sur dix, valeur haute = une bonne année sur dix, valeur en gras = année médiane.</li>
                <li><b>Rendement :</b> potentiel de la culture ({Object.keys(model.input.measuredYields ?? {}).length ? "recalé sur vos rendements mesurés" : "référence nationale, à remplacer par vos chiffres dans le Suivi"}) multiplié par le facteur le plus limitant de l'année : température, pluie, pH, texture, drainage, gel, eau (FAO EcoCrop, FAO-56, FAO-33), puis par l'effet de la rotation.</li>
                <li><b>Cultures associées :</b> chaque espèce est simulée séparément, puis comptée pour sa part du rendement d'une culture pure (LER publié). Un mélange ne vaut pas mieux que son espèce la moins adaptée.</li>
                <li><b>Marge :</b> produits × vos prix − charges − irrigation (eau et énergie), hors aides PAC. Prix et charges restent ceux d'aujourd'hui : modifiez-les dans le <Link to="/simulation">Plan de cultures</Link>.</li>
                <li><b>Limites :</b> pas de tendance climatique (le futur ressemble aux dix dernières années), pas de maladies ni de verse liées à une année précise, ni de variation des prix. Les chiffres sont des ordres de grandeur pour comparer des options, pas une garantie.</li>
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Summary({ result, baseline, area }: { result: PlanResult; baseline: PlanResult | null; area: number }) {
  const n = result.campaigns.length;
  const mixes = result.campaigns.filter((c) => c.option.kind === "mix").length;
  const gain = baseline ? result.cumulative.mean - baseline.cumulative.mean : null;
  return (
    <div className="grid c4">
      <div className="kpi">
        <div className="label">Marge cumulée, année médiane</div>
        <div className="value">{eur(result.cumulative.p50)}/ha</div>
        <div className="small muted">{eur(result.cumulative.p50 * area)} sur la parcelle</div>
      </div>
      <div className="kpi">
        <div className="label">Fourchette sur {n} campagne{n > 1 ? "s" : ""}</div>
        <div className="value" style={{ fontSize: 20 }}>{eur(result.cumulative.p10)} – {eur(result.cumulative.p90)}</div>
        <div className="small muted">mauvaise suite d'années – bonne suite d'années</div>
      </div>
      <div className="kpi">
        <div className="label">Par rapport à votre rotation actuelle</div>
        <div className="value" style={{ color: gain == null ? undefined : gain >= 0 ? "var(--ok)" : "var(--danger)" }}>{gain == null ? "—" : `${gain >= 0 ? "+" : ""}${eur(gain)}/ha`}</div>
        <div className="small muted">{baseline ? `rotation ${baseline.campaigns.slice(0, 3).map((c) => c.label.toLowerCase()).join(", ")}${baseline.campaigns.length > 3 ? "…" : ""} prolongée` : "Renseignez la culture en place dans Mes parcelles"}</div>
      </div>
      <div className="kpi">
        <div className="label">Années à perte attendues</div>
        <div className="value">{fmt(result.lossYearsExpected, 1)}</div>
        <div className="small muted">{mixes} campagne{mixes > 1 ? "s" : ""} en culture associée</div>
      </div>
    </div>
  );
}

const SERIES = { plan: "#257de0", baseline: "#f47230" } as const;

/** Marge cumulée : médiane et fourchette 10–90 % du plan proposé, médiane de la rotation actuelle. */
function CumulativeChart({ result, baseline, firstHarvestYear }: { result: PlanResult; baseline: PlanResult | null; firstHarvestYear: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 280, L = 64, R = 120, T = 16, B = 32;
  const n = result.cumulativeByYear.length;
  const xs = Array.from({ length: n + 1 }, (_, i) => i);
  const plan = [0, ...result.cumulativeByYear.map((b) => b.p50)];
  const lo = [0, ...result.cumulativeByYear.map((b) => b.p10)];
  const hi = [0, ...result.cumulativeByYear.map((b) => b.p90)];
  const base = baseline ? [0, ...baseline.cumulativeByYear.map((b) => b.p50)] : null;
  const all = [...lo, ...hi, ...(base ?? [])];
  const ymin = Math.min(0, ...all), ymax = Math.max(1, ...all);
  const x = (i: number) => L + (i / Math.max(1, n)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - ymin) / (ymax - ymin || 1)) * (H - T - B);
  const path = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = `${path(hi)}${lo.map((_, i) => `L${x(lo.length - 1 - i).toFixed(1)},${y(lo[lo.length - 1 - i]).toFixed(1)}`).join("")}Z`;
  const ticks = niceTicks(ymin, ymax, 4);
  const labelEvery = Math.ceil(n / 8);
  const h = hover != null && hover > 0 && hover <= n ? hover : null;

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Marge cumulée médiane ${eur(plan[n])} par hectare après ${n} campagnes`} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={v === 0 ? 1.5 : 1} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{eur(v)}</text>
          </g>
        ))}
        {xs.slice(1).map((i) => (i - 1) % labelEvery === 0 && (
          <text key={i} x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--muted)">{firstHarvestYear + i - 1}</text>
        ))}
        <path d={area} fill={SERIES.plan} opacity={0.14} />
        {base && <path d={path(base)} fill="none" stroke={SERIES.baseline} strokeWidth={2} strokeDasharray="6 4" />}
        <path d={path(plan)} fill="none" stroke={SERIES.plan} strokeWidth={2} />
        {xs.slice(1).map((i) => <circle key={i} cx={x(i)} cy={y(plan[i])} r={h === i ? 5 : 3} fill={SERIES.plan} stroke="var(--surface)" strokeWidth={2} />)}
        {/* Étiquettes directes en fin de courbe */}
        <text x={W - R + 8} y={y(plan[n]) + 4} fontSize="12" fill="var(--ink)">Plan TERRA</text>
        {base && <text x={W - R + 8} y={y(base[n]) + (Math.abs(y(base[n]) - y(plan[n])) < 14 ? 18 : 4)} fontSize="12" fill="var(--ink)">Rotation actuelle</text>}
        {h != null && <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} stroke="var(--line-strong)" />}
        {xs.slice(1).map((i) => (
          <rect key={i} x={x(i) - (W - L - R) / Math.max(1, n) / 2} y={T} width={(W - L - R) / Math.max(1, n)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      <div className="row wrap small muted" style={{ gap: 16 }}>
        <span><span className="swatch" style={{ background: SERIES.plan }} /> Plan TERRA, année médiane</span>
        <span><span className="swatch" style={{ background: SERIES.plan, opacity: 0.25 }} /> Fourchette : 1 mauvaise à 1 bonne année sur 10</span>
        {base && <span><span className="swatch" style={{ background: SERIES.baseline }} /> Rotation actuelle prolongée (pointillés)</span>}
      </div>
      {h != null && (
        <div className="float" style={{ position: "absolute", top: 8, left: `${(x(h) / W) * 100}%`, transform: x(h) > W / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)", pointerEvents: "none", padding: "8px 10px", fontSize: 12.5, minWidth: 200 }}>
          <b>Après la récolte {firstHarvestYear + h - 1}</b>
          <div>{result.campaigns[h - 1].label}</div>
          <div>Plan TERRA : <b>{eur(plan[h])}/ha</b> <span className="muted">({eur(lo[h])} – {eur(hi[h])})</span></div>
          {base && baseline?.campaigns[h - 1] && <div>Rotation actuelle : <b>{eur(base[h])}/ha</b> <span className="muted">({baseline.campaigns[h - 1].label})</span></div>}
        </div>
      )}
    </div>
  );
}

function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v) || 0);
  return out;
}
