import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, MessageCircle, Play, Printer, RotateCcw, Save, Trash2, Zap } from "lucide-react";
import MapView from "../components/MapView";
import { CROPS, CROP_BY_ID } from "../lib/engine/crops";
import { defaultAssumptions, type Assumptions } from "../lib/engine/economics";
import { DEFAULT_CROP_IDS, optimize, standardStressScenarios, summarize, type Objective, type OptimizeResult, type PlanSummary, type StressScenario } from "../lib/engine/optimizer";
import { runDiagnostic } from "../../Soildata/diagnostic";
import { buildBaselineContext, buildContext, download, toCsv } from "../lib/planning";
import { eur, fmt } from "../lib/geo";
import { newId, useStore } from "../lib/store";
import { useCopilot } from "../lib/copilotStore";

const OBJECTIVES: { id: Objective; label: string; desc: string }[] = [
  { id: "marge", label: "Gagner le plus", desc: "La meilleure marge possible, en respectant vos règles." },
  { id: "diversite", label: "Varier les cultures", desc: "Plus de cultures différentes, sans trop perdre en marge." },
  { id: "resilience", label: "Limiter les risques", desc: "Le meilleur résultat même en cas de sécheresse ou de chute des prix." },
];

const pct = (x: number) => `${fmt(x * 100)} %`;

function Delta({ a, b, money = false, invert = false }: { a: number; b: number; money?: boolean; invert?: boolean }) {
  const d = b - a;
  if (Math.abs(d) < 1e-6) return <span className="delta muted">=</span>;
  const good = invert ? d < 0 : d > 0;
  return <span className={`delta ${good ? "up" : "down"}`}>{d > 0 ? "+" : ""}{money ? eur(d) : fmt(d, 2)}</span>;
}

export default function SimulationPage() {
  const { parcels, diagnostics, campaigns, assumptions, setAssumptions, constraints, setConstraints, setDiagnostic, saveScenario, scenarios, removeScenario } = useStore();
  const setCtx = useCopilot((s) => s.setContext);
  const ask = useCopilot((s) => s.ask);
  const [objective, setObjective] = useState<Objective>("diversite");
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const [view, setView] = useState<"apres" | "avant">("apres");
  const [tab, setTab] = useState<"resultats" | "hypotheses">("resultats");
  const [diagProgress, setDiagProgress] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ drought: number; energy: number; price: Record<string, number> }>({ drought: 0.5, energy: 1, price: {} });
  const [name, setName] = useState("");

  const ready = parcels.filter((p) => diagnostics[p.id]);
  const missing = parcels.filter((p) => !diagnostics[p.id]);

  const contexts = useMemo(() => ready.map((p) => buildContext(p, diagnostics[p.id], campaigns)), [ready, diagnostics, campaigns]);
  const baselineContexts = useMemo(() => ready.map((p) => buildBaselineContext(p, diagnostics[p.id], campaigns)), [ready, diagnostics, campaigns]);
  const baselineComplete = ready.length > 0 && ready.every((p) => p.currentCropId);

  const customScenario: StressScenario = useMemo(
    () => ({
      id: "perso",
      label: "Votre scénario",
      shocks: { drought: custom.drought, energyPriceMultiplier: custom.energy, priceMultiplierByCrop: custom.price, yieldMultiplierByCrop: {} },
    }),
    [custom],
  );
  const scenariosList = useMemo(() => [...standardStressScenarios(), customScenario], [customScenario]);

  const baseline: PlanSummary | null = useMemo(() => {
    if (!baselineComplete) return null;
    return summarize(
      baselineContexts,
      ready.map((p) => ({ cropId: p.currentCropId!, irrigated: p.irrigable && !!assumptions.crops[p.currentCropId!]?.irrigationMm })),
      assumptions,
      scenariosList,
    );
  }, [baselineComplete, baselineContexts, ready, assumptions, scenariosList]);

  const plan: PlanSummary | null = useMemo(() => {
    if (!result?.plan) return null;
    // Plan calculé sur un autre jeu de parcelles (parcelle ajoutée ou diagnostiquée depuis) : à relancer
    const a = result.plan.assignments;
    if (a.length !== contexts.length || a.some((x, i) => x.parcelId !== contexts[i].parcelId)) return null;
    // Part maximale réellement appliquée (relevée quand le découpage en parcelles l'impose) : pas d'alerte contradictoire
    const applied = { ...constraints, maxCropShare: Math.max(constraints.maxCropShare, result.effectiveMaxCropShare ?? 0) };
    return summarize(contexts, a.map((x) => ({ cropId: x.cropId, irrigated: x.irrigated })), assumptions, scenariosList, applied);
  }, [result, contexts, assumptions, scenariosList, constraints]);

  useEffect(() => {
    setCtx("simulation", {
      objectif: objective,
      contraintes: constraints,
      assolementActuel: baseline && { marge: Math.round(baseline.marginEUR), parts: baseline.cropShares, diversite: baseline.diversityIndex, stress: baseline.stress },
      planOptimise: plan && {
        marge: Math.round(plan.marginEUR), parts: plan.cropShares, diversite: plan.diversityIndex, eauM3: Math.round(plan.waterM3), kWh: Math.round(plan.kWh), stress: plan.stress,
        parcelles: plan.assignments.map((a, i) => ({ parcelle: contexts[i]?.name, culture: CROP_BY_ID[a.cropId]?.label, irrigue: a.irrigated, margeHa: Math.round(a.eval.marginPerHa), notes: a.eval.notes })),
        alertes: plan.warnings,
      },
    });
    return () => setCtx("simulation", null);
  }, [objective, constraints, baseline, plan, contexts, setCtx]);

  const diagnoseMissing = async () => {
    for (const [i, p] of missing.entries()) {
      setDiagProgress(`${i + 1}/${missing.length}`);
      await setDiagnostic(p.id, await runDiagnostic(p.geometry));
    }
    setDiagProgress(null);
  };

  const run = () => {
    setResult(optimize(contexts, assumptions, objective, constraints, scenariosList));
    setView("apres");
    setTab("resultats");
  };

  const colors = useMemo(() => {
    const src = view === "apres" && plan ? Object.fromEntries(plan.assignments.map((a) => [a.parcelId, a.cropId])) : Object.fromEntries(parcels.map((p) => [p.id, p.currentCropId]));
    return Object.fromEntries(parcels.map((p) => [p.id, CROP_BY_ID[src[p.id] ?? ""]?.color ?? "#adb5bd"]));
  }, [view, plan, parcels]);
  const labels = useMemo(() => {
    const src = view === "apres" && plan ? Object.fromEntries(plan.assignments.map((a) => [a.parcelId, a.cropId])) : Object.fromEntries(parcels.map((p) => [p.id, p.currentCropId]));
    return Object.fromEntries(parcels.map((p) => [p.id, `${p.name}\n${CROP_BY_ID[src[p.id] ?? ""]?.label ?? "?"}`]));
  }, [view, plan, parcels]);

  const exportCsv = () => {
    if (!plan) return;
    const rows: (string | number)[][] = [["Parcelle", "Surface (ha)", "Culture actuelle", "Culture proposée", "Irrigation", "Rendement estimé (t/ha)", "Produit (€/ha)", "Charges (€/ha)", "Énergie+eau (€/ha)", "Eau (m³/ha)", "Électricité (kWh/ha)", "Marge (€/ha)", "Marge (€)", "Notes"]];
    plan.assignments.forEach((a, i) => {
      const p = ready[i];
      rows.push([
        p.name, p.areaHa, CROP_BY_ID[p.currentCropId ?? ""]?.label ?? "", CROP_BY_ID[a.cropId].label, a.irrigated ? "oui" : "non",
        a.eval.products.map((x) => `${CROP_BY_ID[x.cropId].label} ${x.yieldTPerHa.toFixed(2)}`).join(" + "),
        a.eval.revenuePerHa, a.eval.variableCostPerHa, a.eval.energyCostPerHa, a.eval.waterM3PerHa, a.eval.kWhPerHa, a.eval.marginPerHa, a.marginEUR,
        [...a.eval.notes, a.eval.blocked ?? ""].filter(Boolean).join(" | "),
      ]);
    });
    rows.push([]);
    rows.push(["Total", plan.areaHa, "", "", "", "", plan.revenueEUR, plan.variableCostEUR, plan.energyCostEUR, plan.waterM3, plan.kWh, "", plan.marginEUR, ""]);
    rows.push([]);
    rows.push(["Stress-test", "Marge actuelle (€)", "Marge plan (€)"]);
    plan.stress.forEach((s, i) => rows.push([s.label, baseline?.stress[i]?.marginEUR ?? "", s.marginEUR]));
    rows.push([]);
    rows.push(["Hypothèses", "Valeurs de référence nationales indicatives modifiées par l'utilisateur ; rendements ajustés par l'adéquation sol/climat/relief ; non contractuel."]);
    download(`terra-plan-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
  };

  if (!parcels.length) {
    return (
      <div className="page"><div className="page-narrow"><div className="empty">Ajoutez d'abord vos parcelles depuis <Link to="/carte">la carte</Link> ou <Link to="/exploitation">importez-les</Link>.</div></div></div>
    );
  }

  return (
    <div className="page">
      <div className="page-narrow stack">
        <div className="page-head">
          <div>
            <h1>Assolement</h1>
            <div className="sub">Quelle culture mettre sur chaque parcelle la saison prochaine ? TERRA compare les options et chiffre le résultat. {ready.length} parcelle(s) prête(s), {fmt(ready.reduce((s, p) => s + p.areaHa, 0), 1)} ha.</div>
          </div>
          <div className="row wrap no-print">
            {missing.length > 0 && (
              <button className="btn dark" onClick={diagnoseMissing} disabled={!!diagProgress}>{diagProgress ? `Diagnostic ${diagProgress}…` : `Diagnostiquer ${missing.length} parcelle(s) manquante(s)`}</button>
            )}
            <button className="btn primary" onClick={run} disabled={!contexts.length}><Play size={15} /> Lancer la simulation</button>
          </div>
        </div>
        {!baselineComplete && ready.length > 0 && (
          <div className="alert">Renseignez la culture actuelle de chaque parcelle dans <Link to="/exploitation">Mes parcelles</Link> pour comparer avant / après.</div>
        )}

        <div className="grid c3 no-print">
          {OBJECTIVES.map((o) => (
            <button key={o.id} className="card" onClick={() => setObjective(o.id)} style={{ textAlign: "left", borderColor: objective === o.id ? "var(--ink)" : undefined, boxShadow: objective === o.id ? "0 0 0 1px var(--ink)" : undefined }}>
              <h3 style={{ margin: 0 }}>{o.label}</h3>
              <div className="small muted">{o.desc}</div>
            </button>
          ))}
        </div>

        <div className="card no-print">
          <div className="grid c4">
            <div className="field">
              <label>Part max. d'une culture : {pct(constraints.maxCropShare)}</label>
              <input type="range" min={0.15} max={1} step={0.05} value={constraints.maxCropShare} onChange={(e) => setConstraints({ ...constraints, maxCropShare: +e.target.value })} />
            </div>
            <div className="field">
              <label>Plancher de marge (diversité) : {pct(constraints.minMarginRatio)}</label>
              <input type="range" min={0.5} max={1} step={0.05} value={constraints.minMarginRatio} onChange={(e) => setConstraints({ ...constraints, minMarginRatio: +e.target.value })} />
            </div>
            <div className="field">
              <label>Adéquation minimale : {constraints.minSuitability}/100</label>
              <input type="range" min={30} max={90} step={5} value={constraints.minSuitability} onChange={(e) => setConstraints({ ...constraints, minSuitability: +e.target.value })} />
            </div>
            <div className="field">
              <label>Volume d'eau disponible (m³)</label>
              <input type="number" min={0} placeholder="Illimité" value={constraints.maxWaterM3 ?? ""} onChange={(e) => setConstraints({ ...constraints, maxWaterM3: e.target.value === "" ? null : Math.max(0, +e.target.value) })} />
            </div>
          </div>
          <details style={{ marginTop: 12 }}>
            <summary className="small" style={{ cursor: "pointer" }}>Cultures possibles sur l'exploitation (débouchés, matériel) — {constraints.allowedCropIds.length || "toutes sauf filières de niche"}</summary>
            <p className="small muted" style={{ margin: "8px 0 0" }}>Les filières de niche (contrat ou collecte locale) ne sont proposées que si une parcelle les porte déjà : cochez-les si vous avez un débouché.</p>
            <div className="row wrap" style={{ marginTop: 8 }}>
              {CROPS.map((c) => {
                const on = constraints.allowedCropIds.length ? constraints.allowedCropIds.includes(c.id) : DEFAULT_CROP_IDS.includes(c.id);
                return (
                  <label key={c.id} className="tag" style={{ cursor: "pointer", opacity: on ? 1 : 0.5 }}>
                    <input type="checkbox" checked={on} onChange={() => {
                      const all = constraints.allowedCropIds.length ? constraints.allowedCropIds : DEFAULT_CROP_IDS;
                      const next = on ? all.filter((x) => x !== c.id) : [...all, c.id];
                      const isDefault = next.length === DEFAULT_CROP_IDS.length && DEFAULT_CROP_IDS.every((x) => next.includes(x));
                      setConstraints({ ...constraints, allowedCropIds: isDefault ? [] : next });
                    }} />
                    <span className="swatch" style={{ background: c.color }} />{c.label}{c.market ? <span className="muted"> · contrat</span> : null}
                  </label>
                );
              })}
            </div>
          </details>
        </div>

        <div className="tabs no-print">
          <button className={tab === "resultats" ? "active" : ""} onClick={() => setTab("resultats")}>Résultats</button>
          <button className={tab === "hypotheses" ? "active" : ""} onClick={() => setTab("hypotheses")}>Hypothèses économiques</button>
        </div>

        {tab === "hypotheses" && <AssumptionsEditor value={assumptions} onChange={setAssumptions} />}

        {tab === "resultats" && (
          <>
            {result && <div className={`alert ${result.ok ? "ok" : "err"}`}>{result.message}</div>}
            {result?.notes?.map((n) => <div key={n} className="alert info">{n}</div>)}
          {result?.plan && !plan && <div className="alert info">Vos parcelles ont changé depuis le calcul : relancez la simulation.</div>}
            {!result && <div className="empty">Choisissez un objectif et cliquez sur <b>Lancer la simulation</b>. Le calcul est déterministe et reproductible ; chaque hypothèse est modifiable.</div>}
            {plan && (
              <>
                <div className="grid c4">
                  <Kpi label="Marge brute" value={eur(plan.marginEUR)} before={baseline?.marginEUR} after={plan.marginEUR} money />
                  <Kpi label="Pire scénario" value={eur(plan.worstCaseMarginEUR)} before={baseline?.worstCaseMarginEUR} after={plan.worstCaseMarginEUR} money />
                  <Kpi label="Diversité des cultures" value={fmt(plan.diversityIndex, 2)} before={baseline?.diversityIndex} after={plan.diversityIndex} />
                  <Kpi label="Cultures / légumineuses" value={`${plan.cropCount} · ${pct(plan.legumeShare)}`} before={baseline?.cropCount} after={plan.cropCount} />
                  <Kpi label="Eau d'irrigation" value={`${fmt(plan.waterM3)} m³`} before={baseline?.waterM3} after={plan.waterM3} invert />
                  <Kpi label="Électricité irrigation" value={`${fmt(plan.kWh)} kWh`} before={baseline?.kWh} after={plan.kWh} invert />
                  <Kpi label="Coût énergie + eau" value={eur(plan.energyCostEUR)} before={baseline?.energyCostEUR} after={plan.energyCostEUR} money invert />
                  <Kpi label="Charges opérationnelles" value={eur(plan.variableCostEUR)} before={baseline?.variableCostEUR} after={plan.variableCostEUR} money invert />
                </div>
                {plan.warnings.length > 0 && <div className="alert err">{plan.warnings.map((w) => <div key={w}>⚠ {w}</div>)}</div>}

                <div className="card" style={{ padding: 0, height: 440, overflow: "hidden", position: "relative" }}>
                  <div style={{ position: "absolute", inset: 0, display: "flex" }}>
                    <MapView parcels={ready} colors={colors} labels={labels} showRpg={false} fitToParcels={1}>
                      <div className="map-overlay" style={{ top: 14, left: 14 }}>
                        <div className="float seg" role="radiogroup" aria-label="Assolement affiché">
                          <button role="radio" aria-checked={view === "avant"} className={view === "avant" ? "active" : ""} onClick={() => setView("avant")} disabled={!baselineComplete}>Avant</button>
                          <button role="radio" aria-checked={view === "apres"} className={view === "apres" ? "active" : ""} onClick={() => setView("apres")}>Après</button>
                        </div>
                      </div>
                    </MapView>
                  </div>
                </div>

                <div className="grid c2">
                  <div className="card">
                    <h3><Zap size={16} /> Stress-tests</h3>
                    <div style={{ height: 260 }}>
                      <ResponsiveContainer>
                        <BarChart data={plan.stress.map((s, i) => ({ name: s.label, Actuel: baseline ? Math.round(baseline.stress[i].marginEUR) : null, Plan: Math.round(s.marginEUR) }))} layout="vertical" margin={{ left: 10 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" />
                          <XAxis type="number" tickFormatter={(v) => `${Math.round(v / 1000)} k€`} tick={{ fontSize: 11 }} />
                          <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} />
                          <Tooltip formatter={(v) => eur(Number(v))} />
                          <Legend />
                          {baseline && <Bar dataKey="Actuel" fill="#adb5bd" radius={[0, 3, 3, 0]} />}
                          <Bar dataKey="Plan" fill="#1DA57C" radius={[0, 3, 3, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="small muted">Marges recalculées avec des coefficients explicites (pas des probabilités).</p>
                  </div>
                  <div className="card">
                    <h3>Votre scénario de choc</h3>
                    <div className="stack">
                      <div className="field">
                        <label>Sévérité de sécheresse : {pct(custom.drought)}</label>
                        <input type="range" min={0} max={1} step={0.05} value={custom.drought} onChange={(e) => setCustom({ ...custom, drought: +e.target.value })} />
                      </div>
                      <div className="field">
                        <label>Prix de l'électricité : ×{fmt(custom.energy, 1)}</label>
                        <input type="range" min={0.5} max={4} step={0.1} value={custom.energy} onChange={(e) => setCustom({ ...custom, energy: +e.target.value })} />
                      </div>
                      {[...new Set([...Object.keys(plan.cropShares), ...Object.keys(baseline?.cropShares ?? {})])].flatMap((id) => {
                        const c = CROP_BY_ID[id];
                        const ids = c?.components ? c.components.map((x) => x.cropId) : [id];
                        return ids;
                      }).filter((v, i, a) => a.indexOf(v) === i && (assumptions.crops[v]?.pricePerT ?? 0) > 0).map((id) => (
                        <div className="field" key={id}>
                          <label>Prix {CROP_BY_ID[id].label} : {fmt(((custom.price[id] ?? 1) - 1) * 100)} %</label>
                          <input type="range" min={0.5} max={1.5} step={0.05} value={custom.price[id] ?? 1} onChange={(e) => setCustom({ ...custom, price: { ...custom.price, [id]: +e.target.value } })} />
                        </div>
                      ))}
                      <div className="row between" style={{ fontWeight: 600 }}>
                        <span>Actuel : {baseline ? eur(baseline.stress.at(-1)!.marginEUR) : "—"}</span>
                        <span>Plan : {eur(plan.stress.at(-1)!.marginEUR)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card" style={{ padding: 0, overflow: "auto" }}>
                  <table className="t">
                    <thead>
                      <tr><th>Parcelle</th><th className="num">ha</th><th>Actuel</th><th>Proposé</th><th className="num">Adéquation</th><th className="num">Rendement</th><th className="num">Marge/ha</th><th className="num">Marge</th><th>Pourquoi</th></tr>
                    </thead>
                    <tbody>
                      {plan.assignments.map((a, i) => {
                        const p = ready[i];
                        const suit = contexts[i].suitability[a.cropId];
                        const changed = p.currentCropId !== a.cropId;
                        return (
                          <tr key={a.parcelId}>
                            <td>{p.name}</td>
                            <td className="num">{fmt(p.areaHa, 2)}</td>
                            <td className="small">{CROP_BY_ID[p.currentCropId ?? ""]?.label ?? "—"}</td>
                            <td><span className="row" style={{ gap: 6, fontWeight: changed ? 600 : 400 }}><span className="swatch" style={{ background: CROP_BY_ID[a.cropId].color }} />{CROP_BY_ID[a.cropId].label}{a.irrigated ? " (irr.)" : ""}</span></td>
                            <td className="num">{suit?.score ?? "—"}</td>
                            <td className="num small">{a.eval.products.map((x) => `${fmt(x.yieldTPerHa, 1)} t`).join(" + ") || "—"}</td>
                            <td className="num">{eur(a.eval.marginPerHa)}</td>
                            <td className="num">{eur(a.marginEUR)}</td>
                            <td className="small muted" style={{ maxWidth: 320 }}>
                              {[...a.eval.notes, ...(suit?.factors.filter((f) => f.factor < 0.95).map((f) => f.detail) ?? []), contexts[i].measuredYields?.[a.cropId] ? "Rendement issu de votre suivi" : "", p.lockedCropId ? "Culture imposée" : ""].filter(Boolean).join(" · ") || "Bonne adéquation, aucune contrainte"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="card row wrap no-print">
                  <input className="field" style={{ flex: 1, minWidth: 200, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 9 }} placeholder="Nom du scénario (ex. Campagne 2027 — diversification)" value={name} onChange={(e) => setName(e.target.value)} />
                  <button className="btn dark" onClick={() => {
                    saveScenario({ id: newId(), name: name || `Scénario du ${new Date().toLocaleDateString("fr-FR")}`, createdAt: new Date().toISOString(), objective, constraints, parcelIds: ready.map((p) => p.id), plan, baseline });
                    setName("");
                  }}><Save size={15} /> Enregistrer</button>
                  <button className="btn" onClick={exportCsv}><Download size={15} /> Export CSV</button>
                  <button className="btn" onClick={() => window.print()}><Printer size={15} /> Imprimer / PDF</button>
                  <button className="btn" onClick={() => ask("Explique-moi ce plan d'assolement : pourquoi ces changements, quels compromis et quels risques, et par quoi commencer concrètement cette campagne ?")}><MessageCircle size={15} /> Expliquer avec l’assistant</button>
                </div>
                <p className="small muted">
                  Hypothèses : références économiques nationales indicatives (modifiables), rendements ajustés par l'adéquation sol × climat × relief, ou vos rendements mesurés quand ils existent. Effets du précédent cultural inclus. Marge brute hors charges de structure et aides PAC. À valider avec votre conseiller avant toute décision.
                </p>
              </>
            )}

            {scenarios.length > 0 && (
              <div className="card no-print">
                <h3>Scénarios enregistrés</h3>
                <table className="t">
                  <thead><tr><th>Nom</th><th>Date</th><th>Objectif</th><th className="num">Marge</th><th className="num">Pire cas</th><th className="num">Diversité</th><th /></tr></thead>
                  <tbody>
                    {scenarios.map((s) => (
                      <tr key={s.id}>
                        <td>{s.name}</td>
                        <td className="small">{new Date(s.createdAt).toLocaleDateString("fr-FR")}</td>
                        <td className="small">{OBJECTIVES.find((o) => o.id === s.objective)?.label}</td>
                        <td className="num">{eur(s.plan.marginEUR)}</td>
                        <td className="num">{eur(s.plan.worstCaseMarginEUR)}</td>
                        <td className="num">{fmt(s.plan.diversityIndex, 2)}</td>
                        <td><button className="btn sm danger ghost" aria-label="Supprimer le scénario" title="Supprimer" onClick={() => removeScenario(s.id)}><Trash2 size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Kpi({ label, value, before, after, money, invert }: { label: string; value: string; before?: number; after: number; money?: boolean; invert?: boolean }) {
  return (
    <div className="kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {before != null && <div className="small muted">avant : {money ? eur(before) : fmt(before, 2)} <Delta a={before} b={after} money={money} invert={invert} /></div>}
    </div>
  );
}

const pos = (v: string) => Math.max(0, Number(v) || 0);

function AssumptionsEditor({ value, onChange }: { value: Assumptions; onChange: (a: Assumptions) => void }) {
  const setCrop = (id: string, k: keyof Assumptions["crops"][string], v: number | undefined) =>
    onChange({ ...value, crops: { ...value.crops, [id]: { ...value.crops[id], [k]: v } } });
  return (
    <div className="stack">
      <div className="alert">
        Valeurs pré-remplies = références nationales indicatives (Agreste, FranceAgriMer, Arvalis, Terres Inovia). Remplacez-les par <b>vos</b> prix de vente, rendements et charges : ils sont enregistrés dans votre compte. Vos rendements mesurés (onglet Suivi) priment automatiquement.
      </div>
      <div className="card">
        <h3>Énergie et eau d'irrigation</h3>
        <div className="grid c4">
          <div className="field"><label>kWh par m³ pompé</label><input type="number" step={0.05} value={value.energy.kWhPerM3} onChange={(e) => onChange({ ...value, energy: { ...value.energy, kWhPerM3: pos(e.target.value) } })} /></div>
          <div className="field"><label>Prix électricité (€/kWh HT)</label><input type="number" step={0.01} value={value.energy.pricePerKWh} onChange={(e) => onChange({ ...value, energy: { ...value.energy, pricePerKWh: pos(e.target.value) } })} /></div>
          <div className="field"><label>Redevance eau (€/m³)</label><input type="number" step={0.01} value={value.energy.waterFeePerM3} onChange={(e) => onChange({ ...value, energy: { ...value.energy, waterFeePerM3: pos(e.target.value) } })} /></div>
          <div className="field"><label>Prix de l'azote (€/kg N)</label><input type="number" step={0.05} value={value.nitrogenPricePerKg} onChange={(e) => onChange({ ...value, nitrogenPricePerKg: pos(e.target.value) })} /></div>
        </div>
      </div>
      <div className="card" style={{ padding: 0, overflow: "auto" }}>
        <table className="t">
          <thead><tr><th>Culture</th><th className="num">Rendement sec (t/ha)</th><th className="num">Rendement irrigué</th><th className="num">Prix (€/t)</th><th className="num">Charges (€/ha)</th><th className="num">Irrigation (mm)</th></tr></thead>
          <tbody>
            {CROPS.map((c) => {
              const e = value.crops[c.id];
              const num = (k: keyof typeof e, step = 0.1, disabled = false) => (
                <input type="number" step={step} disabled={disabled} value={e[k] ?? ""} onChange={(ev) => setCrop(c.id, k, ev.target.value === "" ? undefined : +ev.target.value)} />
              );
              const assoc = !!c.components;
              return (
                <tr key={c.id}>
                  <td><span className="row" style={{ gap: 6 }}><span className="swatch" style={{ background: c.color }} />{c.label}</span>{assoc && <div className="small muted">Rendements et prix des composantes</div>}</td>
                  <td>{num("yieldTPerHa", 0.1, assoc)}</td>
                  <td>{num("irrigatedYieldTPerHa", 0.1, assoc)}</td>
                  <td>{num("pricePerT", 5, assoc)}</td>
                  <td>{num("variableCostPerHa", 10)}</td>
                  <td>{num("irrigationMm", 10, assoc)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => confirm("Revenir aux valeurs de référence ?") && onChange(defaultAssumptions())}><RotateCcw size={14} /> Valeurs de référence</button>
    </div>
  );
}
