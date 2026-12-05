import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, MapPin, MousePointer2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import MapView from "../components/MapView";
import Diagnostic, { useDiagnostic } from "../components/Diagnostic";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, fetchRpgHistory, groupLabel, RPG_GROUP_COLORS, RPG_GROUP_LABELS, type RpgFeature } from "../lib/data/rpg";
import { areaHa, centroidOf, fmt } from "../lib/geo";
import { CROP_BY_ID, cropFromRpgCode } from "../lib/engine/crops";
import { newId, useStore } from "../lib/store";
import type { Parcel, ParcelGeometry } from "../lib/types";
import SoilAnalysisForm from "../components/SoilAnalysisForm";
import { effectiveDiagnostic } from "../lib/soilAnalysis";

type Selection =
  | { kind: "rpg"; feature: RpgFeature }
  | { kind: "mine"; id: string }
  | { kind: "drawn"; geometry: ParcelGeometry }
  | null;

export default function ExplorePage() {
  const { parcels, diagnostics, addParcel, setDiagnostic, selectedParcelId, select } = useStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom?: number; key: number } | null>(null);
  const [sel, setSel] = useState<Selection>(selectedParcelId ? { kind: "mine", id: selectedParcelId } : null);
  const [draft, setDraft] = useState<[number, number][] | undefined>(undefined);
  const [fit] = useState(() => (parcels.length && !selectedParcelId ? Date.now() : 0));

  useEffect(() => {
    if (selectedParcelId) {
      const p = parcels.find((x) => x.id === selectedParcelId);
      if (p) setFocus({ lon: p.centroid[0], lat: p.centroid[1], zoom: 16, key: Date.now() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skipSearch = useRef(false);
  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }
    if (query.trim().length < 3) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      setSearching(true);
      geocode(query).then(setResults).catch(() => setResults([])).finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const colors = useMemo(
    () => Object.fromEntries(parcels.map((p) => [p.id, CROP_BY_ID[p.currentCropId ?? ""]?.color ?? "#1DA57C"])),
    [parcels],
  );

  const goTo = (r: GeocodeResult) => {
    setFocus({ lon: r.lon, lat: r.lat, zoom: r.type === "municipality" ? 14 : 16, key: Date.now() });
    setResults([]);
    skipSearch.current = true;
    setQuery(r.label);
  };

  const selectedMine = sel?.kind === "mine" ? parcels.find((p) => p.id === sel.id) : undefined;

  return (
    <div className="map-layout">
      <MapView
        parcels={parcels}
        colors={colors}
        selectedId={selectedMine?.id}
        focus={focus}
        fitToParcels={fit}
        draft={draft}
        onSelectRpg={(f) => {
          setSel({ kind: "rpg", feature: f });
          select(null);
        }}
        onSelectMine={(id) => {
          setSel({ kind: "mine", id });
          select(id);
        }}
        onPick={(lon, lat) => {
          if (draft) setDraft([...draft, [lon, lat]]);
        }}
      >
        <div className="map-overlay searchbox">
          <div style={{ position: "relative" }}>
            <Search size={18} className="ico" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une commune, une adresse ou des coordonnées GPS"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || query.trim().length < 3) return;
                if (results[0]) goTo(results[0]);
                else {
                  setSearching(true);
                  geocode(query).then((r) => r[0] && goTo(r[0])).catch(() => undefined).finally(() => setSearching(false));
                }
              }}
            />
            {searching && <span className="loader" style={{ position: "absolute", right: 14, top: 15 }} />}
          </div>
          {results.length > 0 && (
            <div className="search-results">
              {results.map((r, i) => (
                <button key={i} onClick={() => goTo(r)}>
                  <div style={{ fontWeight: 500 }}><MapPin size={13} style={{ verticalAlign: -2 }} /> {r.label}</div>
                  <div className="small muted">{r.context}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        {draft && (
          <div className="map-overlay" style={{ top: 80, left: 14 }}>
            <div className="card" style={{ boxShadow: "var(--shadow)", width: 300 }}>
              <h3><Pencil size={15} /> Dessiner une parcelle</h3>
              <p className="small muted" style={{ marginTop: 0 }}>Cliquez les sommets sur la carte ({draft.length} point{draft.length > 1 ? "s" : ""}).</p>
              <div className="row">
                <button className="btn primary sm" disabled={draft.length < 3} onClick={() => {
                  setSel({ kind: "drawn", geometry: { type: "Polygon", coordinates: [[...draft, draft[0]]] } });
                  setDraft(undefined);
                }}><Check size={14} /> Terminer</button>
                <button className="btn sm" disabled={!draft.length} onClick={() => setDraft(draft.slice(0, -1))}>Annuler le point</button>
                <button className="btn ghost sm" onClick={() => setDraft(undefined)}><X size={14} /></button>
              </div>
            </div>
          </div>
        )}
        <div className="map-overlay legend no-print">
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Cultures déclarées en 2024</div>
          {["1", "2", "3", "5", "6", "8", "15", "16", "18", "19", "21", "25", "28"].map((g) => (
            <div key={g}><span className="swatch" style={{ background: RPG_GROUP_COLORS[g] }} />{RPG_GROUP_LABELS[g]}</div>
          ))}
          <div style={{ marginTop: 6 }}><span className="swatch" style={{ background: "#1DA57C", outline: "2px solid #FFFFFF" }} />Mes parcelles</div>
        </div>
      </MapView>

      <aside className="side">
        {!sel && (
          <div className="stack">
            <div className="intro">
              <h1>Trouvez votre parcelle</h1>
              <p>Obtenez en quelques secondes un diagnostic de votre champ et les cultures qui lui conviennent le mieux.</p>
              <ol className="steps">
                <li><span className="n">1</span><div><b>Cherchez votre commune</b><span>Ou une adresse, ou des coordonnées GPS, dans la barre en haut de la carte.</span></div></li>
                <li><span className="n">2</span><div><b>Cliquez sur votre champ</b><span>Les parcelles déclarées à la PAC apparaissent en couleur en zoomant.</span></div></li>
                <li><span className="n">3</span><div><b>Lisez le diagnostic</b><span>Sol, météo, relief, risques et cultures conseillées, puis ajoutez-la à vos parcelles.</span></div></li>
              </ol>
            </div>
            <div className="card">
              <h3><MousePointer2 size={16} /> Votre champ n'apparaît pas ?</h3>
              <p className="small muted" style={{ marginTop: 0 }}>Dessinez son contour directement sur la photo aérienne, point par point.</p>
              <button className="btn" onClick={() => { setDraft([]); setSel(null); }}><Pencil size={14} /> Dessiner mon champ</button>
            </div>
            <div className="card">
              <h3>Mes parcelles</h3>
              {parcels.length ? (
                <>
                  <p className="small muted" style={{ marginTop: 0 }}>{parcels.length} parcelle(s), {fmt(parcels.reduce((s, p) => s + p.areaHa, 0), 1)} ha.</p>
                  <div className="stack">
                    {parcels.map((p) => (
                      <button key={p.id} className="btn" style={{ width: "100%", justifyContent: "space-between" }} onClick={() => {
                        setSel({ kind: "mine", id: p.id });
                        select(p.id);
                        setFocus({ lon: p.centroid[0], lat: p.centroid[1], zoom: 16, key: Date.now() });
                      }}>
                        <span className="row"><span className="swatch" style={{ background: colors[p.id] }} />{p.name}</span>
                        <span className="muted small">{fmt(p.areaHa, 2)} ha</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>Aucune parcelle enregistrée pour l'instant. Cliquez sur un champ pour commencer.</p>
              )}
            </div>
          </div>
        )}
        {sel?.kind === "rpg" && (
          <RpgPanel key={sel.feature.properties.id_parcel} feature={sel.feature} owned={parcels.some((p) => p.rpgId === sel.feature.properties.id_parcel)}
            onClose={() => setSel(null)}
            onAdd={async (p, d) => {
              await addParcel(p);
              if (d) await setDiagnostic(p.id, d);
              setSel({ kind: "mine", id: p.id });
              select(p.id);
            }} />
        )}
        {sel?.kind === "drawn" && (
          <DrawnPanel geometry={sel.geometry} onClose={() => setSel(null)} onAdd={async (p, d) => {
            await addParcel(p);
            if (d) await setDiagnostic(p.id, d);
            setSel({ kind: "mine", id: p.id });
            select(p.id);
          }} />
        )}
        {selectedMine && (
          <MinePanel key={selectedMine.id} parcel={selectedMine} cached={diagnostics[selectedMine.id]} onClose={() => { setSel(null); select(null); }} />
        )}
      </aside>
    </div>
  );
}

function RpgPanel({ feature, owned, onAdd, onClose }: { feature: RpgFeature; owned: boolean; onAdd: (p: Parcel, d: import("../lib/types").SiteDiagnostic | null) => void; onClose: () => void }) {
  const pr = feature.properties;
  const area = areaHa(feature.geometry);
  const [lon, lat] = centroidOf(feature.geometry);
  const { diag, loading, refresh } = useDiagnostic(pr.id_parcel, feature.geometry);
  const [history, setHistory] = useState<{ year: number; code: string; group: string }[] | null>(null);
  useEffect(() => {
    fetchRpgHistory(lon, lat).then(setHistory).catch(() => setHistory([]));
  }, [lon, lat]);
  const current = cropFromRpgCode(pr.code_cultu);
  const previous = history && history.length > 1 ? cropFromRpgCode(history[1].code) : undefined;

  const add = () => {
    onAdd(
      {
        id: newId(),
        rpgId: pr.id_parcel,
        rpgYear: history?.[0]?.year,
        name: `Parcelle ${pr.id_parcel}`,
        geometry: feature.geometry,
        areaHa: area,
        centroid: [lon, lat],
        rpgCropCode: pr.code_cultu,
        currentCropId: current?.id,
        previousCropId: previous?.id,
        irrigable: false,
      },
      diag,
    );
  };

  return (
    <div className="stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Parcelle RPG n° {pr.id_parcel}</h2>
        <button className="btn ghost sm" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="card">
        <dl className="dl">
          <dt>Culture déclarée</dt><dd><span className="swatch" style={{ background: RPG_GROUP_COLORS[pr.code_group] ?? "#adb5bd", marginRight: 6 }} />{cropLabel(pr.code_cultu)} <span className="muted">({pr.code_cultu})</span></dd>
          <dt>Groupe</dt><dd>{groupLabel(pr.code_group)}</dd>
          <dt>Surface</dt><dd>{fmt(area, 2)} ha <span className="muted small">(déclarée : {fmt(pr.surf_parc, 2)} ha)</span></dd>
          <dt>Coordonnées GPS</dt><dd>{lat.toFixed(5)}, {lon.toFixed(5)}</dd>
          <dt>Historique</dt>
          <dd>
            {history == null ? <span className="loader" /> : history.length ? history.map((h) => (
              <div key={h.year}>{h.year} : {cropLabel(h.code)}</div>
            )) : "—"}
          </dd>
        </dl>
        <div style={{ marginTop: 12 }}>
          {owned ? (
            <span className="tag"><Check size={13} /> Déjà dans votre exploitation</span>
          ) : (
            <button className="btn primary" onClick={add}><Plus size={15} /> Ajouter à mon exploitation</button>
          )}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Source : Registre Parcellaire Graphique (ASP / IGN), API Carto. Les données RPG sont anonymes : ajoutez uniquement les parcelles que vous exploitez ou conseillez.</p>
      </div>
      <Diagnostic diag={diag} loading={loading} geometry={feature.geometry} irrigable={false} previousCropId={current?.id} onRefresh={refresh} />
    </div>
  );
}

function DrawnPanel({ geometry, onAdd, onClose }: { geometry: ParcelGeometry; onAdd: (p: Parcel, d: import("../lib/types").SiteDiagnostic | null) => void; onClose: () => void }) {
  const area = areaHa(geometry);
  const [lon, lat] = centroidOf(geometry);
  const key = useMemo(() => `drawn-${lon.toFixed(6)}-${lat.toFixed(6)}`, [lon, lat]);
  const { diag, loading, refresh } = useDiagnostic(key, geometry);
  const [name, setName] = useState("Nouvelle parcelle");
  return (
    <div className="stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>Parcelle dessinée</h2>
        <button className="btn ghost sm" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="card stack">
        <div className="field"><label>Nom</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <dl className="dl"><dt>Surface</dt><dd>{fmt(area, 2)} ha</dd><dt>Centre GPS</dt><dd>{lat.toFixed(5)}, {lon.toFixed(5)}</dd></dl>
        <button className="btn primary" onClick={() => onAdd({ id: newId(), name, geometry, areaHa: area, centroid: [lon, lat], irrigable: false }, diag)}><Plus size={15} /> Ajouter à mon exploitation</button>
      </div>
      <Diagnostic diag={diag} loading={loading} geometry={geometry} irrigable={false} onRefresh={refresh} />
    </div>
  );
}

function MinePanel({ parcel, cached, onClose }: { parcel: Parcel; cached?: import("../lib/types").SiteDiagnostic; onClose: () => void }) {
  const { setDiagnostic, updateParcel, removeParcel } = useStore();
  const { diag, loading, refresh } = useDiagnostic(parcel.id, parcel.geometry, cached, (d) => setDiagnostic(parcel.id, d));
  return (
    <div className="stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{parcel.name}</h2>
        <button className="btn ghost sm" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="card stack">
        <div className="grid c2">
          <div className="field"><label>Nom</label><input value={parcel.name} onChange={(e) => updateParcel(parcel.id, { name: e.target.value })} /></div>
          <div className="field">
            <label>Irrigable</label>
            <select value={parcel.irrigable ? "1" : "0"} onChange={(e) => updateParcel(parcel.id, { irrigable: e.target.value === "1" })}>
              <option value="0">Non</option><option value="1">Oui (accès à l'eau)</option>
            </select>
          </div>
        </div>
        <dl className="dl">
          <dt>Surface</dt><dd>{fmt(parcel.areaHa, 2)} ha</dd>
          <dt>Culture actuelle</dt><dd>{CROP_BY_ID[parcel.currentCropId ?? ""]?.label ?? (parcel.rpgCropCode ? cropLabel(parcel.rpgCropCode) : "Non renseignée")}</dd>
          <dt>Précédent</dt><dd>{CROP_BY_ID[parcel.previousCropId ?? ""]?.label ?? "Non renseigné"}</dd>
          <dt>GPS</dt><dd>{parcel.centroid[1].toFixed(5)}, {parcel.centroid[0].toFixed(5)}</dd>
          {parcel.rpgId && <><dt>RPG</dt><dd>n° {parcel.rpgId}{parcel.rpgYear ? ` (${parcel.rpgYear})` : ""}</dd></>}
        </dl>
        <div className="row wrap">
          <Link className="btn" to="/exploitation">Modifier les cultures</Link>
          <Link className="btn" to={`/suivi?parcelle=${parcel.id}`}>Saisir une récolte</Link>
          <button className="btn danger ghost" onClick={() => confirm(`Retirer « ${parcel.name} » et son suivi de votre exploitation ?`) && removeParcel(parcel.id).then(onClose)}><Trash2 size={14} /> Retirer</button>
        </div>
      </div>
      <SoilAnalysisForm parcel={parcel} />
      <Diagnostic diag={diag ? effectiveDiagnostic(parcel, diag) : null} loading={loading} geometry={parcel.geometry} irrigable={parcel.irrigable} previousCropId={parcel.previousCropId} onRefresh={refresh} />
    </div>
  );
}
