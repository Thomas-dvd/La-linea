import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, FileUp, Map as MapIcon, Trash2 } from "lucide-react";
import type { FeatureCollection } from "geojson";
import { CROPS, CROP_BY_ID, FAMILY_LABELS } from "../lib/engine/crops";
import { concentrationRisk } from "../lib/engine/risks";
import { cropLabel } from "../lib/data/rpg";
import { runDiagnostic } from "../../Soildata/diagnostic";
import { areaHa, centroidOf, fmt } from "../lib/geo";
import { newId, useStore } from "../lib/store";
import { isCompleteDiagnostic, type ParcelGeometry } from "../lib/types";
import { RiskList } from "../components/Diagnostic";

export function CropSelect({ value, onChange, allowEmpty = "—" }: { value?: string; onChange: (v: string | undefined) => void; allowEmpty?: string }) {
  const groups = useMemo(() => {
    const g = new Map<string, typeof CROPS>();
    CROPS.forEach((c) => g.set(c.family, [...(g.get(c.family) ?? []), c]));
    return [...g.entries()];
  }, []);
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{allowEmpty}</option>
      {groups.map(([fam, cs]) => (
        <optgroup key={fam} label={FAMILY_LABELS[fam as keyof typeof FAMILY_LABELS]}>
          {cs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

export default function FarmPage() {
  const { farm, parcels, diagnostics, updateParcel, removeParcel, addParcel, setDiagnostic, renameFarm, select } = useStore();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const total = parcels.reduce((s, p) => s + p.areaHa, 0);
  const shares = useMemo(() => {
    const m: Record<string, number> = {};
    parcels.forEach((p) => {
      const k = p.currentCropId ?? "inconnue";
      m[k] = (m[k] ?? 0) + p.areaHa / (total || 1);
    });
    return m;
  }, [parcels, total]);
  const missingDiag = parcels.filter((p) => !isCompleteDiagnostic(diagnostics[p.id]));

  const diagnoseAll = async () => {
    setProgress({ done: 0, total: missingDiag.length });
    for (const [i, p] of missingDiag.entries()) {
      const d = await runDiagnostic(p.geometry);
      await setDiagnostic(p.id, d);
      setProgress({ done: i + 1, total: missingDiag.length });
    }
    setProgress(null);
  };

  const importFile = async (file: File) => {
    try {
      const fc = JSON.parse(await file.text()) as FeatureCollection;
      const feats = (fc.type === "FeatureCollection" ? fc.features : [fc as unknown as FeatureCollection["features"][number]]).filter(
        (f) => f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"),
      );
      if (!feats.length) throw new Error("Aucun polygone trouvé dans le fichier.");
      const sample = feats[0].geometry as ParcelGeometry;
      const [x, y] = centroidOf(sample);
      if (Math.abs(x) > 180 || Math.abs(y) > 90) throw new Error("Coordonnées non géographiques : exportez votre fichier en WGS84 (EPSG:4326).");
      for (const [i, f] of feats.entries()) {
        const g = f.geometry as ParcelGeometry;
        const props = (f.properties ?? {}) as Record<string, unknown>;
        const name = String(props.name ?? props.nom ?? props.NOM ?? props.id ?? `Parcelle importée ${i + 1}`);
        await addParcel({ id: newId(), name, geometry: g, areaHa: areaHa(g), centroid: centroidOf(g), irrigable: false });
      }
      setMsg({ kind: "ok", text: `${feats.length} parcelle(s) importée(s).` });
    } catch (e) {
      setMsg({ kind: "err", text: `Import impossible : ${(e as Error).message}` });
    }
  };

  return (
    <div className="page">
      <div className="page-narrow stack">
        <div className="page-head">
          <div>
            <input
              value={farm?.name ?? ""}
              onChange={(e) => renameFarm(e.target.value)}
              style={{ fontFamily: "inherit", fontSize: 26, fontWeight: 650, letterSpacing: "-0.02em", color: "var(--ink)", border: 0, background: "transparent", padding: 0 }}
              aria-label="Nom de l'exploitation"
            />
            <div className="muted">{parcels.length} parcelle(s) · {fmt(total, 1)} ha</div>
          </div>
          <div className="row wrap">
            <input ref={fileRef} type="file" accept=".geojson,.json,application/geo+json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }} />
            <button className="btn" onClick={() => fileRef.current?.click()}><FileUp size={15} /> Importer un GeoJSON</button>
            <Link className="btn" to="/carte"><MapIcon size={15} /> Ajouter depuis la carte</Link>
            {missingDiag.length > 0 && (
              <button className="btn dark" onClick={diagnoseAll} disabled={!!progress}>
                <Activity size={15} /> {progress ? `Diagnostic ${progress.done}/${progress.total}…` : `Diagnostiquer ${missingDiag.length} parcelle(s)`}
              </button>
            )}
            <Link className="btn primary" to="/simulation">Optimiser l'assolement →</Link>
          </div>
        </div>
        {msg && <div className={`alert ${msg.kind}`}>{msg.text}</div>}

        {parcels.length === 0 ? (
          <div className="empty">
            Votre exploitation est vide. <Link to="/carte">Ouvrez la carte</Link>, recherchez votre commune et cliquez sur vos parcelles, ou importez un fichier GeoJSON (export Telepac, Mes Parcelles, QGIS…).
          </div>
        ) : (
          <>
            <div className="card" style={{ padding: 0, overflow: "auto" }}>
              <table className="t">
                <thead>
                  <tr>
                    <th>Parcelle</th><th className="num">Surface</th><th>Déclaré RPG</th><th>Culture actuelle</th><th>Précédent</th><th>Imposer en simulation</th><th>Irrigable</th><th>Diagnostic</th><th />
                  </tr>
                </thead>
                <tbody>
                  {parcels.map((p) => (
                    <tr key={p.id}>
                      <td><input value={p.name} onChange={(e) => updateParcel(p.id, { name: e.target.value })} /></td>
                      <td className="num">{fmt(p.areaHa, 2)} ha</td>
                      <td className="small">{p.rpgCropCode ? cropLabel(p.rpgCropCode) : <span className="muted">—</span>}</td>
                      <td><CropSelect value={p.currentCropId} onChange={(v) => updateParcel(p.id, { currentCropId: v })} allowEmpty="Non renseignée" /></td>
                      <td><CropSelect value={p.previousCropId} onChange={(v) => updateParcel(p.id, { previousCropId: v })} allowEmpty="Non renseigné" /></td>
                      <td><CropSelect value={p.lockedCropId} onChange={(v) => updateParcel(p.id, { lockedCropId: v })} allowEmpty="Libre" /></td>
                      <td style={{ textAlign: "center" }}><input type="checkbox" checked={p.irrigable} onChange={(e) => updateParcel(p.id, { irrigable: e.target.checked })} /></td>
                      <td className="small">{diagnostics[p.id] ? <span className="up">✓ {new Date(diagnostics[p.id].fetchedAt).toLocaleDateString("fr-FR")}</span> : <span className="muted">à faire</span>}</td>
                      <td>
                        <div className="row">
                          <button className="btn sm" onClick={() => { select(p.id); nav("/carte"); }} title="Voir sur la carte"><MapIcon size={14} /></button>
                          <button className="btn sm danger" onClick={() => confirm(`Retirer « ${p.name} » ?`) && removeParcel(p.id)} title="Retirer"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid c2">
              <div className="card">
                <h3>Assolement actuel</h3>
                <div className="stack">
                  {Object.entries(shares).sort((a, b) => b[1] - a[1]).map(([id, s]) => (
                    <div key={id}>
                      <div className="row between small"><span className="row"><span className="swatch" style={{ background: CROP_BY_ID[id]?.color ?? "#adb5bd" }} />{CROP_BY_ID[id]?.label ?? "Culture non renseignée"}</span><span>{fmt(s * 100)} % · {fmt(s * total, 1)} ha</span></div>
                      <div className="risk-bar"><span style={{ width: `${s * 100}%`, background: CROP_BY_ID[id]?.color ?? "#adb5bd" }} /></div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card">
                <h3>Risque de concentration</h3>
                <RiskList risks={[concentrationRisk(shares)]} />
                <p className="small muted">Une exploitation dont une culture dépasse 40–50 % de la surface est plus exposée aux chocs de prix et aux bio-agresseurs spécialisés.</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
