import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import { CROP_BY_ID } from "../lib/engine/crops";
import { campaignMarginPerHa, newId, useStore, type Campaign } from "../lib/store";
import { download, toCsv } from "../lib/planning";
import { eur, fmt } from "../lib/geo";
import { CropSelect } from "./FarmPage";

const COST_FIELDS: { k: keyof Campaign; label: string }[] = [
  { k: "seedCost", label: "Semences (€/ha)" },
  { k: "fertilizerCost", label: "Engrais (€/ha)" },
  { k: "phytoCost", label: "Phytos (€/ha)" },
  { k: "fuelCost", label: "Carburant (€/ha)" },
  { k: "electricityCost", label: "Électricité (€/ha)" },
  { k: "otherCost", label: "Autres charges (€/ha)" },
];

function blank(parcelId: string, cropId?: string): Campaign {
  return {
    id: newId(), parcelId, year: new Date().getFullYear(), cropId: cropId ?? "ble_tendre", irrigated: false,
    yieldTPerHa: 0, pricePerT: 0, seedCost: 0, fertilizerCost: 0, phytoCost: 0, fuelCost: 0,
    electricityKWh: 0, electricityCost: 0, waterM3: 0, otherCost: 0, subsidiesPerHa: 0,
  };
}

export default function TrackingPage() {
  const { parcels, campaigns, saveCampaign, removeCampaign, assumptions } = useStore();
  const [params] = useSearchParams();
  const initialParcel = params.get("parcelle") ?? parcels[0]?.id ?? "";
  const [editing, setEditing] = useState<Campaign | null>(() => {
    const p = parcels.find((x) => x.id === initialParcel);
    return params.get("parcelle") && p ? blank(p.id, p.currentCropId) : null;
  });
  const [filter, setFilter] = useState<string>("all");

  const byId = Object.fromEntries(parcels.map((p) => [p.id, p]));
  const rows = campaigns.filter((c) => byId[c.parcelId] && (filter === "all" || c.parcelId === filter)).sort((a, b) => b.year - a.year || byId[a.parcelId].name.localeCompare(byId[b.parcelId].name));

  const yearly = useMemo(() => {
    const m = new Map<number, { year: number; marge: number; charges: number; electricite: number; kWh: number; eau: number; ha: number }>();
    campaigns.filter((c) => byId[c.parcelId]).forEach((c) => {
      const ha = byId[c.parcelId].areaHa;
      const y = m.get(c.year) ?? { year: c.year, marge: 0, charges: 0, electricite: 0, kWh: 0, eau: 0, ha: 0 };
      y.marge += campaignMarginPerHa(c) * ha;
      y.charges += (c.seedCost + c.fertilizerCost + c.phytoCost + c.fuelCost + c.electricityCost + c.otherCost) * ha;
      y.electricite += c.electricityCost * ha;
      y.kWh += c.electricityKWh * ha;
      y.eau += c.waterM3 * ha;
      y.ha += ha;
      m.set(c.year, y);
    });
    return [...m.values()].sort((a, b) => a.year - b.year).map((y) => ({ ...y, margeHa: y.ha ? y.marge / y.ha : 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaigns, parcels]);

  const exportCsv = () => {
    const header = ["Année", "Parcelle", "Surface (ha)", "Culture", "Irriguée", "Rendement (t/ha)", "Prix (€/t)", ...COST_FIELDS.map((f) => f.label), "Électricité (kWh/ha)", "Eau (m³/ha)", "Aides (€/ha)", "Marge (€/ha)", "Marge (€)", "Notes"];
    download(`terra-suivi-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([header, ...rows.map((c) => {
      const p = byId[c.parcelId];
      return [c.year, p.name, p.areaHa, CROP_BY_ID[c.cropId]?.label ?? c.cropId, c.irrigated ? "oui" : "non", c.yieldTPerHa, c.pricePerT, ...COST_FIELDS.map((f) => c[f.k] as number), c.electricityKWh, c.waterM3, c.subsidiesPerHa, campaignMarginPerHa(c), campaignMarginPerHa(c) * p.areaHa, c.notes ?? ""];
    })]));
  };

  if (!parcels.length) {
    return <div className="page"><div className="page-narrow"><div className="empty">Ajoutez d'abord vos parcelles depuis <Link to="/carte">la carte</Link>.</div></div></div>;
  }

  return (
    <div className="page">
      <div className="page-narrow stack">
        <div className="page-head">
          <div>
            <h1>Résultats</h1>
            <div className="sub">Notez vos rendements, coûts, eau et électricité réels après chaque récolte pour comparer avant et après.</div>
          </div>
          <div className="row wrap">
            <select className="btn" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">Toutes les parcelles</option>
              {parcels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="btn" onClick={exportCsv} disabled={!rows.length}><Download size={15} /> Export CSV</button>
            <button className="btn primary" onClick={() => {
              const p = parcels.find((x) => x.id === (filter !== "all" ? filter : initialParcel)) ?? parcels[0];
              setEditing(blank(p.id, p.currentCropId));
            }}><Plus size={15} /> Saisir une récolte</button>
          </div>
        </div>

        {editing && <CampaignForm key={editing.id} value={editing} onCancel={() => setEditing(null)} onSave={async (c) => { await saveCampaign(c); setEditing(null); }} prices={assumptions.crops} />}

        {yearly.length > 0 && (
          <div className="grid c2">
            <div className="card">
              <h3>Marge et charges par campagne</h3>
              <div style={{ height: 240 }}>
                <ResponsiveContainer>
                  <ComposedChart data={yearly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" />
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(v) => `${Math.round(v / 1000)} k€`} tick={{ fontSize: 11 }} width={48} />
                    <Tooltip formatter={(v) => eur(Number(v))} />
                    <Legend />
                    <Bar dataKey="marge" name="Marge" fill="#1DA57C" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="charges" name="Charges" fill="#dda15e" radius={[3, 3, 0, 0]} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <h3>Électricité et eau</h3>
              <div style={{ height: 240 }}>
                <ResponsiveContainer>
                  <ComposedChart data={yearly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" />
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="k" tick={{ fontSize: 11 }} width={48} />
                    <YAxis yAxisId="e" orientation="right" tick={{ fontSize: 11 }} width={48} />
                    <Tooltip />
                    <Legend />
                    <Bar yAxisId="k" dataKey="kWh" name="Électricité (kWh)" fill="#f4a261" radius={[3, 3, 0, 0]} />
                    <Line yAxisId="e" dataKey="eau" name="Eau (m³)" stroke="#2b6cb0" strokeWidth={2} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {yearly.length >= 2 && (() => {
          const a = yearly[yearly.length - 2], b = yearly[yearly.length - 1];
          const d = (x: number, y: number) => (x ? ((y - x) / Math.abs(x)) * 100 : 0);
          return (
            <div className="grid c4">
              <div className="kpi"><div className="label">Marge/ha {a.year} → {b.year}</div><div className="value">{eur(b.margeHa)}</div><div className={`delta ${b.margeHa >= a.margeHa ? "up" : "down"}`}>{fmt(d(a.margeHa, b.margeHa))} %</div></div>
              <div className="kpi"><div className="label">Charges</div><div className="value">{eur(b.charges)}</div><div className={`delta ${b.charges <= a.charges ? "up" : "down"}`}>{fmt(d(a.charges, b.charges))} %</div></div>
              <div className="kpi"><div className="label">Électricité</div><div className="value">{fmt(b.kWh)} kWh</div><div className={`delta ${b.kWh <= a.kWh ? "up" : "down"}`}>{fmt(d(a.kWh, b.kWh))} %</div></div>
              <div className="kpi"><div className="label">Eau</div><div className="value">{fmt(b.eau)} m³</div><div className={`delta ${b.eau <= a.eau ? "up" : "down"}`}>{fmt(d(a.eau, b.eau))} %</div></div>
            </div>
          );
        })()}

        {rows.length === 0 ? (
          <div className="empty">Aucune campagne saisie. Enregistrez vos récoltes passées pour mesurer l'effet de vos changements et affiner les simulations (vos rendements réels remplacent les références).</div>
        ) : (
          <div className="card" style={{ padding: 0, overflow: "auto" }}>
            <table className="t">
              <thead><tr><th>Année</th><th>Parcelle</th><th>Culture</th><th className="num">Rendement</th><th className="num">Prix</th><th className="num">Charges/ha</th><th className="num">kWh/ha</th><th className="num">Marge/ha</th><th className="num">Marge</th><th /></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const p = byId[c.parcelId];
                  const costs = COST_FIELDS.reduce((s, f) => s + (c[f.k] as number), 0);
                  return (
                    <tr key={c.id}>
                      <td>{c.year}</td>
                      <td>{p.name}</td>
                      <td><span className="row" style={{ gap: 6 }}><span className="swatch" style={{ background: CROP_BY_ID[c.cropId]?.color }} />{CROP_BY_ID[c.cropId]?.label}{c.irrigated ? " (irr.)" : ""}</span></td>
                      <td className="num">{fmt(c.yieldTPerHa, 2)} t/ha</td>
                      <td className="num">{eur(c.pricePerT)}/t</td>
                      <td className="num">{eur(costs)}</td>
                      <td className="num">{fmt(c.electricityKWh)}</td>
                      <td className="num">{eur(campaignMarginPerHa(c))}</td>
                      <td className="num">{eur(campaignMarginPerHa(c) * p.areaHa)}</td>
                      <td>
                        <div className="row">
                          <button className="btn sm" aria-label="Modifier la campagne" title="Modifier" onClick={() => setEditing(c)}><Pencil size={13} /></button>
                          <button className="btn sm danger" aria-label="Supprimer la campagne" title="Supprimer" onClick={() => confirm("Supprimer cette campagne ?") && removeCampaign(c.id)}><Trash2 size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function CampaignForm({ value, onSave, onCancel, prices }: { value: Campaign; onSave: (c: Campaign) => void; onCancel: () => void; prices: Record<string, { pricePerT?: number } | undefined> }) {
  const { parcels } = useStore();
  const [c, setC] = useState(value);
  const refPrice = prices[c.cropId]?.pricePerT;
  const n = (k: keyof Campaign) => (
    <input type="number" step="any" min={0} value={(c[k] as number) || ""} onChange={(e) => { const v = e.target.value === "" ? 0 : +e.target.value; if (Number.isFinite(v) && v >= 0) setC({ ...c, [k]: v }); }} />
  );
  const p = parcels.find((x) => x.id === c.parcelId);
  const valid = c.year > 1990 && c.year < 2100 && c.cropId && c.parcelId;
  return (
    <div className="card stack">
      <h3>{value.yieldTPerHa ? "Modifier la campagne" : "Nouvelle campagne"}</h3>
      <div className="grid c4">
        <div className="field"><label>Parcelle</label>
          <select value={c.parcelId} onChange={(e) => setC({ ...c, parcelId: e.target.value })}>{parcels.map((x) => <option key={x.id} value={x.id}>{x.name} ({fmt(x.areaHa, 2)} ha)</option>)}</select>
        </div>
        <div className="field"><label>Année de récolte</label><input type="number" value={c.year} onChange={(e) => setC({ ...c, year: +e.target.value })} /></div>
        <div className="field"><label>Culture</label><CropSelect value={c.cropId} onChange={(v) => v && setC({ ...c, cropId: v })} /></div>
        <div className="field"><label>Irriguée</label><select value={c.irrigated ? "1" : "0"} onChange={(e) => setC({ ...c, irrigated: e.target.value === "1" })}><option value="0">Non</option><option value="1">Oui</option></select></div>
        <div className="field"><label>Rendement (t/ha)</label>{n("yieldTPerHa")}</div>
        <div className="field"><label>Prix de vente (€/t){refPrice ? ` — réf. ${refPrice}` : ""}</label>{n("pricePerT")}</div>
        <div className="field"><label>Aides couplées / éco-régime (€/ha)</label>{n("subsidiesPerHa")}</div>
        {COST_FIELDS.map((f) => <div className="field" key={f.k}><label>{f.label}</label>{n(f.k)}</div>)}
        <div className="field"><label>Électricité (kWh/ha)</label>{n("electricityKWh")}</div>
        <div className="field"><label>Eau prélevée (m³/ha)</label>{n("waterM3")}</div>
      </div>
      <div className="field"><label>Notes (accidents climatiques, interventions…)</label><input value={c.notes ?? ""} onChange={(e) => setC({ ...c, notes: e.target.value })} /></div>
      <div className="row between wrap">
        <div className="muted">Marge : <b>{eur(campaignMarginPerHa(c))}/ha</b>{p ? ` · ${eur(campaignMarginPerHa(c) * p.areaHa)} sur la parcelle` : ""}</div>
        <div className="row"><button className="btn ghost" onClick={onCancel}>Annuler</button><button className="btn primary" disabled={!valid} onClick={() => onSave(c)}>Enregistrer</button></div>
      </div>
    </div>
  );
}
