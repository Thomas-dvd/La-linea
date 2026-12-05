import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Compass, Download, Layers3, MessageCircle, ShieldAlert } from "lucide-react";
import MapView from "../components/MapView";
import { useDiagnostic } from "../components/Diagnostic";
import { ANTAGONISMS, rankAssociations, type Association, type Scale } from "../lib/engine/associations";
import { CROP_BY_ID } from "../lib/engine/crops";
import { evaluateOption } from "../lib/engine/economics";
import { stripAreas, stripPlan } from "../lib/strips";
import { buildContext, download, toCsv } from "../lib/planning";
import { effectiveDiagnostic } from "../lib/soilAnalysis";
import { eur, fmt } from "../lib/geo";
import { useStore } from "../lib/store";
import { useCopilot } from "../lib/copilotStore";
import { useWide } from "../lib/useWide";
import { useProjectModel } from "../lib/useProjectModel";
import { rankMixes } from "../lib/engine/projet";

const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
const EVIDENCE_COLOR = { forte: "#1DA57C", modérée: "#c98a12", empirique: "#8a7f6a" } as const;

export default function AssociationsPage() {
  const { parcels, diagnostics, setDiagnostic, campaigns, assumptions, selectedParcelId, select } = useStore();
  const setCtx = useCopilot((s) => s.setContext);
  const wide = useWide();
  const ask = useCopilot((s) => s.ask);
  const [parcelId, setParcelId] = useState<string>(selectedParcelId ?? parcels[0]?.id ?? "");
  const parcel = parcels.find((p) => p.id === parcelId);
  const { diag: rawDiag, loading } = useDiagnostic(parcel?.id ?? null, parcel?.geometry ?? null, parcel ? diagnostics[parcel.id] : undefined, (d) => parcel && setDiagnostic(parcel.id, d));
  const diag = parcel && rawDiag ? effectiveDiagnostic(parcel, rawDiag) : null;
  const [scale, setScale] = useState<Scale | "toutes">("toutes");
  const [chosen, setChosen] = useState<string | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [bearing, setBearing] = useState<number | null>(null);

  const { model, firstHarvestYear } = useProjectModel(parcel, rawDiag);
  // Grandes cultures : chaque espèce passe par le Programme 2 avec la météo réelle des dix dernières années
  const predicted = useMemo(() => (model ? Object.fromEntries(rankMixes(model, firstHarvestYear).map((r) => [r.spec.id, r])) : {}), [model, firstHarvestYear]);
  const ranking = useMemo(() => {
    if (!diag || !parcel) return [];
    return rankAssociations(diag, parcel.irrigable, scale === "toutes" ? undefined : scale)
      .map((r) => {
        const p = predicted[r.assoc.id];
        return p ? { ...r, score: p.result.score, blockers: p.result.blocked ? [p.result.blocked] : r.blockers } : r;
      })
      // Associations simulées espèce par espèce d'abord ; les autres (maraîchage, agroforesterie) ont une note simplifiée
      .sort((x, y) => Number(x.blockers.length > 0) - Number(y.blockers.length > 0) || Number(!predicted[x.assoc.id]) - Number(!predicted[y.assoc.id]) || y.score - x.score || (predicted[y.assoc.id]?.result.margin.mean ?? -1e9) - (predicted[x.assoc.id]?.result.margin.mean ?? -1e9));
  }, [diag, parcel, scale, predicted]);
  const current = ranking.find((r) => r.assoc.id === chosen) ?? ranking[0];
  const assoc: Association | undefined = current?.assoc;

  useEffect(() => setWidths({}), [assoc?.id]);
  const autoBearing = diag?.relief?.aspectDeg != null && diag.relief.slopePct > 2 ? (diag.relief.aspectDeg + 90) % 180 : 0;
  const effBearing = bearing ?? autoBearing;

  const pattern = useMemo(() => {
    if (!assoc) return [];
    return assoc.members.map((m) => ({
      name: m.name, color: m.color, heightM: m.heightM,
      widthM: widths[m.name] ?? (m.stripWidthM || (assoc.layout === "mélange" ? 0 : 1)),
    }));
  }, [assoc, widths]);
  const mixed = assoc?.layout === "mélange" && pattern.every((p) => p.widthM === 0);
  const strips = useMemo(() => {
    if (!parcel || !assoc) return null;
    if (mixed) {
      // Mélange sur le rang : on représente la parcelle entière à la hauteur de la plante la plus haute
      const tall = [...assoc.members].sort((a, b) => b.heightM - a.heightM)[0];
      return { type: "FeatureCollection" as const, features: [{ type: "Feature" as const, geometry: parcel.geometry, properties: { name: assoc.label, color: tall.color, heightM: tall.heightM, index: 0 } }] };
    }
    return stripPlan(parcel.geometry, pattern, effBearing);
  }, [parcel, assoc, pattern, effBearing, mixed]);
  const areas = useMemo(() => (strips && !mixed ? stripAreas(strips as ReturnType<typeof stripPlan>) : {}), [strips, mixed]);

  const econ = useMemo(() => {
    if (!assoc?.economicCropId || !parcel || !diag) return null;
    const ctx = buildContext(parcel, diag, campaigns);
    const ev = evaluateOption(ctx, assoc.economicCropId, false, assumptions);
    const mono = (ctx.previousCropId && CROP_BY_ID[ctx.previousCropId]) ? evaluateOption(ctx, ctx.previousCropId, parcel.irrigable && !!assumptions.crops[ctx.previousCropId]?.irrigationMm, assumptions) : null;
    return { ev, mono };
  }, [assoc, parcel, diag, campaigns, assumptions]);

  useEffect(() => {
    setCtx("associations", assoc && parcel ? {
      parcelle: parcel.name, association: assoc.label, ler: assoc.ler, niveauDePreuve: assoc.evidence, mecanismes: assoc.mechanisms,
      adequation: current?.score, raisons: current?.reasons, blocages: current?.blockers, surfacesBandesHa: areas, orientationBandesDeg: effBearing,
      margeEstimeeHa: econ?.ev.marginPerHa, top3: ranking.slice(0, 3).map((r) => ({ nom: r.assoc.label, score: r.score })),
    } : null);
    return () => setCtx("associations", null);
  }, [assoc, parcel, current, areas, effBearing, econ, ranking, setCtx]);

  if (!parcels.length) {
    return <div className="page"><div className="page-narrow"><div className="empty">Ajoutez d'abord une parcelle depuis <Link to="/carte">la carte</Link> (ou dessinez votre jardin / champ).</div></div></div>;
  }

  return (
    <div className="map-layout inspector-open">
      <MapView parcels={parcel ? [parcel] : []} colors={{}} showRpg={false} strips={strips} flatParcels fitToParcels={1} key={parcelId} insetRight={wide ? 424 : 0}>
        {assoc && (
          <div className="map-overlay legend-wrap">
            <div className="float legend">
              <div className="head">{assoc.label}</div>
              {assoc.members.map((m) => <div key={m.name} className="item"><span className="swatch" style={{ background: m.color }} />{m.name} · {fmt(m.heightM, 1)} m{areas[m.name] ? ` · ${fmt(areas[m.name], 2)} ha` : ""}</div>)}
              <div className="muted" style={{ marginTop: 6 }}>Hauteurs ×4 pour la lisibilité</div>
            </div>
          </div>
        )}
      </MapView>
      <aside className="inspector" aria-label="Cultures associées">
        <div className="inspector-head flat">
          <div className="top"><div className="title">
            <h2>Cultures associées</h2>
            <div className="meta">Classées selon le sol, le climat et le relief de la parcelle, avec leur niveau de preuve.</div>
          </div></div>
        </div>
        <div className="inspector-body stack">
        <div className="grid c2">
          <div className="field">
            <label>Parcelle</label>
            <select value={parcelId} onChange={(e) => { setParcelId(e.target.value); select(e.target.value); setChosen(null); setBearing(null); }}>
              {parcels.map((p) => <option key={p.id} value={p.id}>{p.name} ({fmt(p.areaHa, 2)} ha)</option>)}
            </select>
          </div>
          <div className="field">
            <label>Échelle</label>
            <select value={scale} onChange={(e) => { setScale(e.target.value as Scale | "toutes"); setChosen(null); }}>
              <option value="toutes">Toutes</option><option value="grandes cultures">Grandes cultures</option><option value="maraîchage">Maraîchage</option><option value="agroforesterie">Agroforesterie</option>
            </select>
          </div>
        </div>
        {loading && <div className="card row"><span className="loader" /> Diagnostic de la parcelle…</div>}
        {diag && ranking.length > 0 && (
          <>
            <div className="card" style={{ padding: 0 }}>
              <table className="t">
                <thead><tr><th>Association</th><th className="num">LER</th><th className="num">Score</th></tr></thead>
                <tbody>
                  {ranking.map((r, i) => (
                    <tr key={r.assoc.id} onClick={() => setChosen(r.assoc.id)} style={{ cursor: "pointer", background: r.assoc.id === assoc?.id ? "#E6F4EE" : undefined }}>
                      <td>
                        <button type="button" className="row-pick" aria-pressed={r.assoc.id === assoc?.id} onClick={(e) => { e.stopPropagation(); setChosen(r.assoc.id); }} style={{ fontWeight: i < 3 ? 600 : 400 }}>{i < 3 && !r.blockers.length ? `${i + 1}. ` : ""}{r.assoc.label}</button>
                        <div className="small" style={{ color: EVIDENCE_COLOR[r.assoc.evidence] }}>preuve {r.assoc.evidence} · {r.assoc.scale}</div>
                        <div className="small muted">{predicted[r.assoc.id]
                          ? <>Marge prévue <b style={{ color: "var(--ink)" }}>{eur(predicted[r.assoc.id].result.margin.p50)}/ha</b> ({eur(predicted[r.assoc.id].result.margin.p10)} à {eur(predicted[r.assoc.id].result.margin.p90)})</>
                          : <span title="Pas de références de rendement : note simplifiée (pH, pluie, chaleur, gel), non comparable aux associations simulées">Évaluation simplifiée, sans marge prévue</span>}</div>
                        {r.blockers.length > 0 && <div className="small" style={{ color: "var(--danger)" }}>{r.blockers.join(" ; ")}</div>}
                      </td>
                      <td className="num small">{fmt(r.assoc.ler[0], 2)}–{fmt(r.assoc.ler[1], 2)}</td>
                      <td className="num" style={{ fontWeight: 600, color: r.score >= 75 ? "var(--ok)" : r.score >= 55 ? "var(--warn)" : "var(--danger)" }}>{r.score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {assoc && current && (
              <>
                <div className="card stack">
                  <h3 style={{ margin: 0 }}>{assoc.label}</h3>
                  <div className="row wrap">{assoc.mechanisms.map((m) => <span key={m} className="tag">{m}</span>)}</div>
                  <p style={{ margin: 0 }}>{assoc.benefits}</p>
                  <p className="small" style={{ margin: 0 }}><b>Points de vigilance :</b> {assoc.watchouts}</p>
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{current.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  <p className="small muted" style={{ margin: 0 }}><BookOpen size={12} style={{ verticalAlign: -1 }} /> {assoc.sources}</p>
                  {predicted[assoc.id] && (() => {
                    const p = predicted[assoc.id];
                    return (
                      <div className="alert ok">
                        <div>Récolte {p.result.harvestYear}, simulée avec la météo réelle des dix dernières années :</div>
                        <ul className="small" style={{ margin: "4px 0", paddingLeft: 18 }}>
                          {p.result.products.map((x) => <li key={x.cropId}>{x.label} : <b>{fmt(x.yield.p50, 1)} t/ha</b> ({fmt(x.yield.p10, 1)} à {fmt(x.yield.p90, 1)} t selon l'année) · aptitude {p.members.find((m) => m.cropId === x.cropId)?.score ?? "—"}/100</li>)}
                        </ul>
                        Marge prévue <b>{eur(p.result.margin.p50)}/ha</b> (de {eur(p.result.margin.p10)} une mauvaise année à {eur(p.result.margin.p90)} une bonne).
                        {p.result.limiting && <> Facteur limitant : {p.result.limiting.toLowerCase()}.</>}
                        {" "}<Link to="/projet">Voir le projet sur plusieurs années</Link>.
                      </div>
                    );
                  })()}
                  {!predicted[assoc.id] && econ && (
                    <div className="alert ok">
                      Marge estimée : <b>{eur(econ.ev.marginPerHa)}/ha</b> ({econ.ev.products.map((p) => `${CROP_BY_ID[p.cropId].label} ${fmt(p.yieldTPerHa, 1)} t`).join(" + ")})
                      {econ.mono && <> — contre {eur(econ.mono.marginPerHa)}/ha pour {CROP_BY_ID[econ.mono.cropId].label} seul.</>}
                      {" "}Intégrable dans la <Link to="/simulation">simulation d'assolement</Link>.
                    </div>
                  )}
                </div>

                <div className="card stack">
                  <h3 style={{ margin: 0 }}><Layers3 size={16} /> Plan d'implantation 3D</h3>
                  {mixed ? (
                    <p className="small muted" style={{ margin: 0 }}>Semis en mélange sur le même rang : toute la parcelle est semée avec les deux espèces. Vous pouvez aussi passer en bandes :</p>
                  ) : (
                    <p className="small muted" style={{ margin: 0 }}>Bandes découpées sur le contour réel de la parcelle. Orientation automatique perpendiculaire à la pente (anti-érosion) si la pente dépasse 2 %.</p>
                  )}
                  {assoc.members.map((m) => (
                    <div className="field" key={m.name}>
                      <label>Largeur de bande — {m.name} : {fmt(pattern.find((p) => p.name === m.name)?.widthM ?? 0, 1)} m</label>
                      <input type="range" min={0} max={assoc.scale === "maraîchage" ? 4 : 36} step={assoc.scale === "maraîchage" ? 0.2 : 1.5} value={pattern.find((p) => p.name === m.name)?.widthM ?? 0} onChange={(e) => setWidths({ ...widths, [m.name]: +e.target.value })} />
                    </div>
                  ))}
                  <div className="field">
                    <label><Compass size={12} style={{ verticalAlign: -1 }} /> Orientation des bandes : {fmt(effBearing)}° {bearing == null ? "(auto)" : ""}</label>
                    <input type="range" min={0} max={179} value={effBearing} onChange={(e) => setBearing(+e.target.value)} />
                  </div>
                  {!mixed && Object.keys(areas).length > 0 && (
                    <table className="t">
                      <thead><tr><th>Composante</th><th className="num">Surface</th><th className="num">Part</th></tr></thead>
                      <tbody>
                        {Object.entries(areas).map(([n, ha]) => (
                          <tr key={n}><td>{n}</td><td className="num">{fmt(ha, 2)} ha</td><td className="num">{fmt((ha / (parcel?.areaHa || 1)) * 100)} %</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <div>
                    <div className="small muted" style={{ marginBottom: 4 }}>Calendrier</div>
                    {assoc.members.map((m) => (
                      <div key={m.name} className="row" style={{ gap: 2, marginBottom: 3 }}>
                        <span className="small" style={{ width: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</span>
                        {MONTHS.map((mo, i) => {
                          const sow = m.sowMonths.includes(i + 1), har = m.harvestMonths.includes(i + 1);
                          return <span key={mo} title={`${mo}${sow ? " — semis" : ""}${har ? " — récolte" : ""}`} style={{ flex: 1, height: 14, borderRadius: 3, background: sow && har ? "linear-gradient(90deg,#1DA57C 50%,#dda15e 50%)" : sow ? "#1DA57C" : har ? "#dda15e" : "#F1EEE7" }} />;
                        })}
                      </div>
                    ))}
                    <div className="row small muted" style={{ gap: 12 }}><span><span className="swatch" style={{ background: "#1DA57C" }} /> semis</span><span><span className="swatch" style={{ background: "#dda15e" }} /> récolte</span></div>
                  </div>
                  <div className="row wrap">
                    <button className="btn" onClick={() => download(`terra-association-${assoc.id}.csv`, toCsv([
                      ["Parcelle", parcel?.name ?? ""], ["Association", assoc.label], ["Orientation (°)", effBearing], ["LER attendu", `${assoc.ler[0]}–${assoc.ler[1]}`], ["Niveau de preuve", assoc.evidence], [],
                      ["Composante", "Largeur de bande (m)", "Surface (ha)", "Semis (mois)", "Récolte (mois)"],
                      ...assoc.members.map((m) => [m.name, pattern.find((p) => p.name === m.name)?.widthM ?? 0, areas[m.name] ?? parcel?.areaHa ?? 0, m.sowMonths.map((x) => MONTHS[x - 1]).join(" "), m.harvestMonths.map((x) => MONTHS[x - 1]).join(" ")]),
                      [], ["Sources", assoc.sources],
                    ]))}><Download size={14} /> Plan CSV</button>
                    <button className="btn" onClick={() => ask(`Pour ma parcelle « ${parcel?.name} », explique-moi comment mettre en place l'association ${assoc.label} : densités de semis, matériel, récolte et tri, et les risques à surveiller.`)}><MessageCircle size={14} /> Mode d'emploi (assistant)</button>
                  </div>
                </div>
              </>
            )}

            <div className="card">
              <h3><ShieldAlert size={16} /> Incompatibilités connues</h3>
              <table className="t">
                <tbody>
                  {ANTAGONISMS.map((x) => (
                    <tr key={x.a + x.b}>
                      <td><b>{x.a}</b> ✕ {x.b}<div className="small muted">{x.why}</div></td>
                      <td className="small" style={{ color: EVIDENCE_COLOR[x.evidence] }}>{x.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        </div>
      </aside>
    </div>
  );
}
