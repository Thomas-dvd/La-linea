import { useCallback, useEffect, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import { Calculator, Landmark, Loader2, MapPin, Scale, Search, X } from "lucide-react";
import { buildParcelProfile } from "../Soildata";
import { recommendCrops, type ParcelProfile, type RecommendationResult } from "../Recommendation";
import { downloadReportPdf } from "../ReportPdf";
import { areaHa, centroidOf } from "./lib/geo";
import { geocode, type GeocodeResult } from "./lib/data/geocode";
import type { RpgFeature } from "./lib/data/rpg";
import SearchMap, { type MapTarget } from "./components/SearchMap";
import ParcelCard from "./components/ParcelCard";
import RecommendationCard from "./components/RecommendationCard";
import Plan3DCard from "./components/Plan3DCard";
import AidesCard from "./components/AidesCard";
import ComparatorCard from "./components/ComparatorCard";
import SubsidiesCard from "./components/SubsidiesCard";
import { recommendationKey, type UnifiedRecommendation } from "./lib/plan3d";
import terraLogo from "./assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "./assets/logos/by-la-linea-logo.svg";

export default function App() {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [target, setTarget] = useState<MapTarget | null>(null);

  // État parcelle sélectionnée + Soildata + Recommandations + Comparatif
  const [selectedParcel, setSelectedParcel] = useState<RpgFeature | null>(null);
  const [profile, setProfile] = useState<ParcelProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [pendingSources, setPendingSources] = useState<string[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [strips, setStrips] = useState<FeatureCollection | null>(null);
  const [planChoice, setPlanChoice] = useState<UnifiedRecommendation | null>(null);
  const handleStripsChange = useCallback((fc: FeatureCollection | null) => setStrips(fc), []);
  const [comparatorOpen, setComparatorOpen] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [subsidiesOpen, setSubsidiesOpen] = useState(false);

  const searchStageRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const recoRef = useRef<HTMLDivElement | null>(null);
  const compRef = useRef<HTMLDivElement | null>(null);
  const subsidiesRef = useRef<HTMLDivElement | null>(null);
  const profilePromiseRef = useRef<{ id: string; promise: Promise<ParcelProfile> } | null>(null);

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

  // Scroll auto uniquement à la recherche de lieu (pas au clic parcelle)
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

  // Scroll auto vers le bloc Prédictions & Recommandations (cache le bouton "Faire le calcul")
  useEffect(() => {
    if (!recommendation || comparatorOpen) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        recoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [recommendation, comparatorOpen]);

  // Scroll auto vers le comparatif à son ouverture
  useEffect(() => {
    if (!comparatorOpen || !recommendation) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        compRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [comparatorOpen, recommendation]);

  // Scroll auto vers les aides à leur ouverture
  useEffect(() => {
    if (!subsidiesOpen) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        subsidiesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [subsidiesOpen]);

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
    setComparatorOpen(false);
    setComparing(false);
    setSubsidiesOpen(false);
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

  async function handleCalculate() {
    if (!selectedParcel) return;
    setCalculating(true);
    try {
      const fullProfile = await ensureProfile(selectedParcel);
      const res = recommendCrops(fullProfile);
      setRecommendation(res);
    } finally {
      setCalculating(false);
    }
  }

  async function handleCompare() {
    if (!selectedParcel) return;
    setComparing(true);
    try {
      if (!recommendation) {
        const fullProfile = await ensureProfile(selectedParcel);
        const res = recommendCrops(fullProfile);
        setRecommendation(res);
      }
      setComparatorOpen(true);
    } finally {
      setComparing(false);
    }
  }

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
          <div className={`workspace-row ${selectedParcel ? "has-parcel" : ""}`}>
            <section className="map-section" aria-label="Carte des parcelles">
              <SearchMap target={target} onSelectParcel={handleSelectParcel} strips={strips} />
            </section>

            {selectedParcel && (
              <ParcelCard
                parcel={selectedParcel}
                profile={profile}
                profileLoading={profileLoading}
                pendingSources={pendingSources}
              />
            )}
          </div>
        )}

        {selectedParcel && (
          <div className="calculate-row">
            <button
              type="button"
              className="btn-primary"
              onClick={handleCalculate}
              disabled={calculating || comparing}
            >
              {calculating ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <Calculator size={15} />
              )}
              <span>{calculating ? "Calcul…" : "Faire le calcul"}</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              onClick={handleCompare}
              disabled={calculating || comparing}
            >
              {comparing ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <Scale size={15} />
              )}
              <span>{comparing ? "Préparation…" : "Faire un comparatif"}</span>
            </button>

            <button
              type="button"
              className={`btn-secondary ${subsidiesOpen ? "is-active" : ""}`}
              onClick={() => setSubsidiesOpen((v) => !v)}
            >
              <Landmark size={15} />
              <span>Aides & Subventions</span>
            </button>
          </div>
        )}

        {recommendation && (
          <div ref={recoRef} className="reco-anchor">
            <RecommendationCard
              result={recommendation}
              onSelect={(assoc) => setPlanChoice({ kind: "mixte", score: assoc.score, item: assoc })}
              onDownloadPdf={
                profile
                  ? () =>
                      downloadReportPdf({
                        profile,
                        recommendations: recommendation,
                        geometry: selectedParcel?.geometry,
                      })
                  : undefined
              }
            />
          </div>
        )}

        {selectedParcel && planChoice && (
          <Plan3DCard
            key={`${selectedParcel.properties.id_parcel}-${recommendationKey(planChoice)}`}
            geometry={selectedParcel.geometry}
            parcelHa={
              selectedParcel.properties.surf_parc > 0
                ? selectedParcel.properties.surf_parc
                : areaHa(selectedParcel.geometry)
            }
            slopePct={profile?.relief_and_environment.slope_pct ?? null}
            aspectDeg={profile?.relief_and_environment.aspect_deg ?? null}
            choice={planChoice}
            onStripsChange={handleStripsChange}
          />
        )}

        {selectedParcel && planChoice?.kind === "mixte" && (
          <AidesCard
            key={String(selectedParcel.properties.id_parcel)}
            assoc={planChoice.item}
            parcelHa={
              selectedParcel.properties.surf_parc > 0
                ? selectedParcel.properties.surf_parc
                : areaHa(selectedParcel.geometry)
            }
          />
        )}

        {comparatorOpen && recommendation && selectedParcel && (
          <div ref={compRef} className="reco-anchor">
            <ComparatorCard
              result={recommendation}
              surfaceHa={
                selectedParcel.properties.surf_parc > 0
                  ? selectedParcel.properties.surf_parc
                  : areaHa(selectedParcel.geometry)
              }
            />
          </div>
        )}

        {subsidiesOpen && selectedParcel && (() => {
          const [lon, lat] = centroidOf(selectedParcel.geometry);
          const ha =
            selectedParcel.properties.surf_parc > 0
              ? selectedParcel.properties.surf_parc
              : areaHa(selectedParcel.geometry);
          return (
            <div ref={subsidiesRef} className="reco-anchor">
              <SubsidiesCard
                lat={lat}
                lon={lon}
                surfaceHa={ha}
                onClose={() => setSubsidiesOpen(false)}
              />
            </div>
          );
        })()}
      </div>
    </div>
    </>
  );
}
