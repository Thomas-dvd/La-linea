import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Check, ChevronRight, MapPin, PanelRightClose, PanelRightOpen, Pencil, Plus, Search, Sprout, Trash2, Undo2, X } from "lucide-react";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import MapView from "../components/MapView";
import Diagnostic, { PARCEL_TABS, useDiagnostic, type ParcelTab } from "../components/Diagnostic";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, fetchRpgHistory, fetchRpgInBbox, RPG_GROUP_COLORS, type RpgFeature } from "../lib/data/rpg";
import { computeRisks } from "../lib/engine/risks";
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

const PANEL_KEY = "terra.panel";
const SEARCH_RADIUS_KM = 2;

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
  const [place, setPlace] = useState<GeocodeResult | null>(null);
  const [nearby, setNearby] = useState<{ place: GeocodeResult; matches: RpgFeature[]; failed?: boolean } | null>(null);
  const [searchStatus, setSearchStatus] = useState("");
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
      if (confirm && matches[0]) goTo(matches[0]);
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
    if (results[0]) goTo(results[0]);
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
  const firstUse = parcels.length === 0;
  const intro = firstUse && !place && !sel && !draft;
  const panelOpen = panel && !draft && (!firstUse || !!sel);
  const hide = () => setPanel(false);

  return (
    <div className={`map-layout${panelOpen ? " inspector-open" : ""}${firstUse ? " first-use" : ""}${intro ? " map-intro" : ""}${place && !sel && !draft ? " map-picking" : ""}`}>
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
        tools={!panelOpen && !draft && (!firstUse || !!sel) && (
          <button className="float tool-btn" onClick={() => setPanel(true)} title="Afficher le panneau" aria-label="Afficher le panneau">
            <PanelRightOpen size={16} />
          </button>
        )}
      >
        {intro && <img className="welcome-landscape" src={`${import.meta.env.BASE_URL}images/terra-champs.jpg`} alt="" fetchPriority="high" />}
        <div className="map-overlay searchbox no-print" role="search" aria-label="Recherche de parcelles">
          <div className="search-shell">
            {intro && (
              <div className="search-intro">
                <span className="welcome-brand"><Sprout size={21} aria-hidden="true" /> TERRA</span>
                <h1>Où se trouve votre champ&nbsp;?</h1>
                <p>Trouvez votre parcelle et voyez quoi faire pour en tirer le meilleur.</p>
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

function ParcelAnalysis(props: ComponentProps<typeof Diagnostic>) {
  const { diag, loading, tab } = props;
  if (tab !== "apercu") return <Diagnostic {...props} />;
  if (!diag) return <p className="parcel-wait" role="status"><span className="loader" /> Nous vérifions les données de votre champ…</p>;

  const { soil, climate, relief } = diag;
  const phNeedsCheck = soil && (soil.ph < 6 || soil.ph > 7.5);
  const priority = computeRisks(diag).filter((item) => item.score >= 25)
    .sort((a, b) => b.score - a.score)[0]?.id;
  const advice = {
    secheresse: {
      title: "Anticipez le manque d’eau",
      why: climate && (climate.summerDeficitMm > 0
        ? `En été, le manque d’eau moyen est estimé à ${fmt(climate.summerDeficitMm)} mm.`
        : "La quantité de pluie varie d’une année à l’autre pendant la période de croissance."),
      action: "Avant le prochain semis, comparez des cultures qui supportent mieux les étés secs. Si vous irriguez, vérifiez l’humidité dans le sol avant d’arroser.",
    },
    erosion: {
      title: "Protégez la terre qui ruisselle",
      why: relief && `Sur cette pente d’environ ${fmt(relief.slopePct, 1)} %, la pluie peut emporter la terre de surface.`,
      action: "Après une forte pluie, repérez les rigoles. Là où la terre part, prévoyez un couvert entre deux cultures ou une bande enherbée dans le passage de l’eau.",
    },
    engorgement: {
      title: "Repérez les zones qui restent humides",
      why: soil && climate && `Le sol estimé à ${fmt(soil.clayPct)} % d’argile et les pluies du secteur peuvent ralentir le séchage.`,
      action: "Après une pluie, repérez les endroits où l’eau stagne. Attendez que la terre ne colle plus aux roues avant d’y passer pour limiter le tassement.",
    },
    gel: {
      title: "Surveillez les dernières gelées",
      why: climate && "Les relevés des années passées indiquent que le gel peut encore toucher les cultures au printemps.",
      action: "Avant de semer une culture sensible, vérifiez la météo de la parcelle et adaptez la date de semis si des gelées sont annoncées.",
    },
    chaleur: {
      title: "Évitez la chaleur au moment de la floraison",
      why: climate && `De mai à juillet, le secteur compte en moyenne ${fmt(climate.heatDaysPerYear, 1)} jours par an au-dessus de 32 °C.`,
      action: "Avant de choisir une variété, vérifiez sa période de floraison et comparez des cycles qui évitent les semaines les plus chaudes.",
    },
  };
  const mainAdvice = priority && priority !== "concentration" ? advice[priority] : phNeedsCheck ? {
    title: "Vérifiez le pH avant de modifier vos apports",
    why: `Le pH est estimé à ${fmt(soil.ph, 1)}. La valeur adaptée dépend de ce que vous voulez semer.`,
    action: "Faites confirmer le pH par une analyse de sol, puis comparez-le aux besoins de la prochaine culture avant tout apport.",
  } : null;

  return (
    <>
      <section className="parcel-summary" aria-label="Conseils pour votre champ">
        <div className="parcel-next">
          <div className="parcel-next-icon"><Sprout size={19} aria-hidden="true" /></div>
          <h3>{mainAdvice?.title ?? (loading ? "Nous vérifions les données" : (soil || climate || relief) ? "Regardez ce que vous pourriez semer" : "Pas encore de conseil pour ce champ")}</h3>
          {mainAdvice ? (
            <>
              <p>{mainAdvice.why}</p>
              <p className="parcel-action"><strong>À faire</strong>{mainAdvice.action}</p>
            </>
          ) : !loading && (
            <p>{soil || climate || relief ? "Comparez les cultures en tenant compte des conditions connues de votre champ." : "Les sources n’ont pas fourni assez de données. Vous pouvez relancer la recherche."}</p>
          )}
          {(soil || climate || relief) ? (
            <button className="btn primary" onClick={() => props.onTab("cultures")}>Voir les cultures adaptées <ChevronRight size={16} aria-hidden="true" /></button>
          ) : !loading && props.onRefresh && <button className="btn" onClick={props.onRefresh}>Réessayer</button>}
        </div>
        <div className="parcel-facts">
          <h4>Ce que l’on sait du champ</h4>
          <dl>
            <div><dt>Sol</dt><dd>{soil ? `${soil.textureClass} · pH ${fmt(soil.ph, 1)}` : loading ? "En cours" : "Non renseigné"}</dd></div>
            {climate && <div><dt>Pluie en moyenne</dt><dd>{fmt(climate.annualRainMm)} mm par an</dd></div>}
            {relief && <div><dt>Pente</dt><dd>{fmt(relief.slopePct, 1)} %</dd></div>}
          </dl>
        </div>
      </section>
      <details className="parcel-details">
        <summary>Voir les chiffres et les sources</summary>
        <p className="hint">Les valeurs estimées décrivent les conditions du champ. Le rendement dépend aussi de la météo de la saison et de vos pratiques.</p>
        <Diagnostic {...props} />
      </details>
    </>
  );
}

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
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => onTab(t.id)}>{t.id === "apercu" ? "À faire" : t.id === "cultures" ? "Quoi semer" : t.label}</button>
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
  const [history, setHistory] = useState<{ year: number; code: string; group: string }[] | null>(null);
  useEffect(() => {
    fetchRpgHistory(lon, lat).then(setHistory).catch(() => setHistory([]));
  }, [lon, lat]);
  const current = cropFromRpgCode(pr.code_cultu);
  const previous = history && history.length > 1 ? cropFromRpgCode(history[1].code) : undefined;

  const add = () =>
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

  return (
    <>
      <PanelHead
        title={cropLabel(pr.code_cultu)}
        meta={<><span className="swatch" style={{ background: RPG_GROUP_COLORS[pr.code_group] ?? "#adb5bd" }} />{fmt(area, 2)} ha · parcelle déclarée n° {pr.id_parcel}</>}
        actions={owned
          ? <span className="tag"><Check size={12} /> Dans votre exploitation</span>
          : <button className="btn sm" onClick={add}><Plus size={14} /> Enregistrer ce champ</button>}
        tab={tab} onTab={onTab} onHide={onHide} onClose={onClose}
      />
      <div className="inspector-body">
        <ParcelAnalysis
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
      <div className="inspector-foot">Registre parcellaire graphique (ASP / IGN), données anonymes. N'ajoutez que les parcelles que vous exploitez ou conseillez.</div>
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
        <ParcelAnalysis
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
        <ParcelAnalysis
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
