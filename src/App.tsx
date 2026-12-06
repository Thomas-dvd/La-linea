import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import {
  BookOpen,
  Calculator,
  FileDown,
  Info,
  Loader2,
  MapPin,
  Repeat,
  Scale,
  Search,
  ThermometerSun,
  Wrench,
  X,
} from "lucide-react";
import { buildParcelProfile } from "../Soildata";
import { recommendCrops, type ParcelProfile, type RecommendationResult } from "../Recommendation";
import { buildReportPdf } from "../ReportPdf";
import { addDecisionPage } from "./lib/decisionPdf";
import { areaHa, centroidOf } from "./lib/geo";
import { geocode, type GeocodeResult } from "./lib/data/geocode";
import { detectParcelRegion } from "./lib/data/subsidies";
import type { RpgFeature } from "./lib/data/rpg";
import type { ParcelGeometry } from "./lib/types";
import SearchMap, { type MapTarget } from "./components/SearchMap";
import ParcelCard, { ParcelSummaryCard } from "./components/ParcelCard";
import RecommendationCard from "./components/RecommendationCard";
import Plan3DCard from "./components/Plan3DCard";
import AidesCard from "./components/AidesCard";
import ComparatorCard from "./components/ComparatorCard";
import SubsidiesCard from "./components/SubsidiesCard";
import SavedParcelsCard, { toSavedParcel, type SavedParcel } from "./components/SavedParcelsCard";
import RotationPlannerCard from "./components/RotationPlannerCard";
import ItineraryCard from "./components/ItineraryCard";
import SyntheseCard from "./components/SyntheseCard";
import ExploitationCard from "./components/ExploitationCard";
import ClimateProjectionCard from "./components/ClimateProjectionCard";
import DocumentationCard from "./components/DocumentationCard";
import Assistant from "./components/Assistant";
import { assistantDossier } from "./lib/assistantDossier";
import { DOC_SECTIONS } from "./lib/docSections";
import { buildPlan, planSpec, recommendationKey, type UnifiedRecommendation } from "./lib/plan3d";
import terraLogo from "./assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "./assets/logos/by-la-linea-logo.svg";

type LeftPanel =
  | "info"
  | "reco"
  | "rotation"
  | "itinerary"
  | "climate"
  | "compare"
  | "subsidies"
  | "synthese"
  | "exploitation"
  | "doc";

const SAVED_STORAGE_KEY = "terra:saved-parcels:v1";

function loadSavedParcels(): SavedParcel[] {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedParcel[]) : [];
  } catch {
    return [];
  }
}

function combineParcels(parcels: RpgFeature[]): RpgFeature | null {
  if (parcels.length === 0) return null;
  if (parcels.length === 1) return parcels[0];

  const coords: GeoJSON.Polygon["coordinates"][] = [];
  let totalHa = 0;
  for (const p of parcels) {
    const ha = p.properties.surf_parc > 0 ? p.properties.surf_parc : areaHa(p.geometry);
    totalHa += ha;
    if (p.geometry.type === "Polygon") {
      coords.push(p.geometry.coordinates);
    } else if (p.geometry.type === "MultiPolygon") {
      coords.push(...p.geometry.coordinates);
    }
  }

  const geometry: ParcelGeometry = {
    type: "MultiPolygon",
    coordinates: coords,
  };

  return {
    type: "Feature",
    geometry,
    properties: {
      id_parcel: parcels.map((p) => p.properties.id_parcel).join("+"),
      surf_parc: Math.round(totalHa * 100) / 100,
      code_cultu: parcels[0].properties.code_cultu,
      code_group: parcels[0].properties.code_group,
      source: `Îlot de ${parcels.length} parcelles`,
    },
  };
}

const DEFAULT_TARGET: MapTarget = {
  label: "France",
  context: "",
  lon: 2.2137,
  lat: 46.2276,
  zoom: 5.5,
  hideMarker: true,
};

export default function App() {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [target, setTarget] = useState<MapTarget>(DEFAULT_TARGET);

  // Sélection de parcelle + tracé manuel
  const [selectedParcels, setSelectedParcels] = useState<RpgFeature[]>([]);

  const activeParcel = useMemo(() => combineParcels(selectedParcels), [selectedParcels]);

  const [profile, setProfile] = useState<ParcelProfile | null>(null);
  const [baseProfile, setBaseProfile] = useState<ParcelProfile | null>(null);
  const [isProfileEdited, setIsProfileEdited] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [pendingSources, setPendingSources] = useState<string[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [strips, setStrips] = useState<FeatureCollection | null>(null);
  const [planChoice, setPlanChoice] = useState<UnifiedRecommendation | null>(null);
  const handleStripsChange = useCallback((fc: FeatureCollection | null) => setStrips(fc), []);

  // Dès que les prédictions sont prêtes, l'association n°1 est retenue (et dessinée sur la carte) ;
  // après un recalcul, l'association choisie est conservée si elle est toujours proposée.
  useEffect(() => {
    if (!recommendation) return;
    const top = recommendation.top_associations;
    if (!top.length) return;
    setPlanChoice((prev) => {
      const kept = prev?.kind === "mixte" ? top.find((a) => a.id === prev.item.id) : undefined;
      const item = kept ?? top[0];
      return { kind: "mixte", score: item.score, item };
    });
  }, [recommendation]);
  const [activePanel, setActivePanel] = useState<LeftPanel>("info");
  const [ecoMenuOpen, setEcoMenuOpen] = useState(false);
  const [climateMenuOpen, setClimateMenuOpen] = useState(false);
  const [docMenuOpen, setDocMenuOpen] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string>(DOC_SECTIONS[0]?.id ?? "sec-1");

  // Parcelles sauvegardées (localStorage)
  const [savedParcels, setSavedParcels] = useState<SavedParcel[]>(loadSavedParcels);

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

  function applySelection(nextList: RpgFeature[]) {
    setSelectedParcels(nextList);
    setProfile(null);
    setBaseProfile(null);
    setIsProfileEdited(false);
    setCalculating(false);
    setRecommendation(null);
    setPlanChoice(null);
    setStrips(null);
    setActivePanel("info");
    profilePromiseRef.current = null;

    const combined = combineParcels(nextList);
    if (combined) {
      void ensureProfile(combined);
    }
  }

  function handleSelectParcel(parcel: RpgFeature) {
    // Re-cliquer la parcelle déjà sélectionnée (double-clic pour zoomer…) garde le calcul en cours
    const id = String(parcel.properties.id_parcel);
    if (selectedParcels.length === 1 && String(selectedParcels[0].properties.id_parcel) === id) return;
    applySelection([parcel]);
  }

  function handleCreateCustomParcel(parcel: RpgFeature) {
    applySelection([parcel]);
  }

  function handleRemoveParcel(id: string) {
    applySelection(selectedParcels.filter((p) => String(p.properties.id_parcel) !== id));
  }

  function handleClearParcels() {
    applySelection([]);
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
        setBaseProfile(full);
        setProfile(full);
        setIsProfileEdited(false);
        setPendingSources([]);
        setProfileLoading(false);
      }
      return full;
    });

    profilePromiseRef.current = { id, promise };
    return promise;
  }

  function handleUpdateProfile(updated: ParcelProfile) {
    setProfile(updated);
    setIsProfileEdited(true);
    if (recommendation) {
      setRecommendation(recommendCrops(updated));
    }
  }

  function handleResetProfile() {
    if (!baseProfile) return;
    setProfile(baseProfile);
    setIsProfileEdited(false);
    if (recommendation) {
      setRecommendation(recommendCrops(baseProfile));
    }
  }

  async function openLeftPanel(panel: LeftPanel) {
    setActivePanel(panel);
    if (panel !== "doc") setDocMenuOpen(false);
    if (panel !== "climate" && panel !== "synthese") setClimateMenuOpen(false);
    if (panel !== "compare" && panel !== "subsidies" && panel !== "exploitation") {
      setEcoMenuOpen(false);
    }
    if (!activeParcel) return;

    if (
      (panel === "reco" ||
        panel === "rotation" ||
        panel === "itinerary" ||
        panel === "climate" ||
        panel === "compare" ||
        panel === "synthese" ||
        panel === "exploitation" ||
        panel === "subsidies") &&
      !recommendation
    ) {
      setCalculating(true);
      try {
        const activeProfile =
          isProfileEdited && profile ? profile : await ensureProfile(activeParcel);
        const res = recommendCrops(activeProfile);
        setRecommendation(res);
      } finally {
        setCalculating(false);
      }
    }
  }

  async function handleExportPdf() {
    if (!activeParcel) return;
    setExportingPdf(true);
    try {
      const [lon, lat] = centroidOf(activeParcel.geometry);
      const [activeProfile, detectedRegion] = await Promise.all([
        isProfileEdited && profile ? Promise.resolve(profile) : ensureProfile(activeParcel),
        detectParcelRegion(lat, lon).catch(() => null),
      ]);
      const recs = recommendation ?? recommendCrops(activeProfile);
      if (!recommendation) setRecommendation(recs);
      const doc = buildReportPdf({
        profile: activeProfile,
        recommendations: recs,
        geometry: activeParcel.geometry,
        surfaceHa: parcelHa,
        detectedRegion,
      });
      // Page « Votre décision » en tête : l'association retenue, comme dans l'onglet Synthèse
      const assoc = planChoice?.kind === "mixte" ? planChoice.item : recs.top_associations[0];
      if (assoc) {
        addDecisionPage(doc, {
          assoc,
          profile: activeProfile,
          parcelHa,
          plan: planChoice?.kind === "mixte" && planChoice.item.id === assoc.id ? defaultStrips : null,
          terresArablesHa: Math.max(savedHa, parcelHa),
          lieu: detectedRegion
            ? `${detectedRegion.commune ? `${detectedRegion.commune} (${detectedRegion.departmentCode}) - ` : ""}${detectedRegion.regionName}`
            : null,
        });
      }
      const safeId = (activeProfile.parcel.id_parc ?? "parcelle").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48);
      doc.save(`rapport_terra_${safeId}.pdf`);
    } catch (err) {
      console.error("Erreur lors de l'export PDF :", err);
    } finally {
      setExportingPdf(false);
    }
  }

  function handleSaveCurrent() {
    if (!activeParcel) return;
    const item = toSavedParcel(activeParcel);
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
    applySelection([item.feature]);
  }

  function handleRemoveSaved(id: string) {
    setSavedParcels((prev) => prev.filter((p) => p.id !== id));
  }

  const parcelHa = activeParcel
    ? activeParcel.properties.surf_parc > 0
      ? activeParcel.properties.surf_parc
      : areaHa(activeParcel.geometry)
    : 0;
  const parcelCoords = activeParcel ? centroidOf(activeParcel.geometry) : null;
  const dataReady = Boolean(activeParcel && profile && !profileLoading);
  const needsReco =
    activePanel === "reco" ||
    activePanel === "rotation" ||
    activePanel === "itinerary" ||
    activePanel === "climate" ||
    activePanel === "compare" ||
    activePanel === "synthese" ||
    activePanel === "exploitation";

  // Association retenue : celle choisie dans les prédictions, sinon la n°1
  const chosenAssoc =
    planChoice?.kind === "mixte" ? planChoice.item : (recommendation?.top_associations[0] ?? null);
  const savedHa = savedParcels.reduce((s, p) => s + p.surfaceHa, 0);

  // Plan dessiné sur la carte : celui réglé dans l'onglet Prédictions, sinon le plan par défaut
  // de l'association retenue (bandes perpendiculaires à la pente au-delà de 2 %)
  const defaultStrips = useMemo(() => {
    if (!planChoice || !activeParcel) return null;
    const aspect = profile?.relief_and_environment.aspect_deg ?? null;
    const slope = profile?.relief_and_environment.slope_pct ?? 0;
    const bearing = aspect != null && slope > 2 ? (aspect + 90) % 180 : 0;
    return buildPlan(activeParcel.geometry, planSpec(planChoice), {}, bearing);
  }, [planChoice, activeParcel, profile]);
  const mapStrips: FeatureCollection | null = planChoice
    ? activePanel === "reco" && strips
      ? strips
      : defaultStrips
    : null;

  // Dossier transmis à l'assistant : tous les calculs TERRA de la parcelle affichée
  const getDossier = useCallback(
    () =>
      activeParcel
        ? assistantDossier({
            parcel: activeParcel,
            parcelHa,
            profile,
            recommendation,
            chosenId: chosenAssoc?.id ?? null,
            terresArablesHa: Math.max(savedHa, parcelHa),
          })
        : null,
    [activeParcel, parcelHa, profile, recommendation, chosenAssoc, savedHa],
  );
  const assistantSujet = activeParcel
    ? `${chosenAssoc ? chosenAssoc.name + " · " : ""}${parcelHa.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha`
    : null;

  return (
    <>
      <header className="site-header">
        <img src={terraLogo} alt="Terra" className="header-logo header-logo-terra" />
        <a
          href="https://vca.euratechnologies.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="header-logo-link"
          title="Vibe Coding Arena II — EuraTechnologies Lille"
          aria-label="Vibe Coding Arena II — EuraTechnologies Lille"
        >
          <img src={byLaLineaLogo} alt="by La Linea" className="header-logo header-logo-linea" />
        </a>
      </header>

      <div className="page-flow">
        <div className="split-layout">
          {/* PARTIE GAUCHE : Menu collé à gauche + bloc actif qui remplace le précédent */}
          <div className="split-left">
                <aside className="left-rail" aria-label="Actions sur la parcelle">
                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "info" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("info")}
                    disabled={!activeParcel}
                  >
                    <Info size={16} />
                    <span>Informations</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "reco" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("reco")}
                    disabled={!dataReady || calculating}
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
                    className={`rail-btn ${activePanel === "rotation" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("rotation")}
                    disabled={!dataReady || calculating}
                  >
                    {calculating && activePanel === "rotation" ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Repeat size={16} />
                    )}
                    <span>Rotation</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "itinerary" ? "is-active" : ""}`}
                    onClick={() => void openLeftPanel("itinerary")}
                    disabled={!dataReady || calculating}
                  >
                    {calculating && activePanel === "itinerary" ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Wrench size={16} />
                    )}
                    <span>Itinéraire</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn ${
                      activePanel === "compare" || activePanel === "subsidies" || activePanel === "exploitation"
                        ? "is-active"
                        : ""
                    }`}
                    onClick={() => {
                      if (
                        activePanel === "compare" ||
                        activePanel === "subsidies" ||
                        activePanel === "exploitation"
                      ) {
                        setEcoMenuOpen((v) => !v);
                      } else {
                        setEcoMenuOpen(true);
                        void openLeftPanel(dataReady ? "compare" : "exploitation");
                      }
                    }}
                    disabled={!activeParcel || calculating}
                    aria-expanded={ecoMenuOpen}
                  >
                    {calculating &&
                    (activePanel === "compare" || activePanel === "subsidies" || activePanel === "exploitation") ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Scale size={16} />
                    )}
                    <span>Économie</span>
                  </button>

                  {ecoMenuOpen && (
                    <nav className="rail-submenu" aria-label="Sous-sections Économie">
                      <button
                        type="button"
                        className={`rail-subbtn ${activePanel === "compare" ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel("compare")}
                        disabled={!dataReady || calculating}
                      >
                        Comparatif
                      </button>
                      <button
                        type="button"
                        className={`rail-subbtn ${activePanel === "subsidies" ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel("subsidies")}
                        disabled={!dataReady}
                      >
                        Aides
                      </button>
                      <button
                        type="button"
                        className={`rail-subbtn ${activePanel === "exploitation" ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel("exploitation")}
                        disabled={!activeParcel || calculating}
                      >
                        Exploitation
                      </button>
                    </nav>
                  )}

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "synthese" || activePanel === "climate" ? "is-active" : ""}`}
                    onClick={() => {
                      if (activePanel === "synthese" || activePanel === "climate") {
                        setClimateMenuOpen((v) => !v);
                      } else {
                        setClimateMenuOpen(true);
                        void openLeftPanel("synthese");
                      }
                    }}
                    disabled={!activeParcel || calculating}
                    aria-expanded={climateMenuOpen}
                  >
                    {calculating && (activePanel === "synthese" || activePanel === "climate") ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <ThermometerSun size={16} />
                    )}
                    <span>Climat</span>
                  </button>

                  {climateMenuOpen && (
                    <nav className="rail-submenu" aria-label="Sous-sections Climat">
                      <button
                        type="button"
                        className={`rail-subbtn ${activePanel === "synthese" ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel("synthese")}
                        disabled={!activeParcel || calculating}
                      >
                        Sécheresse
                      </button>
                      <button
                        type="button"
                        className={`rail-subbtn ${activePanel === "climate" ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel("climate")}
                        disabled={!dataReady || calculating}
                      >
                        Climat 2050
                      </button>
                    </nav>
                  )}

                  <button
                    type="button"
                    className={`rail-btn ${activePanel === "doc" ? "is-active" : ""}`}
                    onClick={() => {
                      setClimateMenuOpen(false);
                      setEcoMenuOpen(false);
                      if (activePanel === "doc") {
                        setDocMenuOpen((v) => !v);
                      } else {
                        setActivePanel("doc");
                        setDocMenuOpen(true);
                      }
                    }}
                    aria-expanded={docMenuOpen}
                  >
                    <BookOpen size={16} />
                    <span>Documentation</span>
                  </button>

                  {docMenuOpen && (
                    <nav className="rail-submenu" aria-label="Sections de la documentation">
                      {DOC_SECTIONS.map((sec) => {
                        const isSecActive = activePanel === "doc" && activeDocId === sec.id;
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            className={`rail-subbtn ${isSecActive ? "is-active" : ""}`}
                            onClick={() => {
                              setActiveDocId(sec.id);
                              setActivePanel("doc");
                            }}
                          >
                            {sec.shortLabel}
                          </button>
                        );
                      })}
                    </nav>
                  )}
                </aside>

                <div className="left-content">
                  {activePanel === "doc" ? (
                    <DocumentationCard
                      section={
                        DOC_SECTIONS.find((s) => s.id === activeDocId) ?? DOC_SECTIONS[0]
                      }
                    />
                  ) : !activeParcel ? (
                    <section className="block-card empty-left-card">
                      <p>
                        Cliquez sur une parcelle sur la carte à droite (ou utilisez <strong>Tracer</strong> / <strong>Multi</strong>) pour afficher ses informations, ses prédictions mixtes, la rotation 3–5 ans, l'itinéraire technique, le comparatif ou les aides.
                      </p>
                    </section>
                  ) : activePanel === "info" ? (
                    <ParcelCard
                      parcel={activeParcel}
                      profile={profile}
                      profileLoading={profileLoading}
                      pendingSources={pendingSources}
                      onUpdateProfile={handleUpdateProfile}
                      onResetProfile={handleResetProfile}
                      isEdited={isProfileEdited}
                    />
                  ) : needsReco && (!recommendation || !profile) ? (
                    <section className="block-card empty-left-card">
                      <Loader2 size={18} className="spin" />
                      <span>Calcul agronomique en cours…</span>
                    </section>
                  ) : activePanel === "reco" && recommendation ? (
                    <>
                      <RecommendationCard
                        result={recommendation}
                        onSelect={(assoc) => setPlanChoice({ kind: "mixte", score: assoc.score, item: assoc })}
                      />
                      {planChoice && (
                        <Plan3DCard
                          key={`${activeParcel.properties.id_parcel}-${recommendationKey(planChoice)}`}
                          geometry={activeParcel.geometry}
                          parcelHa={parcelHa}
                          slopePct={profile?.relief_and_environment.slope_pct ?? null}
                          aspectDeg={profile?.relief_and_environment.aspect_deg ?? null}
                          choice={planChoice}
                          onStripsChange={handleStripsChange}
                        />
                      )}
                    </>
                  ) : activePanel === "synthese" && recommendation && chosenAssoc ? (
                    <SyntheseCard
                      key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                      assoc={chosenAssoc}
                      profile={profile}
                      parcelHa={parcelHa}
                    />
                  ) : activePanel === "exploitation" && recommendation && chosenAssoc ? (
                    <ExploitationCard
                      key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                      assoc={chosenAssoc}
                      parcelHa={parcelHa}
                      savedHa={savedHa}
                      profile={profile}
                    />
                  ) : activePanel === "rotation" && recommendation && profile ? (
                    <RotationPlannerCard profile={profile} result={recommendation} />
                  ) : activePanel === "itinerary" && recommendation ? (
                    <ItineraryCard profile={profile} result={recommendation} />
                  ) : activePanel === "climate" && profile ? (
                    <ClimateProjectionCard profile={profile} />
                  ) : activePanel === "compare" && recommendation && profile ? (
                    <ComparatorCard
                      profile={profile}
                      result={recommendation}
                      surfaceHa={parcelHa}
                    />
                  ) : (
                    <>
                      {chosenAssoc && (
                        <AidesCard
                          key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                          assoc={chosenAssoc}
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

              {/* PARTIE DROITE : Barre de recherche + Map + résumé sobre + parcelles sauvegardées */}
              <div className="split-right">
                <div className="search-wrap" ref={searchBoxRef}>
                  <form className="search-bar" role="search" onSubmit={handleSubmit}>
                    {loading ? (
                      <Loader2 className="search-icon spin" size={17} strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Search className="search-icon" size={17} strokeWidth={2} aria-hidden="true" />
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

                <section className="map-section" aria-label="Carte des parcelles">
                  <SearchMap
                    target={target}
                    selectedParcels={selectedParcels}
                    onSelectParcel={handleSelectParcel}
                    onCreateCustomParcel={handleCreateCustomParcel}
                    strips={mapStrips}
                  />
                </section>

                {activeParcel && (
                  <ParcelSummaryCard
                    parcel={activeParcel}
                    parcels={selectedParcels}
                    onRemoveParcel={handleRemoveParcel}
                    onClearParcels={handleClearParcels}
                  />
                )}

                <SavedParcelsCard
                  saved={savedParcels}
                  currentParcel={activeParcel}
                  onSaveCurrent={handleSaveCurrent}
                  onSelectSaved={handleSelectSaved}
                  onRemoveSaved={handleRemoveSaved}
                />
              </div>
        </div>
      </div>
      {activeParcel && (
        <button
          type="button"
          className="floating-pdf-btn"
          onClick={() => void handleExportPdf()}
          disabled={!dataReady || exportingPdf}
          title="Exporter le résumé complet des onglets en PDF"
        >
          {exportingPdf ? (
            <Loader2 size={16} className="spin" aria-hidden="true" />
          ) : (
            <FileDown size={16} aria-hidden="true" />
          )}
          <span>{exportingPdf ? "Exportation…" : "Export PDF"}</span>
        </button>
      )}
      <Assistant getDossier={getDossier} sujet={assistantSujet} />
    </>
  );
}
