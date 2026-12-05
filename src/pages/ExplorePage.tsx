import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Check, ChevronRight, Layers, MapPin, PanelRightClose, PanelRightOpen, Pencil, Plus, Search, Sprout, Trash2, Undo2, X } from "lucide-react";
import MapView from "../components/MapView";
import { useMapParcelForCopilot } from "../lib/copilotMapParcel";
import Diagnostic, { PARCEL_TABS, useDiagnostic, type ParcelTab } from "../components/Diagnostic";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, fetchRpgHistory, RPG_GROUP_COLORS, RPG_GROUP_LABELS, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";
import { areaHa, centroidOf, fmt } from "../lib/geo";
import { CROP_BY_ID, cropFromRpgCode } from "../lib/engine/crops";
import { newId, useStore } from "../lib/store";
import type { Parcel, ParcelGeometry, SiteDiagnostic } from "../lib/types";
import SoilAnalysisForm from "../components/SoilAnalysisForm";
import { effectiveDiagnostic } from "../lib/soilAnalysis";

type Selection =
  | { kind: "rpg"; feature: RpgFeature }
  | { kind: "mine"; id: string }
  | { kind: "drawn"; geometry: ParcelGeometry }
  | null;

const LEGEND_GROUPS = ["1", "2", "3", "5", "6", "8", "15", "16", "18", "19", "21", "25", "28"];
const PANEL_KEY = "terra.panel";

function useWide() {
  const q = "(min-width: 761px)";
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export default function ExplorePage() {
  const { parcels, diagnostics, addParcel, setDiagnostic, selectedParcelId, select } = useStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom?: number; key: number } | null>(null);
  const [sel, setSel] = useState<Selection>(selectedParcelId ? { kind: "mine", id: selectedParcelId } : null);
  const [draft, setDraft] = useState<[number, number][] | undefined>(undefined);
  const [fit] = useState(() => (parcels.length && !selectedParcelId ? Date.now() : 0));
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) !== "0");
  const [legend, setLegend] = useState(false);
  const [tab, setTab] = useState<ParcelTab>("apercu");
  const wide = useWide();

  useEffect(() => {
    localStorage.setItem(PANEL_KEY, panel ? "1" : "0");
  }, [panel]);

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
    () => Object.fromEntries(parcels.map((p) => [p.id, CROP_BY_ID[p.currentCropId ?? ""]?.color ?? "#3fb37f"])),
    [parcels],
  );

  const goTo = (r: GeocodeResult) => {
    setFocus({ lon: r.lon, lat: r.lat, zoom: r.type === "municipality" ? 14 : 16, key: Date.now() });
    setResults([]);
    skipSearch.current = true;
    setQuery(r.label);
  };

  const choose = (s: Selection) => {
    setSel(s);
    setTab("apercu");
    if (s) setPanel(true);
  };
  const clear = () => {
    setSel(null);
    select(null);
  };
  const added = async (p: Parcel, d: SiteDiagnostic | null) => {
    await addParcel(p);
    if (d) await setDiagnostic(p.id, d);
    setSel({ kind: "mine", id: p.id });
    select(p.id);
  };
  const openParcel = (p: Parcel) => {
    choose({ kind: "mine", id: p.id });
    select(p.id);
    setFocus({ lon: p.centroid[0], lat: p.centroid[1], zoom: 16, key: Date.now() });
  };
  const startDraw = () => {
    setDraft([]);
    clear();
  };

  const selectedMine = sel?.kind === "mine" ? parcels.find((p) => p.id === sel.id) : undefined;
  const totalHa = parcels.reduce((s, p) => s + p.areaHa, 0);
  const panelOpen = panel && !draft;
  const hide = () => setPanel(false);

  return (
    <div className={`map-layout${panelOpen ? " inspector-open" : ""}`}>
      <MapView
        parcels={parcels}
        colors={colors}
        selectedId={selectedMine?.id}
        focus={focus}
        fitToParcels={fit}
        draft={draft}
        insetRight={panelOpen && wide ? 424 : 0}
        onSelectRpg={(f) => {
          choose({ kind: "rpg", feature: f });
          select(null);
        }}
        onSelectMine={(id) => {
          choose({ kind: "mine", id });
          select(id);
        }}
        onPick={(lon, lat) => {
          if (draft) setDraft([...draft, [lon, lat]]);
        }}
        tools={!panelOpen && !draft && (
          <button className="float tool-btn" onClick={() => setPanel(true)} title="Afficher le panneau" aria-label="Afficher le panneau">
            <PanelRightOpen size={16} />
          </button>
        )}
      >
        <div className="map-overlay searchbox no-print">
          <div className="field-wrap">
            <Search size={16} className="ico" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Commune, adresse ou coordonnées GPS"
              aria-label="Rechercher un lieu"
              onKeyDown={(e) => {
                if (e.key === "Escape") setResults([]);
                if (e.key !== "Enter" || query.trim().length < 3) return;
                if (results[0]) goTo(results[0]);
                else {
                  setSearching(true);
                  geocode(query).then((r) => r[0] && goTo(r[0])).catch(() => undefined).finally(() => setSearching(false));
                }
              }}
            />
            <span className="end">
              {searching ? <span className="loader" style={{ margin: 7 }} /> : query && (
                <button className="btn ghost icon sm" onClick={() => { setQuery(""); setResults([]); }} aria-label="Effacer la recherche"><X size={14} /></button>
              )}
            </span>
          </div>
          {results.length > 0 && (
            <div className="float search-results">
              {results.map((r, i) => (
                <button key={i} onClick={() => goTo(r)}>
                  <MapPin size={14} />
                  <span><span style={{ fontWeight: 500, display: "block" }}>{r.label}</span><span className="small muted">{r.context}</span></span>
                </button>
              ))}
            </div>
          )}
        </div>

        {draft && (
          <div className="map-overlay float draw-bar">
            <Pencil size={15} />
            <span><b>Dessin du champ</b> <span className="muted">· cliquez chaque angle sur la carte ({draft.length} point{draft.length > 1 ? "s" : ""})</span></span>
            <button className="btn sm" disabled={!draft.length} onClick={() => setDraft(draft.slice(0, -1))}><Undo2 size={13} /> Annuler le point</button>
            <button className="btn primary sm" disabled={draft.length < 3} onClick={() => {
              choose({ kind: "drawn", geometry: { type: "Polygon", coordinates: [[...draft, draft[0]]] } });
              setDraft(undefined);
            }}><Check size={14} /> Terminer</button>
            <button className="btn ghost icon sm" onClick={() => setDraft(undefined)} aria-label="Abandonner le dessin"><X size={15} /></button>
          </div>
        )}

        <div className="map-overlay legend-wrap no-print">
          {legend ? (
            <div className="float legend">
              <div className="head">Cultures déclarées en {RPG_LATEST}<button className="btn ghost icon sm" onClick={() => setLegend(false)} aria-label="Fermer la légende"><X size={14} /></button></div>
              {LEGEND_GROUPS.map((g) => (
                <div key={g} className="item"><span className="swatch" style={{ background: RPG_GROUP_COLORS[g] }} />{RPG_GROUP_LABELS[g]}</div>
              ))}
              <div className="item" style={{ marginTop: 8 }}><span className="swatch" style={{ background: "#3fb37f", outline: "2px solid #fff" }} />Mes parcelles</div>
            </div>
          ) : (
            <button className="float tool-btn" onClick={() => setLegend(true)}><Layers size={15} /> <span className="label">Légende</span></button>
          )}
        </div>
      </MapView>

      <aside className={`inspector${panelOpen ? "" : " closed"}`} aria-label="Panneau de la parcelle" aria-hidden={!panelOpen}>
        {sel?.kind === "rpg" ? (
          <RpgPanel key={sel.feature.properties.id_parcel} feature={sel.feature} tab={tab} onTab={setTab}
            owned={parcels.some((p) => p.rpgId === sel.feature.properties.id_parcel)}
            onHide={hide} onClose={clear} onAdd={added} />
        ) : sel?.kind === "drawn" ? (
          <DrawnPanel geometry={sel.geometry} tab={tab} onTab={setTab} onHide={hide} onClose={clear} onAdd={added} />
        ) : selectedMine ? (
          <MinePanel key={selectedMine.id} parcel={selectedMine} tab={tab} onTab={setTab} cached={diagnostics[selectedMine.id]} onHide={hide} onClose={clear} />
        ) : (
          <HomePanel parcels={parcels} colors={colors} totalHa={totalHa} onHide={hide} onDraw={startDraw} onOpen={openParcel} />
        )}
      </aside>
    </div>
  );
}

/* --- En-tête commun des panneaux ------------------------------------------ */

function PanelHead({ title, meta, actions, tab, onTab, onHide, onClose }: {
  title: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode;
  tab?: ParcelTab; onTab?: (t: ParcelTab) => void; onHide: () => void; onClose?: () => void;
}) {
  return (
    <div className={`inspector-head${tab ? "" : " flat"}`}>
      <div className="top">
        <div className="title">
          <h2>{title}</h2>
          {meta && <div className="meta">{meta}</div>}
        </div>
        <button className="btn ghost icon sm" onClick={onHide} title="Masquer le panneau" aria-label="Masquer le panneau"><PanelRightClose size={16} /></button>
        {onClose && <button className="btn ghost icon sm" onClick={onClose} title="Fermer" aria-label="Fermer la parcelle"><X size={16} /></button>}
      </div>
      {actions && <div className="actions">{actions}</div>}
      {tab && onTab && (
        <div className="tabs" role="tablist">
          {PARCEL_TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => onTab(t.id)}>{t.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/* --- Accueil : exploitation et prise en main ------------------------------ */

function HomePanel({ parcels, colors, totalHa, onHide, onDraw, onOpen }: {
  parcels: Parcel[]; colors: Record<string, string>; totalHa: number; onHide: () => void; onDraw: () => void; onOpen: (p: Parcel) => void;
}) {
  return (
    <>
      <PanelHead
        title="Mon exploitation"
        meta={parcels.length ? `${parcels.length} parcelle${parcels.length > 1 ? "s" : ""} · ${fmt(totalHa, 1)} ha` : "Aucune parcelle pour l'instant"}
        onHide={onHide}
      />
      <div className="inspector-body">
        {parcels.length === 0 ? (
          <div className="section">
            <h3>Pour commencer</h3>
            <ol className="onboard">
              <li><div><b>Cherchez votre commune</b><span>Dans la barre de recherche, ou avec des coordonnées GPS.</span></div></li>
              <li><div><b>Cliquez sur votre champ</b><span>Les parcelles déclarées à la PAC apparaissent en couleur quand on zoome.</span></div></li>
              <li><div><b>Ajoutez-le à votre exploitation</b><span>Le diagnostic sol, climat et relief est calculé aussitôt.</span></div></li>
            </ol>
          </div>
        ) : (
          <div className="section">
            <h3>Parcelles</h3>
            <div className="list">
              {parcels.map((p) => (
                <button key={p.id} className="list-item" onClick={() => onOpen(p)}>
                  <span className="swatch" style={{ background: colors[p.id] }} />
                  <span className="grow">
                    <div className="name">{p.name}</div>
                    <div className="sub">{CROP_BY_ID[p.currentCropId ?? ""]?.label ?? "Culture non renseignée"} · {fmt(p.areaHa, 2)} ha</div>
                  </span>
                  <ChevronRight size={15} className="muted" />
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="section">
          <h3>Votre champ n'apparaît pas ?</h3>
          <p className="hint" style={{ margin: "0 0 10px" }}>Tracez son contour directement sur la photo aérienne.</p>
          <button className="btn sm" onClick={onDraw}><Pencil size={13} /> Dessiner un champ</button>
        </div>
        {parcels.length > 0 && (
          <div className="section">
            <h3>Étapes suivantes</h3>
            <div className="list">
              <Link to="/simulation" className="list-item" style={{ textDecoration: "none" }}>
                <Sprout size={16} className="muted" />
                <span className="grow"><div className="name">Optimiser l'assolement</div><div className="sub">Comparer des plans de culture chiffrés</div></span>
                <ChevronRight size={15} className="muted" />
              </Link>
              <Link to="/suivi" className="list-item" style={{ textDecoration: "none" }}>
                <BarChart3 size={16} className="muted" />
                <span className="grow"><div className="name">Saisir une récolte</div><div className="sub">Rendements, coûts, eau et énergie réels</div></span>
                <ChevronRight size={15} className="muted" />
              </Link>
            </div>
          </div>
        )}
      </div>
      <div className="inspector-foot">Données ouvertes : IGN, ASP, ISRIC, Copernicus, NASA.</div>
    </>
  );
}

/* --- Parcelle déclarée (RPG) ---------------------------------------------- */

function RpgPanel({ feature, owned, tab, onTab, onAdd, onClose, onHide }: {
  feature: RpgFeature; owned: boolean; tab: ParcelTab; onTab: (t: ParcelTab) => void;
  onAdd: (p: Parcel, d: SiteDiagnostic | null) => void; onClose: () => void; onHide: () => void;
}) {
  const pr = feature.properties;
  const area = areaHa(feature.geometry);
  const [lon, lat] = centroidOf(feature.geometry);
  const { diag, loading, refresh } = useDiagnostic(pr.id_parcel, feature.geometry);
  const complement = !!pr.source;
  const [history, setHistory] = useState<{ year: number; code: string }[] | null>(null);
  useEffect(() => {
    // Parcelle hors PAC : culture 2023 estimée + déclarations antérieures fournies avec la tuile
    if (pr.history) return setHistory([{ year: 2023, code: pr.code_cultu }, ...pr.history]);
    fetchRpgHistory(lon, lat).then(setHistory).catch(() => setHistory([]));
  }, [lon, lat, pr.history, pr.code_cultu]);
  const current = cropFromRpgCode(pr.code_cultu);
  const previous = history && history.length > 1 ? cropFromRpgCode(history[1].code) : undefined;
  useMapParcelForCopilot(
    { id: pr.id_parcel, rpgId: pr.id_parcel, name: complement ? `${cropLabel(pr.code_cultu)} (hors PAC)` : `Parcelle ${pr.id_parcel}`, areaHa: area, centroid: [lon, lat], rpgCropCode: pr.code_cultu },
    diag, history ?? [],
  );

  const add = () =>
    onAdd(
      {
        id: newId(),
        rpgId: pr.id_parcel,
        rpgYear: history?.[0]?.year,
        name: complement ? `${cropLabel(pr.code_cultu)} (hors PAC)` : `Parcelle ${pr.id_parcel}`,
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

  return (
    <>
      <PanelHead
        title={cropLabel(pr.code_cultu)}
        meta={<><span className="swatch" style={{ background: RPG_GROUP_COLORS[pr.code_group] ?? "#adb5bd" }} />{fmt(area, 2)} ha · {complement ? <>hors PAC{pr.proba != null ? `, culture estimée (fiabilité ${Math.round(pr.proba * 100)} %)` : ""}</> : <>parcelle déclarée n° {pr.id_parcel}</>}</>}
        actions={owned
          ? <span className="tag"><Check size={12} /> Dans votre exploitation</span>
          : <button className="btn primary sm" onClick={add}><Plus size={14} /> Ajouter à mon exploitation</button>}
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body">
        <Diagnostic
          diag={diag} loading={loading} geometry={feature.geometry} irrigable={false} previousCropId={current?.id} onRefresh={refresh} tab={tab} onTab={onTab}
          overviewExtra={
            <div className="section">
              <h3>Rotation déclarée</h3>
              {history == null ? <div className="row muted small"><span className="loader" /> Chargement…</div> : history.length ? (
                <dl className="dl">{history.map((h) => <Pair key={h.year} k={String(h.year)} v={cropLabel(h.code)} />)}</dl>
              ) : <span className="muted small">Historique indisponible.</span>}
            </div>
          }
        />
      </div>
      <div className="inspector-foot">{complement ? "RPG complété 2023 (INRAE), parcelles hors déclarations PAC, culture estimée." : "Registre parcellaire graphique (ASP / IGN), données anonymes."} N'ajoutez que les parcelles que vous exploitez ou conseillez.</div>
    </>
  );
}

function Pair({ k, v }: { k: string; v: string }) {
  return <><dt>{k}</dt><dd>{v}</dd></>;
}

/* --- Parcelle dessinée ---------------------------------------------------- */

function DrawnPanel({ geometry, tab, onTab, onAdd, onClose, onHide }: {
  geometry: ParcelGeometry; tab: ParcelTab; onTab: (t: ParcelTab) => void;
  onAdd: (p: Parcel, d: SiteDiagnostic | null) => void; onClose: () => void; onHide: () => void;
}) {
  const area = areaHa(geometry);
  const [lon, lat] = centroidOf(geometry);
  const key = useMemo(() => `drawn-${lon.toFixed(6)}-${lat.toFixed(6)}`, [lon, lat]);
  const { diag, loading, refresh } = useDiagnostic(key, geometry);
  const [name, setName] = useState("Nouvelle parcelle");
  useMapParcelForCopilot({ id: key, name: "Champ dessiné", areaHa: area, centroid: [lon, lat] }, diag);
  return (
    <>
      <PanelHead
        title="Champ dessiné"
        meta={`${fmt(area, 2)} ha · ${lat.toFixed(5)}, ${lon.toFixed(5)}`}
        actions={
          <>
            <input className="inline-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de la parcelle" />
            <button className="btn primary sm" disabled={!name.trim()} onClick={() => onAdd({ id: newId(), name: name.trim(), geometry, areaHa: area, centroid: [lon, lat], irrigable: false }, diag)}><Plus size={14} /> Ajouter</button>
          </>
        }
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body">
        <Diagnostic
          diag={diag} loading={loading} geometry={geometry} irrigable={false} onRefresh={refresh} tab={tab} onTab={onTab}
        />
      </div>
    </>
  );
}

/* --- Parcelle de l'exploitation ------------------------------------------- */

function MinePanel({ parcel, cached, tab, onTab, onClose, onHide }: {
  parcel: Parcel; cached?: SiteDiagnostic; tab: ParcelTab; onTab: (t: ParcelTab) => void; onClose: () => void; onHide: () => void;
}) {
  const { setDiagnostic, updateParcel, removeParcel } = useStore();
  const { diag, loading, refresh } = useDiagnostic(parcel.id, parcel.geometry, cached, (d) => setDiagnostic(parcel.id, d));
  const crop = CROP_BY_ID[parcel.currentCropId ?? ""]?.label ?? (parcel.rpgCropCode ? cropLabel(parcel.rpgCropCode) : "Culture non renseignée");
  return (
    <>
      <PanelHead
        title={parcel.name}
        meta={`${crop} · ${fmt(parcel.areaHa, 2)} ha${parcel.irrigable ? " · irrigable" : ""}`}
        actions={
          <>
            <Link className="btn primary sm" to={`/suivi?parcelle=${parcel.id}`}>Saisir une récolte</Link>
            <Link className="btn sm" to="/exploitation">Modifier les cultures</Link>
            <span className="spacer" />
            <button className="btn ghost icon sm danger" title="Retirer de l'exploitation" aria-label="Retirer de l'exploitation"
              onClick={() => confirm(`Retirer « ${parcel.name} » et son suivi de votre exploitation ?`) && removeParcel(parcel.id).then(onClose)}><Trash2 size={15} /></button>
          </>
        }
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body">
        <Diagnostic
          diag={diag ? effectiveDiagnostic(parcel, diag) : null} loading={loading} geometry={parcel.geometry} irrigable={parcel.irrigable}
          previousCropId={parcel.previousCropId} onRefresh={refresh} tab={tab} onTab={onTab}
          soilExtra={<div className="section"><SoilAnalysisForm parcel={parcel} /></div>}
          overviewExtra={
            <div className="section">
              <h3>Réglages</h3>
              <div className="grid c2">
              <div className="field"><label htmlFor="p-name">Nom</label><input id="p-name" value={parcel.name} onChange={(e) => updateParcel(parcel.id, { name: e.target.value })} /></div>
              <div className="field">
                <label htmlFor="p-irr">Irrigation</label>
                <select id="p-irr" value={parcel.irrigable ? "1" : "0"} onChange={(e) => updateParcel(parcel.id, { irrigable: e.target.value === "1" })}>
                  <option value="0">Non irrigable</option><option value="1">Irrigable</option>
                </select>
              </div>
              </div>
            </div>
          }
        />
      </div>
      <div className="inspector-foot">
        Précédent : {CROP_BY_ID[parcel.previousCropId ?? ""]?.label ?? "non renseigné"}
        {parcel.rpgId ? ` · RPG n° ${parcel.rpgId}${parcel.rpgYear ? ` (${parcel.rpgYear})` : ""}` : ""} · {parcel.centroid[1].toFixed(5)}, {parcel.centroid[0].toFixed(5)}
      </div>
    </>
  );
}
