import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Logo } from "../App";
import { ArrowUpRight, BarChart3, Check, ChevronRight, CloudSun, Droplets, FileDown, Flower2, Layers3, MapPin, PanelRightClose, PanelRightOpen, Pencil, Plus, Search, Sprout, Trash2, Undo2, Wheat, X } from "lucide-react";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { useWide } from "../lib/useWide";
import MapView from "../components/MapView";
import { useMapParcelForCopilot } from "../lib/copilotMapParcel";
import Diagnostic, { useDiagnostic, type ParcelTab } from "../components/Diagnostic";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, fetchRpgHistory, fetchRpgInBbox, RPG_GROUP_COLORS, type RpgFeature } from "../lib/data/rpg";
import { computeRisks } from "../lib/engine/risks";
import { areaHa, bboxOf, centroidOf, eur, fmt } from "../lib/geo";
import { CROPS, CROP_BY_ID, cropFromRpgCode, landEquivalentRatio } from "../lib/engine/crops";
import { evaluateOption, type OptionEval, type ParcelContext } from "../lib/engine/economics";
import { assessCrop } from "../lib/engine/suitability";
import { DEFAULT_CONSTRAINTS, parcelOptions, standardStressScenarios } from "../lib/engine/optimizer";
import { ASSOCIATIONS, rankAssociations } from "../lib/engine/associations";
import { profileForParcel, profileFromDiagnostic, recommendCatchCrops, recommendCrops } from "../lib/engine/programme2";
import { buildContext } from "../lib/planning";
import { fetchForecast, type ForecastDay } from "../../Soildata/climate";
import { campaignMarginPerHa, newId, useStore } from "../lib/store";
import type { Parcel, ParcelGeometry, SiteDiagnostic } from "../lib/types";
import SoilAnalysisForm from "../components/SoilAnalysisForm";
import { effectiveDiagnostic } from "../lib/soilAnalysis";
import { useProjectModel } from "../lib/useProjectModel";
import { optimizePlan, simulatePlan } from "../lib/engine/projet";

type Selection =
  | { kind: "rpg"; feature: RpgFeature }
  | { kind: "mine"; id: string }
  | { kind: "drawn"; geometry: ParcelGeometry }
  | null;

const PANEL_KEY = "terra.panel";
const SEARCH_RADIUS_KM = 2;
const FIELD_TABS = [
  { id: "apercu", label: "À faire", Icon: Check },
  { id: "cultures", label: "Quoi semer", Icon: Wheat },
  { id: "sol", label: "Sol et climat", Icon: Layers3 },
  { id: "meteo", label: "Météo", Icon: CloudSun },
] as const;
const DRY_SCENARIO = standardStressScenarios().find((scenario) => scenario.id === "secheresse");

function ParcelOutline({ geometry }: { geometry: ParcelGeometry }) {
  const drawing = useMemo(() => {
    const [west, south, east, north] = bboxOf(geometry);
    const longitudeScale = Math.cos((south + north) * Math.PI / 360);
    const width = (east - west) * longitudeScale;
    const height = north - south;
    const span = Math.max(width, height);
    if (!Number.isFinite(span) || span <= 0) return "";
    const scale = 40 / span;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    return polygons.flatMap(polygon => polygon.map(ring => ring.map(([lon, lat], index) => {
      const x = 24 + ((lon - west) * longitudeScale - width / 2) * scale;
      const y = 24 + (north - lat - height / 2) * scale;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    }).join(" ") + "Z")).join(" ");
  }, [geometry]);
  return drawing ? <svg className="parcel-outline" viewBox="0 0 48 48" aria-hidden="true">
    <path d={drawing} fillRule="evenodd" />
  </svg> : null;
}

function ParcelAerial({ geometry }: { geometry: ParcelGeometry }) {
  const [failed, setFailed] = useState(false);
  const { url, outline } = useMemo(() => {
    const [west, south, east, north] = bboxOf(geometry);
    const lon = (west + east) / 2;
    const lat = (south + north) / 2;
    const ratio = 2 / Math.max(0.01, Math.cos(lat * Math.PI / 180));
    const height = 1.4 * Math.max(north - south, (east - west) / ratio, 0.0005);
    const width = height * ratio;
    const left = lon - width / 2;
    const top = lat + height / 2;
    const params = new URLSearchParams({
      SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", CRS: "CRS:84",
      LAYERS: "ORTHOIMAGERY.ORTHOPHOTOS", FORMAT: "image/jpeg", STYLES: "",
      WIDTH: "640", HEIGHT: "320", BBOX: [left, top - height, left + width, top].join(","),
    });
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const outline = polygons.flatMap(poly => poly.map(ring => ring.map(([x, y], i) =>
      `${i ? "L" : "M"}${((x - left) * 640 / width).toFixed(1)} ${((top - y) * 320 / height).toFixed(1)}`
    ).join(" ") + "Z")).join(" ");
    return { url: `https://data.geopf.fr/wms-r/wms?${params}`, outline };
  }, [geometry]);
  return <span className="parcel-aerial">
    {failed ? <span>Vue aérienne indisponible · Ouvrir la carte</span> : <>
      <img src={url} alt="" onError={() => setFailed(true)} />
      <svg viewBox="0 0 640 320" aria-hidden="true"><path d={outline} fill="none" stroke="#ffe296" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
      <small>© IGN · Géoplateforme</small>
    </>}
  </span>;
}

function distanceToParcelKm(place: GeocodeResult, geometry: ParcelGeometry) {
  if (booleanPointInPolygon([place.lon, place.lat], geometry)) return 0;
  const xScale = 111.32 * Math.cos(place.lat * Math.PI / 180);
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let nearest = Infinity;
  for (const polygon of polygons) for (const ring of polygon) {
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - place.lon) * xScale;
      const ay = (ring[i - 1][1] - place.lat) * 111.32;
      const dx = (ring[i][0] - ring[i - 1][0]) * xScale;
      const dy = (ring[i][1] - ring[i - 1][1]) * 111.32;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0;
      nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return nearest;
}

export default function ExplorePage() {
  const navigate = useNavigate();
  const { parcels, diagnostics, addParcel, setDiagnostic, selectedParcelId, select } = useStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom?: number; key: number } | null>(null);
  const [sel, setSel] = useState<Selection>(selectedParcelId ? { kind: "mine", id: selectedParcelId } : null);
  const [draft, setDraft] = useState<[number, number][] | undefined>(undefined);
  const [fit] = useState(() => (parcels.length && !selectedParcelId ? Date.now() : 0));
  const [panel, setPanel] = useState(() => new URLSearchParams(location.search).has("fiche") || localStorage.getItem(PANEL_KEY) !== "0");
  const [place, setPlace] = useState<GeocodeResult | null>(null);
  const [nearby, setNearby] = useState<{ place: GeocodeResult; matches: RpgFeature[]; failed?: boolean } | null>(null);
  const [searchStatus, setSearchStatus] = useState("");
  const [tab, setTab] = useState<ParcelTab>("apercu");
  const savingField = useRef(false);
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

  const searchRequest = useRef(0);
  useEffect(() => {
    if (place || query.trim().length < 3) return;
    const request = searchRequest.current;
    const t = setTimeout(() => { if (request === searchRequest.current) void searchAddress(query); }, 300);
    return () => clearTimeout(t);
  }, [query, place]);

  useEffect(() => {
    if (!place) return;
    const latDelta = SEARCH_RADIUS_KM / 111.32;
    const lonDelta = latDelta / Math.max(0.1, Math.cos(place.lat * Math.PI / 180));
    let active = true;
    fetchRpgInBbox([place.lon - lonDelta, place.lat - latDelta, place.lon + lonDelta, place.lat + latDelta])
      .then((features) => {
        const unique = [...new Map(features.map((f) => [f.properties.id_parcel, f])).values()];
        const matches = unique
          .map((feature) => ({ feature, distance: distanceToParcelKm(place, feature.geometry) }))
          .filter(({ distance }) => distance <= SEARCH_RADIUS_KM)
          .sort((a, b) => a.distance - b.distance)
          .slice(0, 3)
          .map(({ feature }) => feature);
        if (active) setNearby({ place, matches });
      })
      .catch(() => { if (active) setNearby({ place, matches: [], failed: true }); });
    return () => { active = false; };
  }, [place]);

  const colors = useMemo(
    () => Object.fromEntries(parcels.map((p) => [p.id, CROP_BY_ID[p.currentCropId ?? ""]?.color ?? "#3fb37f"])),
    [parcels],
  );

  /** Validation par Entrée : la commune dont le nom correspond exactement passe avant une rue homonyme. */
  const bestMatch = (value: string, list: GeocodeResult[]) => {
    const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    return list.find((r) => r.type === "municipality" && n(r.label) === n(value)) ?? list[0];
  };

  const goTo = (r: GeocodeResult) => {
    searchRequest.current++;
    setSearching(false);
    setSearchStatus("");
    clear();
    setPlace(r);
    setFocus({ lon: r.lon, lat: r.lat, zoom: r.type === "municipality" ? 14 : 16, key: Date.now() });
    setResults([]);
    setQuery(r.label);
  };

  async function searchAddress(value: string, confirm = false) {
    const request = ++searchRequest.current;
    setSearching(true);
    setSearchStatus("");
    try {
      const matches = await geocode(value);
      if (request !== searchRequest.current) return;
      if (confirm && matches[0]) goTo(bestMatch(value, matches));
      else setResults(matches);
      if (!matches.length) setSearchStatus("Adresse introuvable. Essayez avec le code postal ou le nom de la commune.");
    } catch {
      if (request === searchRequest.current) setSearchStatus("La recherche est momentanément indisponible. Vous pouvez choisir votre champ sur la carte.");
    } finally {
      if (request === searchRequest.current) setSearching(false);
    }
  }

  const changeQuery = (value: string) => {
    searchRequest.current++;
    setQuery(value);
    setPlace(null);
    setNearby(null);
    setResults([]);
    setSearchStatus("");
    setSearching(false);
  };

  const submitSearch = () => {
    if (query.trim().length < 3 || place) return;
    if (results[0]) goTo(bestMatch(query, results));
    else void searchAddress(query, true);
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
    if (savingField.current) return;
    savingField.current = true;
    try {
      await addParcel(p);
      if (d) await setDiagnostic(p.id, d);
      setSel({ kind: "mine", id: p.id });
      select(p.id);
      if (!parcels.length) navigate("/", { replace: true });
    } finally {
      savingField.current = false;
    }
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
  const firstUse = parcels.length === 0;
  const intro = firstUse && !place && !sel && !draft;
  const panelOpen = panel && !draft && (!firstUse || !!sel);
  const hide = () => setPanel(false);

  return (
    <div className={`map-layout explore-layout${panelOpen ? " inspector-open" : ""}${firstUse ? " first-use" : ""}${intro ? " map-intro" : ""}${place && !sel && !draft ? " map-picking" : ""}`}>
      <MapView
        parcels={parcels}
        colors={colors}
        selectedId={selectedMine?.id}
        highlight={sel?.kind === "rpg" ? sel.feature : null}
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
        tools={!panelOpen && !draft && (!firstUse || !!sel) && (
          <button className="float tool-btn" onClick={() => setPanel(true)} title="Afficher le panneau" aria-label="Afficher le panneau">
            <PanelRightOpen size={16} />
          </button>
        )}
      >
        {intro && <img className="welcome-landscape" src={`${import.meta.env.BASE_URL}images/terra-champs-clairs.jpg`} alt="" fetchPriority="high" />}
        <div className="map-overlay searchbox no-print" role="search" aria-label="Recherche de parcelles">
          <div className="search-shell">
            {intro && (
              <div className="search-intro">
                <span className="welcome-brand"><Logo size={36} /> TERRA</span>
                <h1>Où se trouve votre champ&nbsp;?</h1>
                <p>Retrouvez votre parcelle pour comparer les cultures et la marge que vous pourriez en tirer.</p>
              </div>
            )}
            <form onSubmit={(event) => { event.preventDefault(); submitSearch(); }}>
              <div className="field-wrap">
                <Search size={18} className="ico" aria-hidden="true" />
                <label htmlFor="parcel-search">Adresse de votre champ</label>
                <input
                  id="parcel-search"
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => changeQuery(e.target.value)}
                  placeholder="Commune, adresse ou GPS"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      searchRequest.current++;
                      setResults([]);
                      setSearching(false);
                    }
                  }}
                />
                <span className="end">
                  {searching ? <span className="loader" role="status" aria-label="Recherche en cours" /> : query && (
                    <button type="button" className="btn ghost icon sm" onClick={() => changeQuery("")} aria-label="Effacer la recherche"><X size={14} /></button>
                  )}
                </span>
              </div>
              {intro && <button className="btn primary welcome-submit" disabled={query.trim().length < 3}>Trouver mon champ <ChevronRight size={17} aria-hidden="true" /></button>}
            </form>
            {searchStatus && <p className="search-feedback" role="status">{searchStatus}</p>}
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
            {place && !sel && !draft && (
              <section className="float parcel-choices" aria-label="Parcelles à proximité">
                <h2>Choisissez votre parcelle</h2>
                <p>Cliquez sur votre champ sur la carte ou choisissez un contour proche ci-dessous.</p>
                {nearby?.place !== place ? <p role="status">Recherche des parcelles proches…</p> : nearby.failed ? (
                  <p role="status">La liste est indisponible. Vous pouvez continuer sur la carte.</p>
                ) : nearby.matches.length === 0 ? <p role="status">Aucune parcelle trouvée dans un rayon de 2 km.</p> : (
                  <div className="list">
                    {nearby.matches.map((feature) => (
                      <button className="list-item" key={feature.properties.id_parcel} onClick={() => {
                        const [lon, lat] = centroidOf(feature.geometry);
                        setFocus({ lon, lat, zoom: 16, key: Date.now() });
                        choose({ kind: "rpg", feature });
                        select(null);
                      }}>
                        <ParcelOutline geometry={feature.geometry} />
                        <span className="grow">
                          <span className="name">{cropLabel(feature.properties.code_cultu)} · {fmt(areaHa(feature.geometry), 1)} ha</span>
                          <span className="sub">Parcelle {feature.properties.id_parcel}</span>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
                <button className="btn ghost" onClick={startDraw}><Pencil size={14} /> Tracer mon champ</button>
              </section>
            )}
            {intro && <button className="btn ghost draw-fallback" onClick={startDraw}>Tracer mon champ sur la carte</button>}
            {intro && (
              <details className="welcome-sources">
                <summary>D’où viennent les données&nbsp;?</summary>
                <dl className="welcome-facts">
                  <div><dt>Parcelles</dt><dd>RPG IGN et INRAE</dd></div>
                  <div><dt>Sol et climat</dt><dd>SoilGrids, ERA5 sur 10 ans</dd></div>
                  <div><dt>Références</dt><dd>FAO-56, FAO-33, EcoCrop</dd></div>
                </dl>
              </details>
            )}
          </div>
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

      </MapView>

      <aside className={`inspector${panelOpen ? "" : " closed"}`} aria-label="Panneau de la parcelle" aria-hidden={!panelOpen} inert={!panelOpen}>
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

type ParcelAnalysisProps = ComponentProps<typeof Diagnostic> & { parcel?: Parcel; onSaveField?: () => void };
type PlantingOption = { crop: (typeof CROPS)[number]; result: OptionEval; dryMargin: number | null };

function usePlantingChoices({ diag, geometry, irrigable, previousCropId, parcel }: Pick<ParcelAnalysisProps, "diag" | "geometry" | "irrigable" | "previousCropId" | "parcel">) {
  const assumptions = useStore((s) => s.assumptions);
  const campaigns = useStore((s) => s.campaigns);
  return useMemo(() => {
    if (!diag || (!diag.soil && !diag.climate)) return null;
    const hectares = parcel?.areaHa ?? areaHa(geometry);
    const context: ParcelContext = parcel ? buildContext(parcel, diag, campaigns) : {
      parcelId: "preview",
      name: "Parcelle",
      areaHa: hectares,
      previousCropId,
      irrigable,
      suitability: Object.fromEntries(CROPS.map((crop) => [crop.id, assessCrop(crop, diag, irrigable)])),
    };
    const options: PlantingOption[] = parcelOptions(context, assumptions, DEFAULT_CONSTRAINTS)
      .filter(({ cropId, base }) => cropId !== "jachere_mellifere" && !base.blocked && base.products.length > 0)
      .map(({ cropId, base, irrigated }) => ({
        crop: CROP_BY_ID[cropId],
        result: base,
        dryMargin: DRY_SCENARIO ? evaluateOption(context, cropId, irrigated, assumptions, DRY_SCENARIO.shocks).marginPerHa * hectares : null,
      }));
    return {
      hectares,
      best: options[0],
      solo: options.find(({ crop }) => !crop.components),
      mix: options.find(({ crop }) => crop.components),
      dryBest: options.reduce<PlantingOption | undefined>((top, option) =>
        option.dryMargin != null && (!top || option.dryMargin > (top.dryMargin ?? -Infinity)) ? option : top, undefined),
    };
  }, [assumptions, campaigns, diag, geometry, irrigable, previousCropId, parcel]);
}

type PlantingChoices = NonNullable<ReturnType<typeof usePlantingChoices>>;

const plantingName = (crop: PlantingOption["crop"]) => crop.label.replace(/^Association /, "");

export function FarmDashboard() {
  const { parcels, selectedParcelId } = useStore();
  const field = parcels.find(p => p.id === selectedParcelId) ?? parcels[0];
  return field ? <DashboardField key={field.id} field={field} /> : null;
}

function DashboardField({ field }: { field: Parcel }) {
  const { farm, parcels, campaigns, diagnostics, select, setDiagnostic } = useStore();
  const history = campaigns.filter(c => c.parcelId === field.id).sort((a, b) => b.year - a.year);
  const cached = diagnostics[field.id];
  const { diag: live, loading } = useDiagnostic(field.id, field.geometry, cached, d => setDiagnostic(field.id, d));
  const stored = live?.soil || live?.climate ? live : cached ?? live;
  const diag = useMemo(() => stored ? effectiveDiagnostic(field, stored) : null, [field, stored]);
  const { model, firstHarvestYear, weather, loadingWeather } = useProjectModel(field, stored ?? null);
  // Mêmes réglages par défaut que la page Projet : la campagne affichée ici est la première ligne de son plan.
  const next = useMemo(() => {
    if (!model) return null;
    const plan = optimizePlan(model, { horizon: 6, firstHarvestYear, prudence: 0.5, includeMixes: true, includeNiche: false, includeIndustrial: false, includeForage: false });
    return plan.length ? simulatePlan(model, plan.slice(0, 1), firstHarvestYear).campaigns[0] ?? null : null;
  }, [model, firstHarvestYear]);
  const pending = loading || loadingWeather;
  const provisional = !diag?.soil || !diag?.climate || !!weather?.synthetic;
  const total = parcels.reduce((sum, parcel) => sum + parcel.areaHa, 0);
  return <div className="page farm-dashboard"><div className="page-narrow">
    <header className="page-head"><div><p>{farm?.name}</p><h1>Tableau de bord</h1></div>
      <Link to="/carte" className="btn"><MapPin size={16} /> Ouvrir la carte</Link></header>
    <div className="dashboard-context"><label htmlFor="dashboard-field">Parcelle à examiner</label>
      <select id="dashboard-field" value={field.id} onChange={e => select(e.target.value)}>
        {parcels.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></div>
    <div className="dashboard-grid">
      <section className="dashboard-outlook"><h2>Prévision de marge · récolte {firstHarvestYear}</h2>
        {next ? <><p className="dashboard-estimate">{eur(next.margin.p50 * field.areaHa)}</p>
          <p>de marge brute prévue sur {fmt(field.areaHa, 1)} ha en année médiane, entre {eur(next.margin.p10 * field.areaHa)} et {eur(next.margin.p90 * field.areaHa)} selon la météo.</p>
          <p><strong>{next.label}</strong> est le meilleur choix pour la prochaine campagne{next.option.kind === "mix" ? " (culture associée)" : ""}. Les charges de culture et d’irrigation sont déduites.</p>
          {provisional && <small>Estimation provisoire · données incomplètes</small>}</>
          : <p role="status">{pending ? "Analyse du sol, du climat et de la météo passée en cours…" : "Les données disponibles ne suffisent pas encore à estimer la marge."}</p>}
        <Link className="btn" to="/projet" onClick={() => select(field.id)}>{next ? "Voir le plan sur plusieurs années" : "Ouvrir le projet"} <ChevronRight size={16}/></Link>
      </section>
      <section className="dashboard-field"><h2>{field.name}</h2><Link to="/carte?fiche=1" onClick={() => select(field.id)} aria-label={`Situer ${field.name} sur la carte`}><ParcelAerial geometry={field.geometry}/></Link>
        <p>{fmt(field.areaHa, 1)} ha · {CROP_BY_ID[field.currentCropId ?? ""]?.label ?? "Culture non renseignée"}</p></section>
    </div>
    <div className="pilot-grid">
      <section className="pilot-panel"><h2>Récolte prévisionnelle</h2>
        {next ? <><p className="pilot-caption">{next.label} · récolte {next.harvestYear}, année médiane</p>
          <table className="pilot-table"><thead><tr><th>Produit</th><th>Rendement</th><th>Sur {fmt(field.areaHa, 1)} ha</th></tr></thead><tbody>
            {next.products.map(p => <tr key={p.cropId}><th>{p.label}</th><td>{fmt(p.yield.p50, 1)} t/ha</td><td>{fmt(p.yield.p50 * field.areaHa, 1)} t</td></tr>)}
          </tbody></table>
          <dl className="pilot-ledger"><div><dt>Marge brute, année médiane</dt><dd>{eur(next.margin.p50)}/ha</dd></div>
          <div><dt>Mauvaise année (1 sur 10)</dt><dd>{eur(next.margin.p10)}/ha</dd></div>
          <div><dt>Risque d’année à perte</dt><dd>{fmt(next.lossProbability * 100)} %</dd></div></dl>
          {provisional && <small>Estimation provisoire · données incomplètes</small>}</>
          : <p>{pending ? "Calcul du rendement en cours…" : "Données insuffisantes pour prévoir la récolte."}</p>}
      </section>
      <section className="pilot-panel"><h2>Météo de la parcelle</h2><FieldWeather geometry={field.geometry} dashboard /></section>
      <section className="pilot-panel pilot-history"><div className="pilot-heading"><h2>Récoltes enregistrées</h2>
        <Link className="btn" to={`/suivi?parcelle=${encodeURIComponent(field.id)}`}><Plus size={15}/> Saisir une récolte</Link></div>
        {history.length ? <><table className="pilot-table"><thead><tr><th>Campagne</th><th>Culture</th><th>Rendement</th><th>Marge brute</th></tr></thead>
          <tbody>{history.slice(0, 5).map(c => <tr key={c.id}><th>{c.year}</th><td>{CROP_BY_ID[c.cropId]?.label ?? c.cropId}</td><td>{fmt(c.yieldTPerHa, 1)} t/ha</td><td>{eur(campaignMarginPerHa(c))}/ha</td></tr>)}</tbody></table>
          <small>Calculé à partir de vos saisies · jusqu’aux cinq dernières récoltes.</small></>
          : <p>Aucune récolte saisie pour ce champ. Enregistrez votre rendement pour le retrouver ici d’une campagne à l’autre.</p>}
      </section>
    </div>
    <section className="dashboard-actions"><h2>Préparer la campagne</h2>
      <Link to="/simulation"><BarChart3/><span><strong>Simuler mon assolement</strong><small>Comparer la marge et les besoins en eau à l’échelle de l’exploitation.</small></span><ChevronRight/></Link>
      <Link to="/culture-mixte" onClick={() => select(field.id)}><Flower2/><span><strong>Étudier les cultures associées</strong><small>Voir quels mélanges conviennent à cette parcelle.</small></span><ChevronRight/></Link>
      <Link to="/exploitation"><Layers3/><span><strong>Gérer mes parcelles</strong><small>{parcels.length} parcelle{parcels.length > 1 ? "s" : ""} enregistrée{parcels.length > 1 ? "s" : ""} · {fmt(total, 1)} ha au total</small></span><ChevronRight/></Link>
    </section>
  </div></div>;
}

function PlantingCards({ choices, provisional }: { choices: PlantingChoices; provisional: boolean }) {
  const { solo, mix, best, hectares } = choices;
  const difference = mix && solo ? Math.round((mix.result.marginPerHa - solo.result.marginPerHa) * hectares) : null;
  return (
    <div className="planting-compare">
      <p className="planting-basis"><strong>Marge brute sur {fmt(hectares, 1)} ha</strong> · année type</p>
      <div className="planting-cards">
        {([solo, mix] as const).map((option, index) => {
          if (!option) return null;
          const mixed = index === 1;
          const Icon = mixed ? Flower2 : Wheat;
          return (
            <div className={`planting-tile${mixed ? " mix" : ""}${option === best ? " leading" : ""}`} key={option.crop.id}>
              <span className="planting-kind"><Icon size={16} aria-hidden="true" />{mixed ? "En mélange" : "En solo"}</span>
              <strong className="planting-name">{plantingName(option.crop)}</strong>
              <span className="planting-amount">{eur(option.result.marginPerHa * hectares)}</span>
              {(solo?.result.irrigated || mix?.result.irrigated) && <span className="planting-unit">{option.result.irrigated ? "Avec irrigation" : "Sans irrigation"}</span>}
            </div>
          );
        })}
      </div>
      {difference != null && <p className="planting-edge">{difference === 0 ? "Même marge estimée." : <><strong>{eur(Math.abs(difference))} de plus</strong> {difference > 0 ? "en mélange qu’en solo." : "en solo qu’en mélange."}</>}</p>}
      <p className="planting-basis">Ventes estimées − charges de culture et d’irrigation.</p>
      {provisional && <p className="planting-provisional">Estimation provisoire · données incomplètes</p>}
    </div>
  );
}

/** Rapport PDF de la parcelle (2 pages) : profil sol/climat/relief et recommandations du Programme 2. */
function ReportButton({ diag, geometry, irrigable, parcel, previousCropId }: ParcelAnalysisProps & { diag: SiteDiagnostic }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!diag.soil || !diag.climate) return null;
  const download = async () => {
    setBusy(true);
    setError(false);
    try {
      const prevCode = previousCropId ? CROP_BY_ID[previousCropId]?.rpgCodes[0] : undefined;
      const profile = parcel
        ? profileForParcel(parcel, diag)
        : profileFromDiagnostic(diag, { id: "apercu", areaHa: areaHa(geometry), centroid: centroidOf(geometry) }, prevCode ? [{ year: new Date().getFullYear() - 1, code: prevCode }] : []);
      const crops = recommendCrops(profile, { irrigable, limit: 6 });
      const { downloadReportPdf } = await import("../lib/report/reportPdf");
      await downloadReportPdf({
        name: parcel?.name ?? "Parcelle",
        profile,
        crops,
        associations: rankAssociations(diag, irrigable, "grandes cultures").filter((a) => !a.blockers.length),
        catchCrops: recommendCatchCrops(profile, crops[0]?.cropId),
        irrigable,
        geometry,
      });
    } catch (e) {
      console.error("Rapport PDF", e);
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="farm-next" aria-label="Rapport de la parcelle">
      <button className="farm-next-link" onClick={download} disabled={busy}>
        <FileDown size={17} aria-hidden="true" />
        <span><strong>{busy ? "Préparation du rapport…" : "Télécharger le rapport PDF"}</strong><small>{error ? "Le rapport n’a pas pu être créé. Réessayez." : "Sol, climat, cultures conseillées, associations et calendrier, en 2 pages."}</small></span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </section>
  );
}

function FarmNext({ saved, onSave }: { saved: boolean; onSave?: () => void }) {
  if (!saved && !onSave) return null;
  return (
    <section className="farm-next" aria-label="Après cette parcelle">
      {saved ? (
        <>
          <Link to="/culture-mixte" className="farm-next-link"><Flower2 size={17} aria-hidden="true" /><strong>Visualiser les mélanges</strong><ArrowUpRight size={15} aria-hidden="true" /></Link>
          <Link to="/simulation" className="farm-next-link"><BarChart3 size={17} aria-hidden="true" /><strong>Optimiser mon plan de cultures</strong><ArrowUpRight size={15} aria-hidden="true" /></Link>
        </>
      ) : onSave && (
        <button className="farm-next-link" onClick={onSave}><MapPin size={17} aria-hidden="true" /><span><strong>Enregistrer pour planifier mes cultures</strong><small>Ouvre la vue des mélanges et le plan de cultures.</small></span><ChevronRight size={15} aria-hidden="true" /></button>
      )}
    </section>
  );
}

function ParcelAnalysis(props: ParcelAnalysisProps) {
  const { diag, loading, tab } = props;
  const choices = usePlantingChoices(props);
  if (tab === "meteo") return <FieldWeather geometry={props.geometry} />;
  if (!diag) return <div className="parcel-wait" role="status"><strong>Analyse du champ en cours</strong><span className="parcel-progress" aria-hidden="true" /></div>;
  if (tab === "cultures") return <SowingDecision {...props} diag={diag} choices={choices} />;
  if (tab === "sol") return <FieldConditions {...props} diag={diag} />;

  const { soil, climate, relief } = diag;
  const phNeedsCheck = soil && (soil.ph < 6 || soil.ph > 7.5);
  const priority = computeRisks(diag).filter((item) => item.score >= 25)
    .sort((a, b) => b.score - a.score)[0]?.id;
  const advice = {
    secheresse: {
      title: props.irrigable ? "Mesurez l’humidité avant d’arroser" : "Comparez des cultures qui supportent mieux le sec",
      why: climate && (climate.summerDeficitMm > 0
        ? `Déficit d’eau moyen l’été : ${fmt(climate.summerDeficitMm)} mm.`
        : "La pluie varie beaucoup d’une année à l’autre."),
      action: props.irrigable ? "Vérifiez l’humidité à la profondeur des racines." : "Dans « Quoi semer », regardez le scénario d’été très sec.",
    },
    erosion: {
      title: "Repérez les rigoles après une forte pluie",
      why: relief && `À ${fmt(relief.slopePct, 1)} % de pente, l’eau peut emporter la terre.`,
      action: "Là où la terre part, envisagez un couvert ou une bande enherbée.",
    },
    engorgement: {
      title: "Attendez que le sol porte avant de passer",
      why: soil && climate && `Avec ${fmt(soil.clayPct)} % d’argile estimés, le sol peut sécher lentement.`,
      action: "Après la pluie, évitez les zones où l’eau stagne ou la terre colle.",
    },
    gel: {
      title: "Vérifiez le risque de gel avant le semis",
      why: climate && "Les relevés du secteur signalent des gelées au printemps.",
      action: "Si du gel est annoncé, revoyez la date de semis des cultures sensibles.",
    },
    chaleur: {
      title: "Évitez les fortes chaleurs à la floraison",
      why: climate && `De mai à juillet, le secteur compte en moyenne ${fmt(climate.heatDaysPerYear, 1)} jours par an au-dessus de 32 °C.`,
      action: "Comparez les dates de floraison avant de choisir la variété.",
    },
  };
  const mainAdvice = priority && priority !== "concentration" ? advice[priority] : phNeedsCheck ? {
    title: "Vérifiez le pH avant de modifier vos apports",
    why: `pH estimé à ${fmt(soil.ph, 1)}. La bonne valeur dépend de la culture.`,
    action: "Confirmez le pH par une analyse de terre avant de décider d’un apport.",
  } : null;

  return (
    <>
      <section className="parcel-summary" aria-label="Conseils pour votre champ">
        {choices?.best && (
          <div className="field-opportunity">
            <h3>Meilleure marge estimée</h3>
            <PlantingCards choices={choices} provisional={!soil || !climate} />
            <button className="btn primary field-compare" onClick={() => props.onTab("cultures")}>
              Comparer les semis <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        )}
        {(mainAdvice || (!loading && !soil && !climate && !relief)) && <div className="parcel-next">
          <h3>{mainAdvice?.title ?? "Pas encore de conseil pour ce champ"}</h3>
          {mainAdvice ? (
            <>
              <p className="hint">{mainAdvice.why}</p>
              <p className="parcel-action">{mainAdvice.action}</p>
            </>
          ) : !loading && (
            <p>Les données du champ sont indisponibles.</p>
          )}
          {!soil && !climate && !relief && !loading && props.onRefresh && <button className="btn" onClick={props.onRefresh}>Réessayer</button>}
        </div>}
        <FarmNext saved={!!props.parcel} onSave={props.onSaveField} />
        <ReportButton {...props} diag={diag} />
      </section>
      <details className="parcel-details">
        <summary>Données et sources du champ</summary>
        <Diagnostic {...props} />
      </details>
    </>
  );
}

function SowingDecision(props: ParcelAnalysisProps & { diag: SiteDiagnostic; choices: PlantingChoices | null }) {
  const { diag, loading, choices } = props;
  if (!choices) {
    return <p className="field-note">{loading ? "Les options s’afficheront avec les premières données de sol ou de climat." : "Il manque des données de sol et de climat pour comparer les cultures sur ce champ."}</p>;
  }
  const { solo, mix, best, dryBest } = choices;
  if (!best) return <><p className="field-note">Aucune option ne ressort avec les contraintes connues de cette parcelle.</p><details className="parcel-details"><summary>Voir les cultures écartées</summary><Diagnostic {...props} /></details></>;

  const ler = mix ? landEquivalentRatio(mix.crop) : null;
  const practice = mix && ASSOCIATIONS.find((association) => association.economicCropId === mix.crop.id);
  const sharedSowingMonths = practice ? practice.members[0]?.sowMonths.filter((month) =>
    practice.members.every((member) => member.sowMonths.includes(month))) ?? [] : [];
  const months = sharedSowingMonths.map((month) => new Date(2024, month - 1, 15).toLocaleDateString("fr-FR", { month: "long" }));
  return (
    <div className="decision-sheet">
      <h3>Solo ou mélange</h3>
      <PlantingCards choices={choices} provisional={!diag.soil || !diag.climate} />
      {dryBest && dryBest.dryMargin != null && (
        <div className="field-scenario">
          <Droplets size={18} aria-hidden="true" />
          <div><strong>En été très sec</strong><p>{plantingName(dryBest.crop)} {dryBest.result.irrigated ? "avec irrigation" : "sans irrigation"} · <b>{eur(dryBest.dryMargin)}</b> de marge estimée.</p></div>
        </div>
      )}
      <details className="parcel-details harvest-details">
        <summary>Rendements par hectare</summary>
        <div className="field-harvest-grid">
        {([solo, mix] as const).map((option) => option && (
          <section className="field-harvest" key={option.crop.id}>
            <h4>{option.crop.components ? "Rendement en mélange" : "Rendement en solo"}</h4>
            <dl className="decision-harvest">{option.result.products.map((product) => (
              <div key={product.cropId}><dt>{CROP_BY_ID[product.cropId]?.label ?? product.cropId}</dt><dd>{fmt(product.yieldTPerHa, 1)} t/ha</dd></div>
            ))}</dl>
            {option.result.irrigated && <p className="hint">{fmt(option.result.waterM3PerHa)} m³ d’eau/ha dans le scénario.</p>}
          </section>
        ))}
        </div>
      </details>
      {practice && months.length > 0 && (
        <section className="mix-guide">
          <h4><Flower2 size={17} aria-hidden="true" /> Comment semer ce mélange</h4>
          <p>Semez {practice.layout === "mélange" ? "ensemble" : practice.layout === "bandes" ? "en bandes" : "en rangs alternés"} en <strong>{months.join(" ou ")}</strong>, selon les conditions du champ.</p>
          {ler != null && <p>Rendement de référence : 1 ha mélangé ≈ <strong>{fmt(ler, 2)} ha</strong> en cultures séparées.</p>}
        </section>
      )}
      {!mix && <p className="hint">Aucun mélange ne passe les contraintes connues de ce champ.</p>}
      <FarmNext saved={!!props.parcel} onSave={props.onSaveField} />
      <details className="parcel-details"><summary>Toutes les cultures et les hypothèses</summary><p className="hint">Le calcul utilise vos prix, charges et relevés saisis, ou les références TERRA s’ils manquent. La marge brute n’inclut pas les charges fixes.</p><Diagnostic {...props} /></details>
    </div>
  );
}

function FieldConditions(props: ParcelAnalysisProps & { diag: SiteDiagnostic }) {
  const { soil, climate, relief } = props.diag;
  return (
    <div className="decision-sheet">
      <h3>Conditions du champ</h3>
      <div className="field-readings">
        <section><h4>{soil ? `Sol ${soil.textureClass.toLowerCase()} · pH ${fmt(soil.ph, 1)}` : "Sol à vérifier"}</h4>
          <p>{!soil ? "Faites une analyse de terre avant de choisir vos apports." : soil.ph < 6 || soil.ph > 7.5 ? "Confirmez le pH avant de décider d’un apport." : "Comparez le pH aux besoins de la culture prévue."}</p></section>
        {climate && <section><h4>{climate.summerDeficitMm > 0 ? `${fmt(climate.summerDeficitMm)} mm d’eau manquent en moyenne l’été` : "Pas de déficit d’eau estival en moyenne"}</h4><p>{climate.summerDeficitMm > 0 ? "Pour un semis d’été, comparez les cultures qui tolèrent le sec." : "Même en année sèche, mesurez l’humidité avant d’irriguer."}</p></section>}
        {relief && <section><h4>Pente d’environ {fmt(relief.slopePct, 1)} %</h4><p>Repérez les rigoles après la pluie pour savoir où un couvert pourrait retenir la terre.</p></section>}
      </div>
      <details className="parcel-details"><summary>Voir les analyses et les sources</summary><Diagnostic {...props} /></details>
    </div>
  );
}

function FieldWeather({ geometry, dashboard = false }: { geometry: ParcelGeometry; dashboard?: boolean }) {
  const [lon, lat] = centroidOf(geometry);
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => fetchForecast(lon, lat).then(
      (days) => { if (active) setForecast(days.filter(day => [day.rain, day.tmin, day.tmax].every(Number.isFinite))); },
      () => { if (active) setForecast([]); },
    );
    void refresh();
    const timer = window.setInterval(refresh, 3 * 60 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [lon, lat]);
  const label = (day: ForecastDay) => new Date(`${day.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  if (!forecast) return <p className="field-note" role="status">Les prévisions du champ arrivent.</p>;
  if (!forecast.length) return <p className="field-note">Les prévisions sont indisponibles. Consultez votre bulletin local avant une intervention.</p>;
  const frost = forecast.find((day) => day.frost);
  const wettest = forecast.reduce((a, b) => a.rain >= b.rain ? a : b);
  return (
    <div className="decision-sheet">
      <h3>{frost ? "Surveillez le gel" : wettest.rain >= 1 ? "Prévoyez vos passages autour de la pluie" : "Peu de pluie prévue"}</h3>
      <p>{frost ? `Gel prévu ${label(frost)} (${fmt(frost.tmin, 1)} °C). Vérifiez le risque pour vos semis sensibles.` : wettest.rain >= 1 ? `${fmt(wettest.rain, 1)} mm prévus ${label(wettest)}. Vérifiez que le sol porte avant de passer.` : "Mesurez l’humidité à la profondeur des racines avant d’arroser."}</p>
      {dashboard ? <figure className="pilot-rain"><figcaption>Pluie prévue · mm par jour</figcaption><div>
        {forecast.map(d => <div key={d.date} className="pilot-day"><b>{fmt(d.rain, 1)}</b><span aria-hidden="true"><i style={{ height: `${100 * d.rain / Math.max(1, ...forecast.map(x => x.rain))}%` }} /></span>
          <small>{new Date(`${d.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })}</small></div>)}
      </div></figure> :       <div className="weather-strip" aria-label="Prévisions des trois prochains jours">
        {forecast.slice(0, 3).map((day) => <div key={day.date}><strong>{label(day)}</strong><span>{fmt(day.tmin)}° à {fmt(day.tmax)}°</span><span>{fmt(day.rain, 1)} mm de pluie</span></div>)}
      </div>
      }
      <details className="parcel-details"><summary>Voir les 7 jours</summary><dl className="decision-harvest">
        {forecast.map((day) => <div key={day.date}><dt>{label(day)}</dt><dd>{fmt(day.tmin)}° à {fmt(day.tmax)}° · {fmt(day.rain, 1)} mm de pluie · {fmt(day.et0, 1)} mm d’ETP</dd></div>)}
      </dl><p className="hint">Prévisions Open-Meteo. Vérifiez leur mise à jour avant de partir au champ.</p></details>
    </div>
  );
}

function PanelHead({ title, geometry, meta, actions, tab, onTab, onHide, onClose }: {
  geometry?: ParcelGeometry;
  title: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode;
  tab?: ParcelTab; onTab?: (t: ParcelTab) => void; onHide: () => void; onClose?: () => void;
}) {
  return (
    <div className={`inspector-head${tab ? "" : " flat"}`}>
      <div className="top">
        {geometry && <ParcelOutline geometry={geometry} />}
        <div className="title">
          <h2>{title}</h2>
          {meta && <div className="meta">{meta}</div>}
        </div>
        <button className="btn ghost icon sm" onClick={onHide} title="Masquer le panneau" aria-label="Masquer le panneau"><PanelRightClose size={16} /></button>
        {onClose && <button className="btn ghost icon sm" onClick={onClose} title="Fermer" aria-label="Fermer la parcelle"><X size={16} /></button>}
      </div>
      {actions && <div className="actions">{actions}</div>}
      {tab && onTab && (
        <div className="field-tabs" role="tablist" aria-label="Votre champ" onKeyDown={(event) => {
          const current = FIELD_TABS.findIndex(({ id }) => id === tab);
          const count = FIELD_TABS.length;
          const next = event.key === "ArrowRight" ? (current + 1) % count
            : event.key === "ArrowLeft" ? (current + count - 1) % count
            : event.key === "Home" ? 0
            : event.key === "End" ? count - 1
            : -1;
          if (next < 0) return;
          event.preventDefault();
          event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.click();
          event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
        }}>
          {FIELD_TABS.map(({ id, label }) => (
            <button key={id} id={`field-tab-${id}`} role="tab" aria-controls="field-tab-panel" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} onClick={(event) => {
              onTab(id);
              event.currentTarget.closest(".inspector")?.querySelector(".inspector-body")?.scrollTo(0, 0);
            }}>
              {label}
            </button>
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
        meta={`${parcels.length} parcelle${parcels.length > 1 ? "s" : ""} · ${fmt(totalHa, 1)} ha`}
        onHide={onHide}
      />
      <div className="inspector-body">
        {parcels.length > 0 && (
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
      loading ? null : diag,
    );

  return (
    <>
      <PanelHead
        title={`Parcelle de ${fmt(area, 1)} ha`}
        geometry={feature.geometry}
        meta={<><span className="swatch" style={{ background: RPG_GROUP_COLORS[pr.code_group] ?? "#adb5bd" }} />{complement ? <>Hors PAC, culture estimée : {cropLabel(pr.code_cultu)}{pr.proba != null ? ` (fiabilité ${Math.round(pr.proba * 100)} %)` : ""}</> : <>Culture déclarée : {cropLabel(pr.code_cultu)}</>}</>}
        actions={owned
          ? <span className="tag"><Check size={12} /> Dans votre exploitation</span>
          : <button className="btn sm" onClick={add}><Plus size={14} /> Enregistrer ce champ</button>}
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body" id="field-tab-panel" role="tabpanel" aria-labelledby={`field-tab-${tab}`}>
        <ParcelAnalysis
          diag={diag} loading={loading} geometry={feature.geometry} irrigable={false} previousCropId={current?.id} onRefresh={refresh} tab={tab} onTab={onTab}
          onSaveField={owned ? undefined : add}
          overviewExtra={
            <div className="section">
              <h3>Rotation déclarée</h3>
              {history == null ? <div className="row muted small"><span className="loader" /> Chargement…</div> : history.length ? (
                <dl className="dl">{history.map((h) => <Pair key={h.year} k={String(h.year)} v={cropLabel(h.code)} />)}</dl>
              ) : <span className="muted small">Historique indisponible.</span>}
            </div>
          }
        />
        <p className="parcel-attribution">{complement ? <>Parcelle hors déclarations PAC · RPG complété 2023 (INRAE), culture estimée.</> : <>Parcelle n° {pr.id_parcel} · registre parcellaire graphique (ASP / IGN).</>} Enregistrez uniquement les champs que vous exploitez ou conseillez.</p>
      </div>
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
  const add = () => {
    if (name.trim()) onAdd({ id: newId(), name: name.trim(), geometry, areaHa: area, centroid: [lon, lat], irrigable: false }, loading ? null : diag);
  };
  return (
    <>
      <PanelHead
        title="Champ dessiné"
        geometry={geometry}
        meta={`${fmt(area, 2)} ha · ${lat.toFixed(5)}, ${lon.toFixed(5)}`}
        actions={
          <>
            <input className="inline-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de la parcelle" />
            <button className="btn primary sm" disabled={!name.trim()} onClick={add}><Plus size={14} /> Ajouter</button>
          </>
        }
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body" id="field-tab-panel" role="tabpanel" aria-labelledby={`field-tab-${tab}`}>
        <ParcelAnalysis
          diag={diag} loading={loading} geometry={geometry} irrigable={false} onRefresh={refresh} tab={tab} onTab={onTab}
          onSaveField={name.trim() ? add : undefined}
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
        geometry={parcel.geometry}
        meta={`${crop} · ${fmt(parcel.areaHa, 2)} ha${parcel.irrigable ? " · irrigable" : ""}`}
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body" id="field-tab-panel" role="tabpanel" aria-labelledby={`field-tab-${tab}`}>
        <ParcelAnalysis
          diag={diag ? effectiveDiagnostic(parcel, diag) : null} loading={loading} geometry={parcel.geometry} irrigable={parcel.irrigable}
          parcel={parcel}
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
              <div className="row wrap parcel-management">
                <Link className="btn sm" to={`/suivi?parcelle=${parcel.id}`}>Saisir une récolte</Link>
                <Link className="btn sm" to="/exploitation">Modifier les cultures</Link>
                <button className="btn ghost icon sm danger" title="Retirer de l'exploitation" aria-label="Retirer de l'exploitation"
                  onClick={() => confirm(`Retirer « ${parcel.name} » et son suivi de votre exploitation ?`) && removeParcel(parcel.id).then(onClose)}><Trash2 size={15} /></button>
              </div>
            </div>
          }
        />
        <p className="parcel-attribution">
          Précédent : {CROP_BY_ID[parcel.previousCropId ?? ""]?.label ?? "non renseigné"}
          {parcel.rpgId ? ` · RPG n° ${parcel.rpgId}${parcel.rpgYear ? ` (${parcel.rpgYear})` : ""}` : ""} · {parcel.centroid[1].toFixed(5)}, {parcel.centroid[0].toFixed(5)}
        </p>
      </div>
    </>
  );
}
