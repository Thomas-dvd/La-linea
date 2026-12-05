import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BarChart3, Check, ChevronRight, CloudSun, Droplets, Flower2, Layers3, MapPin, PanelRightClose, PanelRightOpen, Pencil, Plus, Search, Sprout, Trash2, Undo2, Wheat, X } from "lucide-react";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import MapView from "../components/MapView";
import { useMapParcelForCopilot } from "../lib/copilotMapParcel";
import Diagnostic, { useDiagnostic, type ParcelTab } from "../components/Diagnostic";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, fetchRpgHistory, fetchRpgInBbox, RPG_GROUP_COLORS, type RpgFeature } from "../lib/data/rpg";
import { computeRisks } from "../lib/engine/risks";
import { areaHa, centroidOf, eur, fmt } from "../lib/geo";
import { CROPS, CROP_BY_ID, cropFromRpgCode, landEquivalentRatio } from "../lib/engine/crops";
import { evaluateOption, type OptionEval, type ParcelContext } from "../lib/engine/economics";
import { assessCrop } from "../lib/engine/suitability";
import { DEFAULT_CONSTRAINTS, parcelOptions, standardStressScenarios } from "../lib/engine/optimizer";
import { ASSOCIATIONS } from "../lib/engine/associations";
import { buildContext } from "../lib/planning";
import { fetchForecast, type ForecastDay } from "../../Soildata/climate";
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
const FIELD_TABS = [
  { id: "apercu", label: "À faire", Icon: Check },
  { id: "cultures", label: "Quoi semer", Icon: Wheat },
  { id: "sol", label: "Sol et climat", Icon: Layers3 },
  { id: "meteo", label: "Météo", Icon: CloudSun },
] as const;
const DRY_SCENARIO = standardStressScenarios().find((scenario) => scenario.id === "secheresse");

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
    if (savingField.current) return;
    savingField.current = true;
    try {
      await addParcel(p);
      if (d) await setDiagnostic(p.id, d);
      setSel({ kind: "mine", id: p.id });
      select(p.id);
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
                <span className="welcome-brand"><Sprout size={21} aria-hidden="true" /> TERRA</span>
                <h1>Où se trouve votre champ&nbsp;?</h1>
              <p>Trouvez votre parcelle pour comparer vos prochains semis et ce qu’ils pourraient rapporter.</p>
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

type ParcelAnalysisProps = ComponentProps<typeof Diagnostic> & { parcel?: Parcel; onSaveField?: () => void };
type PlantingOption = { crop: (typeof CROPS)[number]; result: OptionEval; dryMargin: number | null };

function usePlantingChoices({ diag, geometry, irrigable, previousCropId, parcel }: ParcelAnalysisProps) {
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

function PlantingCards({ choices, provisional }: { choices: PlantingChoices; provisional: boolean }) {
  const { solo, mix, best, hectares } = choices;
  const difference = mix && solo ? Math.round((mix.result.marginPerHa - solo.result.marginPerHa) * hectares) : null;
  return (
    <div className="planting-compare">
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
              <span className="planting-unit">{option.result.irrigated ? "Avec irrigation" : "Sans irrigation"}</span>
            </div>
          );
        })}
      </div>
      {difference != null && <p className="planting-edge">{difference === 0 ? "Les deux options se valent en année de référence." : <><strong>{eur(Math.abs(difference))} de plus</strong> {difference > 0 ? "en mélange." : "en solo."}</>}</p>}
      <p className="planting-basis">Marge brute estimée sur {fmt(hectares, 1)} ha{provisional && " · données partielles"}</p>
    </div>
  );
}

function FarmNext({ saved, onSave }: { saved: boolean; onSave?: () => void }) {
  return (
    <section className="farm-next" aria-label="Après cette parcelle">
      <h4>Et après ce champ ?</h4>
      {saved ? (
        <>
          <Link to="/culture-mixte" className="farm-next-link"><Flower2 size={18} /><span><strong>Visualiser les cultures associées</strong><small>Voir les rangs, le semis et la récolte</small></span><ArrowUpRight size={16} /></Link>
          <Link to="/simulation" className="farm-next-link"><BarChart3 size={18} /><span><strong>Optimiser mon plan de cultures</strong><small>Comparer marge, eau et rotations à l’échelle de la ferme</small></span><ArrowUpRight size={16} /></Link>
        </>
      ) : onSave && (
        <button className="farm-next-link" onClick={onSave}><MapPin size={18} /><span><strong>Enregistrer pour aller plus loin</strong><small>Visualiser les mélanges et bâtir votre plan de cultures</small></span><ChevronRight size={16} /></button>
      )}
    </section>
  );
}

function ParcelAnalysis(props: ParcelAnalysisProps) {
  const { diag, loading, tab } = props;
  const choices = usePlantingChoices(props);
  if (tab === "meteo") return <FieldWeather geometry={props.geometry} />;
  if (!diag) return <div className="parcel-wait" role="status"><strong>Le sol, la pluie et le relief</strong><span>Les premières données du champ arrivent.</span><span className="parcel-progress" aria-hidden="true" /></div>;
  if (tab === "cultures") return <SowingDecision {...props} diag={diag} choices={choices} />;
  if (tab === "sol") return <FieldConditions {...props} diag={diag} />;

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
        {choices?.best && (
          <div className="field-opportunity">
            <h3>Qu’est-ce qui rapporte le plus&nbsp;?</h3>
            <PlantingCards choices={choices} provisional={!soil || !climate} />
            <button className="btn primary field-compare" onClick={() => props.onTab("cultures")}>
              Comparer les rendements <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        )}
        <FarmNext saved={!!props.parcel} onSave={props.onSaveField} />
        {(!loading || mainAdvice) && <div className="parcel-next">
          <h3>{mainAdvice?.title ?? (soil || climate || relief ? "Les conditions de votre champ" : "Pas encore de conseil pour ce champ")}</h3>
          {mainAdvice ? (
            <>
              <p className="parcel-action">{mainAdvice.action}</p>
              <p className="hint">{mainAdvice.why}</p>
            </>
          ) : !loading && (
            <p>{soil || climate || relief ? <button className="btn sm" onClick={() => props.onTab("sol")}>Voir les conseils sol et climat</button> : "Les sources n’ont pas fourni assez de données. Vous pouvez relancer la recherche."}</p>
          )}
          {!soil && !climate && !relief && !loading && props.onRefresh && <button className="btn" onClick={props.onRefresh}>Réessayer</button>}
        </div>}
      </section>
      <details className="parcel-details">
        <summary>Voir les chiffres et les sources</summary>
        <p className="hint">Les valeurs estimées décrivent les conditions du champ. Le rendement dépend aussi de la météo de la saison et de vos pratiques.</p>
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
  const { hectares, solo, mix, best, dryBest } = choices;
  if (!best) return <><p className="field-note">Aucune option ne ressort avec les contraintes connues de cette parcelle.</p><details className="parcel-details"><summary>Voir les cultures écartées</summary><Diagnostic {...props} /></details></>;

  const ler = mix ? landEquivalentRatio(mix.crop) : null;
  const practice = mix && ASSOCIATIONS.find((association) => association.economicCropId === mix.crop.id);
  const sharedSowingMonths = practice ? practice.members[0]?.sowMonths.filter((month) =>
    practice.members.every((member) => member.sowMonths.includes(month))) ?? [] : [];
  const months = sharedSowingMonths.map((month) => new Date(2024, month - 1, 15).toLocaleDateString("fr-FR", { month: "long" }));
  return (
    <div className="decision-sheet">
      <h3>Comparez vos prochains semis</h3>
      <PlantingCards choices={choices} provisional={!diag.soil || !diag.climate} />
      {dryBest && dryBest.dryMargin != null && (
        <div className="field-scenario">
          <Droplets size={18} aria-hidden="true" />
          <div><strong>Si l’été est très sec</strong><p>{plantingName(dryBest.crop)} {dryBest.result.irrigated ? "avec irrigation" : "sans irrigation"} arrive en tête à <b>{eur(dryBest.dryMargin)}</b> sur {fmt(hectares, 1)} ha.</p></div>
        </div>
      )}
      <div className="field-harvest-grid">
        {([solo, mix] as const).map((option) => option && (
          <section className="field-harvest" key={option.crop.id}>
            <h4>{option.crop.components ? "Récolte en mélange" : "Récolte en solo"}</h4>
            <dl className="decision-harvest">{option.result.products.map((product) => (
              <div key={product.cropId}><dt>{CROP_BY_ID[product.cropId]?.label ?? product.cropId}</dt><dd>{fmt(product.yieldTPerHa, 1)} t/ha</dd></div>
            ))}</dl>
            {option.result.irrigated && <p className="hint">{fmt(option.result.waterM3PerHa)} m³ d’eau/ha dans le scénario.</p>}
          </section>
        ))}
      </div>
      {practice && months.length > 0 && (
        <section className="mix-guide">
          <h4><Flower2 size={17} aria-hidden="true" /> Comment semer ce mélange</h4>
          <p>Semer {practice.layout === "mélange" ? "ensemble" : practice.layout === "bandes" ? "en bandes" : "en rangs alternés"} en <strong>{months.join(" ou ")}</strong> selon la fiche. Ajustez la date à votre champ.</p>
          {ler != null && <p><strong>1 ha en mélange ≈ {fmt(ler, 2)} ha en solo</strong> pour produire les mêmes récoltes, selon les références du modèle.</p>}
        </section>
      )}
      {!mix && <p className="hint">Aucun mélange ne passe les contraintes connues de ce champ.</p>}
      <FarmNext saved={!!props.parcel} onSave={props.onSaveField} />
      <details className="parcel-details"><summary>Voir toutes les cultures et les hypothèses</summary><p className="hint">Les marges sont estimées après charges variables et irrigation éventuelle, hors charges fixes.</p><Diagnostic {...props} /></details>
    </div>
  );
}

function FieldConditions(props: ParcelAnalysisProps & { diag: SiteDiagnostic }) {
  const { soil, climate, relief } = props.diag;
  return (
    <div className="decision-sheet">
      <h3>Ce que le champ vous demande</h3>
      <div className="field-readings">
        <section><h4>{soil ? `Sol ${soil.textureClass.toLowerCase()} · pH ${fmt(soil.ph, 1)}` : "Sol à vérifier"}</h4>
          <p>{!soil ? "Une analyse de terre permettra de choisir vos apports et de vérifier si le sol convient à la culture envisagée." : soil.ph < 6 || soil.ph > 7.5 ? "Avant tout apport, confirmez le pH par une analyse de terre et comparez-le aux besoins de la culture prévue." : "Vérifiez les besoins de la culture visée : le pH seul ne dit pas si le champ manque d’éléments nutritifs."}</p></section>
        {climate && <section><h4>{climate.summerDeficitMm > 0 ? `Il manque en moyenne ${fmt(climate.summerDeficitMm)} mm d’eau l’été` : "Pas de déficit d’eau estival en moyenne"}</h4><p>{climate.summerDeficitMm > 0 ? "Si vous semez une culture d’été, comparez sa tolérance au sec. En saison, mesurez l’humidité avant d’irriguer." : "Une année sèche peut s’écarter de cette moyenne. Vérifiez l’humidité du sol avant toute décision d’irrigation."}</p></section>}
        {relief && <section><h4>Pente d’environ {fmt(relief.slopePct, 1)} %</h4><p>Après une forte pluie, regardez où l’eau se concentre. Les rigoles indiquent où un couvert peut aider à retenir la terre.</p></section>}
      </div>
      <details className="parcel-details"><summary>Voir les analyses et les sources</summary><Diagnostic {...props} /></details>
    </div>
  );
}

function FieldWeather({ geometry }: { geometry: ParcelGeometry }) {
  const [lon, lat] = centroidOf(geometry);
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null);
  useEffect(() => {
    let active = true;
    fetchForecast(lon, lat).then(
      (days) => { if (active) setForecast(days); },
      () => { if (active) setForecast([]); },
    );
    return () => { active = false; };
  }, [lon, lat]);
  const label = (day: ForecastDay) => new Date(`${day.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  if (!forecast) return <p className="field-note" role="status">Les prévisions du champ arrivent.</p>;
  if (!forecast.length) return <p className="field-note">Les prévisions sont indisponibles. Consultez votre bulletin local avant une intervention.</p>;
  const frost = forecast.find((day) => day.frost);
  const wettest = forecast.reduce((a, b) => a.rain >= b.rain ? a : b);
  return (
    <div className="decision-sheet">
      <h3>{frost ? "Surveillez le gel" : wettest.rain >= 1 ? "Prévoyez vos passages autour de la pluie" : "Peu de pluie prévue"}</h3>
      <p>{frost ? `Premier gel prévu ${label(frost)} (${fmt(frost.tmin, 1)} °C). Vérifiez la sensibilité de la culture et son stade avant un semis.` : wettest.rain >= 1 ? `Le jour le plus arrosé serait ${label(wettest)}, avec ${fmt(wettest.rain, 1)} mm. Vérifiez que le sol porte avant de passer avec un engin.` : "Avant d’arroser, vérifiez l’humidité à la profondeur des racines : la météo seule ne mesure pas l’eau disponible dans le sol."}</p>
      <div className="weather-strip" aria-label="Prévisions des trois prochains jours">
        {forecast.slice(0, 3).map((day) => <div key={day.date}><strong>{label(day)}</strong><span>{fmt(day.tmin)}° à {fmt(day.tmax)}°</span><span>{fmt(day.rain, 1)} mm de pluie</span></div>)}
      </div>
      <details className="parcel-details"><summary>Voir les 7 jours</summary><dl className="decision-harvest">
        {forecast.map((day) => <div key={day.date}><dt>{label(day)}</dt><dd>{fmt(day.tmin)}° à {fmt(day.tmax)}° · {fmt(day.rain, 1)} mm de pluie · {fmt(day.et0, 1)} mm d’ETP</dd></div>)}
      </dl><p className="hint">Prévisions Open-Meteo. Vérifiez leur mise à jour avant de partir au champ.</p></details>
    </div>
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
          {FIELD_TABS.map(({ id, label, Icon }) => (
            <button key={id} id={`field-tab-${id}`} role="tab" aria-controls="field-tab-panel" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} onClick={(event) => {
              onTab(id);
              event.currentTarget.closest(".inspector")?.querySelector(".inspector-body")?.scrollTo(0, 0);
            }}>
              <span className={`field-tab-icon ${id}`}><Icon size={16} aria-hidden="true" /></span>
              <span>{label}</span>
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
