import { useCallback, useEffect, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import { Calculator, Info, Landmark, Loader2, MapPin, Scale, Search, X } from "lucide-react";
import { buildParcelProfile } from "../Soildata";
import { recommendCrops, type ParcelProfile, type RecommendationResult } from "../Recommendation";
import { downloadReportPdf } from "../ReportPdf";
import { areaHa, centroidOf } from "./lib/geo";
import { geocode, type GeocodeResult } from "./lib/data/geocode";
import type { RpgFeature } from "./lib/data/rpg";
import SearchMap, { type MapTarget } from "./components/SearchMap";
import ParcelCard, { ParcelSummaryCard } from "./components/ParcelCard";
import RecommendationCard from "./components/RecommendationCard";
import Plan3DCard from "./components/Plan3DCard";
import AidesCard from "./components/AidesCard";
import ComparatorCard from "./components/ComparatorCard";
import SubsidiesCard from "./components/SubsidiesCard";
import SavedParcelsCard, { toSavedParcel, type SavedParcel } from "./components/SavedParcelsCard";
import { recommendationKey, type UnifiedRecommendation } from "./lib/plan3d";
import terraLogo from "./assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "./assets/logos/by-la-linea-logo.svg";

type LeftPanel = "info" | "reco" | "compare" | "subsidies";

const SAVED_STORAGE_KEY = "terra:saved-parcels:v1";

function loadSavedParcels(): SavedParcel[] {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedParcel[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [target, setTarget] = useState<MapTarget | null>(null);

  // État parcelle sélectionnée + Soildata + Recommandations
  const [selectedParcel, setSelectedParcel] = useState<RpgFeature | null>(null);
  const [profile, setProfile] = useState<ParcelProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [pendingSources, setPendingSources] = useState<string[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [strips, setStrips] = useState<FeatureCollection | null>(null);
  const [planChoice, setPlanChoice] = useState<UnifiedRecommendation | null>(null);
  const handleStripsChange = useCallback((fc: FeatureCollection | null) => setStrips(fc), []);
  const [activePanel, setActivePanel] = useState<LeftPanel>("info");

  // Parcelles sauvegardées (localStorage)
  const [savedParcels, setSavedParcels] = useState<SavedParcel[]>(loadSavedParcels);

  const searchStageRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const profilePromiseRef = useRef<{ id: string; promise: Promise<ParcelProfile> } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedParcels));
    } catch {
      /* stockage plein : on ignore */
    }
  }, [savedParcels]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await geocode(trimmed);
        if (!cancelled) {
          setSuggestions(res);
          setError(null);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  // Scroll auto à la recherche de lieu
  useEffect(() => {
    if (!target) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        searchStageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [target]);

  function selectResult(res: GeocodeResult) {
    setQuery(res.label);
    setDropdownOpen(false);
    setError(null);
    setTarget({
      label: res.label,
      context: res.context,
      lon: res.lon,
      lat: res.lat,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    if (suggestions.length > 0) {
      selectResult(suggestions[0]);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await geocode(trimmed);
      if (res.length > 0) {
        selectResult(res[0]);
      } else {
        setError("Aucun lieu trouvé pour cette recherche.");
      }
    } catch {
      setError("Impossible de contacter le service de recherche.");
    } finally {
      setLoading(false);
    }
  }

  function handleSelectParcel(parcel: RpgFeature) {
    // Re-cliquer la parcelle déjà sélectionnée (double-clic pour zoomer…) garde le calcul en cours
    if (selectedParcel && String(selectedParcel.properties.id_parcel) === String(parcel.properties.id_parcel)) return;
    setSelectedParcel(parcel);
    setProfile(null);
    setCalculating(false);
    setRecommendation(null);
    setPlanChoice(null);
    setStrips(null);
    setActivePanel("info");
    profilePromiseRef.current = null;
    void ensureProfile(parcel);
  }

  function ensureProfile(parcel: RpgFeature): Promise<ParcelProfile> {
    const id = String(parcel.properties.id_parcel);
    if (profilePromiseRef.current && profilePromiseRef.current.id === id) {
      return profilePromiseRef.current.promise;
    }

    const [lon, lat] = centroidOf(parcel.geometry);
    const ha =
      parcel.properties.surf_parc > 0
        ? parcel.properties.surf_parc
        : areaHa(parcel.geometry);

    setProfileLoading(true);
    setPendingSources(["soil", "climate", "relief", "history"]);

    const promise = buildParcelProfile(
      {
        id_parc: id,
        lat,
        lon,
        geometry: parcel.geometry,
        surface_ha: ha,
        culture: parcel.properties.code_cultu,
        gc_rpg: parcel.properties.code_group,
        source: parcel.properties.source ?? null,
      },
      (partial, pending) => {
        if (profilePromiseRef.current?.id !== id) return;
        setProfile(partial);
        setPendingSources(pending);
      },
    ).then((full) => {
      if (profilePromiseRef.current?.id === id) {
        setProfile(full);
        setPendingSources([]);
        setProfileLoading(false);
      }
      return full;
    });

    profilePromiseRef.current = { id, promise };
    return promise;
  }

  async function openLeftPanel(panel: LeftPanel) {
    setActivePanel(panel);
    if (!selectedParcel) return;

    if ((panel === "reco" || panel === "compare") && !recommendation) {
      setCalculating(true);
      try {
        const fullProfile = await ensureProfile(selectedParcel);
        const res = recommendCrops(fullProfile);
        setRecommendation(res);
      } finally {
        setCalculating(false);
      }
    }
  }

  function handleSaveCurrent() {
    if (!selectedParcel) return;
    const item = toSavedParcel(selectedParcel);
    setSavedParcels((prev) =>
      prev.some((p) => p.id === item.id) ? prev : [item, ...prev],
    );
  }

  function handleSelectSaved(item: SavedParcel) {
    setTarget({
      label: item.label,
      context: `${item.surfaceHa.toFixed(2)} ha · ID ${item.id}`,
      lon: item.lon,
      lat: item.lat,
    });
    handleSelectParcel(item.feature);
  }

  function handleRemoveSaved(id: string) {
    setSavedParcels((prev) => prev.filter((p) => p.id !== id));
  }

  const parcelHa = selectedParcel
    ? selectedParcel.properties.surf_parc > 0
      ? selectedParcel.properties.surf_parc
      : areaHa(selectedParcel.geometry)
    : 0;
  const parcelCoords = selectedParcel ? centroidOf(selectedParcel.geometry) : null;

  return (
    <>
      <header className="site-header">
        <img src={terraLogo} alt="Terra" className="header-logo header-logo-terra" />
        <img src={byLaLineaLogo} alt="by La Linea" className="header-logo header-logo-linea" />
      </header>

      <div className={`page-flow ${target ? "has-map" : ""}`}>
        <div className="search-stage" ref={searchStageRef}>
          <div className="search-wrap" ref={searchBoxRef}>
            <form className="search-bar" role="search" onSubmit={handleSubmit}>
              {loading ? (
                <Loader2 className="search-icon spin" size={18} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Search className="search-icon" size={18} strokeWidth={2} aria-hidden="true" />
              )}
              <input
                type="text"
                className="search-input"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Rechercher une commune, une adresse ou des coordonnées…"
                aria-label="Rechercher une commune, une adresse ou des coordonnées"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                    setError(null);
                  }}
                  aria-label="Effacer la recherche"
                >
                  <X size={16} strokeWidth={2} />
                </button>
              )}
            </form>

            {dropdownOpen && suggestions.length > 0 && (
              <ul className="search-dropdown" role="listbox">
                {suggestions.map((item, i) => (
                  <li key={`${item.lon}-${item.lat}-${i}`}>
                    <button
                      type="button"
                      className="search-option"
                      onClick={() => selectResult(item)}
                    >
                      <MapPin size={15} className="option-icon" aria-hidden="true" />
                      <span className="option-text">
                        <strong>{item.label}</strong>
                        {item.context && <small>{item.context}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {error && <p className="search-error">{error}</p>}
          </div>

          {target && (
            <div className="split-layout">
              {/* PARTIE GAUCHE : Menu collé à gauche + bloc actif qui remplace le précédent */}
              <div className="split-left">
                <aside className="left-rail" aria-label="Actions sur la parcelle">
                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "info" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("info")}
                    disabled={!selectedParcel}
                  >
                    <Info size={16} />
                    <span>Informations</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "reco" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("reco")}
                    disabled={!selectedParcel || calculating}
                  >
                    {calculating && activePanel === "reco" ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Calculator size={16} />
                    )}
                    <span>Prédictions</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "compare" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("compare")}
                    disabled={!selectedParcel || calculating}
                  >
                    {calculating && activePanel === "compare" ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Scale size={16} />
                    )}
                    <span>Comparatif</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "subsidies" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("subsidies")}
                    disabled={!selectedParcel}
                  >
                    <Landmark size={16} />
                    <span>Aides</span>
                  </button>
                </aside>

                <div className="left-content">
                  {!selectedParcel ? (
                    <section className="block-card empty-left-card">
                      <p>
                        Cliquez sur une parcelle sur la carte à droite pour afficher ses informations, ses prédictions mixtes, le comparatif ou les aides.
                      </p>
                    </section>
                  ) : activePanel === "info" ? (
                    <ParcelCard
                      parcel={selectedParcel}
                      profile={profile}
                      profileLoading={profileLoading}
                      pendingSources={pendingSources}
                    />
                  ) : activePanel === "reco" ? (
                    recommendation ? (
                      <>
                      <RecommendationCard
                        result={recommendation}
                        onSelect={(assoc) => setPlanChoice({ kind: "mixte", score: assoc.score, item: assoc })}
                        onDownloadPdf={
                          profile
                            ? () =>
                                downloadReportPdf({
                                  profile,
                                  recommendations: recommendation,
                                  geometry: selectedParcel.geometry,
                                })
                            : undefined
                        }
                      />
                      {planChoice && (
                        <Plan3DCard
                          key={`${selectedParcel.properties.id_parcel}-${recommendationKey(planChoice)}`}
                          geometry={selectedParcel.geometry}
                          parcelHa={parcelHa}
                          slopePct={profile?.relief_and_environment.slope_pct ?? null}
                          aspectDeg={profile?.relief_and_environment.aspect_deg ?? null}
                          choice={planChoice}
                          onStripsChange={handleStripsChange}
                        />
                      )}
                      </>
                    ) : (
                      <section className="block-card empty-left-card">
                        <Loader2 size={18} className="spin" />
                        <span>Calcul des prédictions mixtes…</span>
                      </section>
                    )
                  ) : activePanel === "compare" ? (
                    recommendation ? (
                      <ComparatorCard result={recommendation} surfaceHa={parcelHa} />
                    ) : (
                      <section className="block-card empty-left-card">
                        <Loader2 size={18} className="spin" />
                        <span>Préparation du comparatif…</span>
                      </section>
                    )
                  ) : (
                    <>
                      {planChoice?.kind === "mixte" && (
                        <AidesCard
                          key={`${selectedParcel.properties.id_parcel}-${planChoice.item.id}`}
                          assoc={planChoice.item}
                          parcelHa={parcelHa}
                        />
                      )}
                      {parcelCoords && (
                        <SubsidiesCard
                          lat={parcelCoords[1]}
                          lon={parcelCoords[0]}
                          surfaceHa={parcelHa}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* PARTIE DROITE : Map en haut + résumé sobre en dessous + parcelles sauvegardées */}
              <div className="split-right">
                <section className="map-section" aria-label="Carte des parcelles">
                  <SearchMap target={target} onSelectParcel={handleSelectParcel} strips={planChoice ? strips : null} />
                </section>

                {selectedParcel && <ParcelSummaryCard parcel={selectedParcel} />}

                <SavedParcelsCard
                  saved={savedParcels}
                  currentParcel={selectedParcel}
                  onSaveCurrent={handleSaveCurrent}
                  onSelectSaved={handleSelectSaved}
                  onRemoveSaved={handleRemoveSaved}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
