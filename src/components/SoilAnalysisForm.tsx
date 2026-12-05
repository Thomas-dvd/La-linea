import { useState } from "react";
import { FlaskConical } from "lucide-react";
import type { Parcel, SoilAnalysis } from "../lib/types";
import { useStore } from "../lib/store";

const FIELDS: { k: keyof SoilAnalysis; label: string; step: number }[] = [
  { k: "ph", label: "pH eau", step: 0.1 },
  { k: "clayPct", label: "Argile (%)", step: 1 },
  { k: "siltPct", label: "Limon (%)", step: 1 },
  { k: "sandPct", label: "Sable (%)", step: 1 },
  { k: "organicMatterPct", label: "Matière organique (%)", step: 0.1 },
  { k: "cec", label: "CEC (cmol+/kg)", step: 0.5 },
  { k: "pOlsen", label: "P₂O₅ Olsen (mg/kg)", step: 1 },
  { k: "kExch", label: "K₂O éch. (mg/kg)", step: 1 },
  { k: "limestonePct", label: "Calcaire total (%)", step: 0.5 },
];

/** Saisie d'une analyse de terre : les valeurs mesurées remplacent les estimations cartographiques. */
export default function SoilAnalysisForm({ parcel }: { parcel: Parcel }) {
  const updateParcel = useStore((s) => s.updateParcel);
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<SoilAnalysis>(parcel.soilAnalysis ?? { date: new Date().toISOString().slice(0, 10) });
  const texOk = a.clayPct == null || a.siltPct == null || a.sandPct == null || Math.abs(a.clayPct + a.siltPct + a.sandPct - 100) <= 3;
  if (!open) {
    return (
      <button className="btn sm" onClick={() => setOpen(true)}>
        <FlaskConical size={14} /> {parcel.soilAnalysis ? `Analyse de sol du ${new Date(`${parcel.soilAnalysis.date}T12:00:00`).toLocaleDateString("fr-FR")}` : "Ajouter mon analyse de sol"}
      </button>
    );
  }
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}><FlaskConical size={16} /> Analyse de terre (laboratoire)</h3>
      <p className="small muted" style={{ margin: 0 }}>Vos mesures remplacent les estimations SoilGrids (250 m) dans tous les calculs de cette parcelle.</p>
      <div className="grid c3">
        <div className="field"><label>Date</label><input type="date" value={a.date} onChange={(e) => setA({ ...a, date: e.target.value })} /></div>
        <div className="field"><label>Laboratoire</label><input value={a.lab ?? ""} onChange={(e) => setA({ ...a, lab: e.target.value })} /></div>
        {FIELDS.map((f) => (
          <div className="field" key={f.k}>
            <label>{f.label}</label>
            <input type="number" step={f.step} min={0} value={(a[f.k] as number | undefined) ?? ""} onChange={(e) => { if (e.target.value === "") return setA({ ...a, [f.k]: undefined }); const v = +e.target.value; const max = f.k === "ph" ? 14 : f.k.endsWith("Pct") ? 100 : Infinity; if (Number.isFinite(v) && v >= 0 && v <= max) setA({ ...a, [f.k]: v }); }} />
          </div>
        ))}
      </div>
      {!texOk && <div className="alert err">Argile + limon + sable doivent faire environ 100 %.</div>}
      <div className="row">
        <button className="btn primary sm" disabled={!texOk || !a.date} onClick={() => { updateParcel(parcel.id, { soilAnalysis: a }); setOpen(false); }}>Enregistrer</button>
        {parcel.soilAnalysis && <button className="btn sm danger ghost" onClick={() => { updateParcel(parcel.id, { soilAnalysis: undefined }); setA({ date: new Date().toISOString().slice(0, 10) }); setOpen(false); }}>Supprimer l'analyse</button>}
        <button className="btn sm ghost" onClick={() => setOpen(false)}>Fermer</button>
      </div>
    </div>
  );
}
