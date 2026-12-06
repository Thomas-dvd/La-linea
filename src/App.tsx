import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType } from "react";
import {
  BookOpen,
  Droplets,
  FileDown,
  Landmark,
  LayoutGrid,
  Loader2,
  MapPin,
  Repeat,
  Scale,
  Search,
  ChevronDown,
  FileText,
  Sparkles,
  Sprout,
  ThermometerSun,
  Tractor,
  Wrench,
  X,
  MessageSquareText,
  CalendarCheck,
  ArrowRight,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  type LucideIcon,
} from "lucide-react";
import { buildParcelProfile } from "../Soildata";
import { ecrireStockage, entretenirCache } from "./lib/stockage";
import { chargerParcellesSauvees, CLE_PARCELLES_SAUVEES } from "./lib/parcellesSauvees";
import { profilMemorise, qualiteProfil, QUALITE_MAX, stabiliserProfil } from "./lib/profilStable";
import { recommendCrops, type ParcelProfile, type RecommendationResult } from "../Recommendation";
import { areaHa, centroidOf } from "./lib/geo";
import { prechaufferConnexions } from "./lib/prechauffage";
import { geocode, type GeocodeResult } from "./lib/data/geocode";
import { detectParcelRegion } from "./lib/data/subsidies";
import type { RpgFeature } from "./lib/data/rpg";
import type { ParcelGeometry } from "./lib/types";
import type { MapTarget } from "./components/SearchMap";
import type SearchMapComposant from "./components/SearchMap";
// Feuille de style de la carte gardée ici, à sa place d'origine : l'ordre de la cascade CSS ne change pas
import "maplibre-gl/dist/maplibre-gl.css";
import ParcelCard, { ParcelSummaryCard } from "./components/ParcelCard";
import RecommendationCard from "./components/RecommendationCard";
import AidesCard from "./components/AidesCard";
import ComparatorCard from "./components/ComparatorCard";
import SubsidiesCard from "./components/SubsidiesCard";
import SavedParcelsCard, { toSavedParcel, type SavedParcel } from "./components/SavedParcelsCard";
import RotationPlannerCard from "./components/RotationPlannerCard";
import ItineraryCard from "./components/ItineraryCard";
import SyntheseCard from "./components/SyntheseCard";
import ExploitationCard from "./components/ExploitationCard";
import Onboarding from "./components/Onboarding";
import GettingStarted from "./components/GettingStarted";
import DecisionCard from "./components/DecisionCard";
import FicheCard from "./components/FicheCard";
import SuiviSaison from "./components/SuiviSaison";
import { chargerSuivis, enregistrerSuivis, type Suivi } from "./lib/suivi";
import { cropLabel, cropLabelCourt } from "./lib/data/rpg";
import ClimateProjectionCard from "./components/ClimateProjectionCard";
import Assistant, { askAssistant } from "./components/Assistant";
import { assistantDossier } from "./lib/assistantDossier";
import Parcours, { type EtapeParcours, type ModeParcours } from "./components/Parcours";
import { useMenuDeroulant } from "./components/menuDeroulant";
import { estCouvert } from "./lib/implantation";
import { buildPlan, planSpec, type UnifiedRecommendation } from "./lib/plan3d";
import terraLogo from "./assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "./assets/logos/by-la-linea-logo.svg";

/**
 * Carte (MapLibre, la plus grosse dépendance) dans un fichier à part : l'interface s'affiche sans l'attendre.
 * Le téléchargement part dès l'évaluation de ce module (et dès le HTML grâce au modulepreload ajouté au build),
 * en parallèle du reste ; en attendant, un emplacement vide de même classe garde la mise en page.
 * Pas de React.lazy ici : React retarde d'environ 300 ms l'affichage d'un contenu suspendu, la carte
 * apparaît dès que son code est prêt.
 */
type ProprietesCarte = ComponentProps<typeof SearchMapComposant>;
let carteChargee: ComponentType<ProprietesCarte> | null = null;
const moduleCarte = import("./components/SearchMap").then((m) => (carteChargee = m.default));
moduleCarte.catch((err) => console.error("Chargement de la carte impossible :", err));
const attenteCarte = <div className="map-slot" />;
function SearchMap(props: ProprietesCarte) {
  const [Carte, setCarte] = useState(() => carteChargee);
  useEffect(() => {
    if (Carte) return;
    let actif = true;
    moduleCarte.then((C) => actif && setCarte(() => C)).catch(() => {});
    return () => {
      actif = false;
    };
  }, [Carte]);
  return Carte ? <Carte {...props} /> : attenteCarte;
}

/** Dossier scientifique (texte Markdown de 46 ko) chargé à l'ouverture de la Documentation */
let moduleDoc: Promise<typeof import("./components/Documentation")> | null = null;
function chargerDoc() {
  if (!moduleDoc) {
    moduleDoc = import("./components/Documentation");
    moduleDoc.catch(() => {
      moduleDoc = null;
    });
  }
  return moduleDoc;
}
const DocumentationNav = lazy(() => chargerDoc().then((m) => ({ default: m.DocumentationNav })));
const DocumentationSection = lazy(() => chargerDoc().then((m) => ({ default: m.DocumentationSection })));
const DocumentationComplete = lazy(() => chargerDoc().then((m) => ({ default: m.DocumentationComplete })));

/**
 * Générateur PDF (jsPDF et ses dépendances, environ 200 ko compressés) chargé à la demande :
 * il n'est utile qu'au clic sur « Rapport PDF » et ne doit pas retarder l'ouverture de l'application.
 * La promesse est gardée : un seul téléchargement, même après plusieurs exports.
 */
let modulesPdf: Promise<[typeof import("../ReportPdf"), typeof import("./lib/decisionPdf")]> | null = null;
function chargerModulesPdf() {
  if (!modulesPdf) {
    modulesPdf = Promise.all([import("../ReportPdf"), import("./lib/decisionPdf")]);
    // Échec réseau : on oublie la promesse pour qu'un nouveau clic retente le chargement
    modulesPdf.catch(() => {
      modulesPdf = null;
    });
  }
  return modulesPdf;
}

type LeftPanel =
  | "fiche"
  | "decision"
  | "suivi"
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

/** Navigation de l'application : sections et pages */
type NavGroup = { label: string; collapsible?: boolean; items: { id: LeftPanel; label: string; icon: LucideIcon }[] };

const NAV: NavGroup[] = [
  {
    label: "Ma parcelle",
    items: [
      { id: "fiche", label: "Fiche parcelle", icon: FileText },
      { id: "info", label: "Informations", icon: LayoutGrid },
      { id: "reco", label: "Recommandations", icon: Sprout },
    ],
  },
  {
    label: "Organisation",
    items: [
      { id: "rotation", label: "Rotation", icon: Repeat },
      { id: "itinerary", label: "Itinéraire", icon: Wrench },
      { id: "suivi", label: "Suivi de saison", icon: CalendarCheck },
    ],
  },
  {
    label: "Économie",
    items: [
      { id: "compare", label: "Comparatif", icon: Scale },
      { id: "subsidies", label: "Aides PAC", icon: Landmark },
      { id: "exploitation", label: "Exploitation", icon: Tractor },
    ],
  },
  {
    label: "Climat",
    items: [
      { id: "synthese", label: "Sécheresse", icon: Droplets },
      { id: "climate", label: "Climat 2050", icon: ThermometerSun },
    ],
  },
  { label: "Ressources", items: [{ id: "doc", label: "Documentation", icon: BookOpen }] },
];

/** Version agriculteur : la réponse d'abord, le détail replié */
const NAV_AGRI: NavGroup[] = [
  {
    label: "Mon champ",
    items: [
      { id: "decision", label: "Ma recommandation", icon: Sparkles },
      { id: "subsidies", label: "Mes aides PAC", icon: Landmark },
      { id: "itinerary", label: "Comment semer", icon: Wrench },
      { id: "suivi", label: "Suivi de ma saison", icon: CalendarCheck },
    ],
  },
  {
    label: "Pour aller plus loin",
    collapsible: true,
    items: [
      { id: "reco", label: "Toutes les associations", icon: Sprout },
      { id: "info", label: "Mon sol et mon climat", icon: LayoutGrid },
      { id: "compare", label: "Comparer avec ma culture", icon: Scale },
      { id: "synthese", label: "Année sèche", icon: Droplets },
      { id: "exploitation", label: "Sur toute ma ferme", icon: Tractor },
      { id: "rotation", label: "Rotation", icon: Repeat },
      { id: "climate", label: "Climat 2050", icon: ThermometerSun },
      { id: "doc", label: "Documentation", icon: BookOpen },
    ],
  },
];

const PANEL_META_AGRI: Partial<Record<LeftPanel, { group: string; title: string; sub: string }>> = {
  decision: { group: "Mon champ", title: "Ma recommandation", sub: "" },
  subsidies: { group: "Mon champ", title: "Mes aides PAC", sub: "" },
  itinerary: { group: "Mon champ", title: "Comment semer", sub: "" },
  suivi: { group: "Mon champ", title: "Suivi de ma saison", sub: "" },
  reco: { group: "Pour aller plus loin", title: "Toutes les associations", sub: "" },
  info: { group: "Pour aller plus loin", title: "Mon sol et mon climat", sub: "" },
  compare: { group: "Pour aller plus loin", title: "Comparer avec ma culture", sub: "" },
  synthese: { group: "Pour aller plus loin", title: "Année sèche", sub: "" },
  exploitation: { group: "Pour aller plus loin", title: "Sur toute ma ferme", sub: "" },
  rotation: { group: "Pour aller plus loin", title: "Rotation", sub: "" },
  climate: { group: "Pour aller plus loin", title: "Climat 2050", sub: "" },
  doc: { group: "Pour aller plus loin", title: "Documentation", sub: "Méthodes, données et sources utilisées par TERRA." },
};

const PANEL_META: Record<LeftPanel, { group: string; title: string; sub: string }> = {
  decision: { group: "Mon champ", title: "Ma recommandation", sub: "La meilleure association pour votre champ, en un coup d'œil." },
  fiche: { group: "Ma parcelle", title: "Fiche parcelle", sub: "L'essentiel de votre parcelle, en un coup d'œil." },
  info: { group: "Ma parcelle", title: "Informations", sub: "Données pédoclimatiques et historique de la parcelle" },
  suivi: { group: "Ma parcelle", title: "Suivi de saison", sub: "Quoi faire et quand sur ce champ, toute la saison." },
  reco: { group: "Ma parcelle", title: "Recommandations", sub: "Les associations de cultures adaptées à votre parcelle." },
  rotation: { group: "Ma parcelle", title: "Rotation", sub: "Un enchaînement de cultures sur 3 à 5 ans." },
  itinerary: { group: "Ma parcelle", title: "Itinéraire technique", sub: "Semis, doses et désherbage." },
  compare: { group: "Économie", title: "Comparatif", sub: "Votre culture actuelle face à la culture mixte." },
  subsidies: { group: "Économie", title: "Aides PAC", sub: "Écorégime, aides couplées et dispositifs régionaux." },
  exploitation: { group: "Économie", title: "Exploitation", sub: "L'effet à l'échelle de toute la ferme." },
  synthese: { group: "Climat", title: "Sécheresse", sub: "Comment l'association tient une année sèche." },
  climate: { group: "Climat", title: "Climat 2050", sub: "Projection du climat de la parcelle." },
  doc: { group: "Ressources", title: "Documentation", sub: "Méthodes, données et sources utilisées par TERRA." },
};

const ONBOARDING_KEY = "terra:onboarding-done:v1";

const SAVED_STORAGE_KEY = CLE_PARCELLES_SAUVEES;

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

export default function App({ variant = "complet" }: { variant?: "complet" | "agriculteur" | "fiche" | "v4" | ModeParcours }) {
  const agri = variant === "agriculteur";
  const v1 = variant === "complet";
  const v4 = variant === "v4";
  // V5 : un seul parcours (verdict, champ, duel, fiche, saison), sans menu
  // V5 à V10 : le même parcours (verdict, champ, duel, fiche, saison) sous six interfaces différentes
  const v5 = variant === "v5" || variant === "v6" || variant === "v7" || variant === "v8" || variant === "v9" || variant === "v10";
  const modeParcours: ModeParcours = v5 ? (variant as ModeParcours) : "v5";
  const ficheMode = variant === "fiche" || v4 || v5;
  const [v5Etape, setV5Etape] = useState<EtapeParcours>("verdict");
  const [v5Apres, setV5Apres] = useState(true);
  const v5Timer = useRef<number | null>(null);
  const v5GarderEtape = useRef(false);
  useEffect(() => () => {
    if (v5Timer.current) window.clearTimeout(v5Timer.current);
  }, []);
  // Sur mon champ : on montre d'abord le champ tel qu'il est, puis le mélange pousse
  const allerEtapeV5 = (e: EtapeParcours) => {
    if (v5Timer.current) window.clearTimeout(v5Timer.current);
    if (e === "champ") {
      setV5Apres(false);
      v5Timer.current = window.setTimeout(() => setV5Apres(true), 1400);
    } else setV5Apres(true);
    setV5Etape(e);
  };
  // V4 : onglet Diagnostic ou Suivi, onglet de détail, et champs suivis (stockés dans le navigateur)
  const [v4Tab, setV4Tab] = useState<"diagnostic" | "suivi">("diagnostic");
  const [detailTab, setDetailTab] = useState<"sol" | "cultures" | "semis" | "argent" | "sources" | null>(null);
  const [suivis, setSuivis] = useState<Record<string, Suivi>>(chargerSuivis);
  useEffect(() => enregistrerSuivis(suivis), [suivis]);
  const panelDepart: LeftPanel = agri ? "decision" : ficheMode ? "fiche" : "info";
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [target, setTarget] = useState<MapTarget>(DEFAULT_TARGET);

  // Sélection de parcelle + tracé manuel
  const [selectedParcels, setSelectedParcels] = useState<RpgFeature[]>([]);

  const activeParcel = useMemo(() => combineParcels(selectedParcels), [selectedParcels]);
  // V5 : un nouveau champ repart du verdict (sauf ouverture d'un champ suivi, qui va à sa saison)
  useEffect(() => {
    if (v5GarderEtape.current) {
      v5GarderEtape.current = false;
      return;
    }
    setV5Etape("verdict");
  }, [activeParcel]);

  // Commune de la parcelle, pour l'en-tête
  const [parcelCommuneState, setParcelCommuneState] = useState<string | null>(null);
  useEffect(() => {
    setParcelCommuneState(null);
    if (!activeParcel) return;
    let cancelled = false;
    const [lon, lat] = centroidOf(activeParcel.geometry);
    detectParcelRegion(lat, lon)
      .then((r) => {
        if (!cancelled) setParcelCommuneState(r?.commune ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeParcel]);

  const [profile, setProfile] = useState<ParcelProfile | null>(null);
  const [baseProfile, setBaseProfile] = useState<ParcelProfile | null>(null);
  const [isProfileEdited, setIsProfileEdited] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [pendingSources, setPendingSources] = useState<string[]>([]);
  const [calculating, setCalculating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const exportEnCours = useRef(false);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [planChoice, setPlanChoice] = useState<UnifiedRecommendation | null>(null);

  // Dès que les prédictions sont prêtes, l'association n°1 est retenue (et dessinée sur la carte) ;
  // après un recalcul, l'association choisie est conservée si elle est toujours proposée.
  useEffect(() => {
    if (!recommendation) return;
    const top = recommendation.top_associations;
    if (!top.length) return;
    setPlanChoice((prev) => {
      const kept = prev?.kind === "mixte" ? top.find((a) => a.id === prev.item.id) : undefined;
      // Champ suivi : on garde l'association choisie au départ du suivi
      const suivie = activeParcel ? suivis[String(activeParcel.properties.id_parcel)] : undefined;
      const fromSuivi = suivie ? top.find((a) => a.id === suivie.assocId) : undefined;
      if (fromSuivi) return { kind: "mixte", score: fromSuivi.score, item: fromSuivi };
      if (kept) return { kind: "mixte", score: kept.score, item: kept };
      // En mode standard : pas de culture pré-sélectionnée tant que l'utilisateur n'a pas choisi
      if (!agri && !ficheMode && !v5) return null;
      const premiere = (v5 ? top.find((a) => !estCouvert(a)) : undefined) ?? top[0];
      return { kind: "mixte", score: premiere.score, item: premiere };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recommendation]);
  const [activePanel, setActivePanel] = useState<LeftPanel>(panelDepart);
  const [moreOpen, setMoreOpen] = useState(false);
  // Menus de l'en-tête : utilisables au clavier et au toucher, pas seulement au survol
  const menuParcelles = useMenuDeroulant();

  // Les associations se calculent dès que le profil complet est prêt, et on bascule sur Recommandations
  useEffect(() => {
    if (!profile || profileLoading || recommendation) return;
    setRecommendation(recommendCrops(profile));
    if (!agri && !ficheMode && !v5 && activePanel === "info") {
      setActivePanel("reco");
    }
  }, [agri, ficheMode, v5, profile, profileLoading, recommendation, activePanel]);
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return !sessionStorage.getItem(ONBOARDING_KEY);
    } catch {
      return true;
    }
  });
  const [drawRequest, setDrawRequest] = useState(0);
  const [mapOpen, setMapOpen] = useState(true);
  const [mapPeek, setMapPeek] = useState(false);
  const [navOpen, setNavOpen] = useState(!ficheMode);
  // Sur téléphone, le menu est une barre d'onglets : il n'a pas d'état « réduit » (V1)
  const [ecranEtroit, setEcranEtroit] = useState(() => window.matchMedia?.("(max-width: 760px)").matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 760px)");
    if (!mq) return;
    const suivre = () => setEcranEtroit(mq.matches);
    mq.addEventListener("change", suivre);
    return () => mq.removeEventListener("change", suivre);
  }, []);
  const menuReduit = !navOpen && !(variant === "complet" && ecranEtroit);
  const [navPeek, setNavPeek] = useState(false);
  const [assocMenuOpen, setAssocMenuOpen] = useState(false);
  const [assocMenuExpanded, setAssocMenuExpanded] = useState(false);
  const assocCloseTimer = useRef<number | null>(null);
  const openAssocMenu = () => {
    if (assocCloseTimer.current) window.clearTimeout(assocCloseTimer.current);
    setAssocMenuOpen(true);
  };
  const scheduleCloseAssocMenu = () => {
    if (assocCloseTimer.current) window.clearTimeout(assocCloseTimer.current);
    assocCloseTimer.current = window.setTimeout(() => {
      setAssocMenuOpen(false);
      setAssocMenuExpanded(false);
    }, 280);
  };
  useEffect(() => {
    if (!showOnboarding) {
      try {
        sessionStorage.setItem(ONBOARDING_KEY, "1");
      } catch {
        /* navigation privée : on ignore */
      }
    }
  }, [showOnboarding]);
  // Nul tant qu'aucune section n'est choisie : la première est affichée
  const [activeDocId, setActiveDocId] = useState<string | null>(null);

  // Parcelles sauvegardées (localStorage)
  const [savedParcels, setSavedParcels] = useState<SavedParcel[]>(chargerParcellesSauvees);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const profilePromiseRef = useRef<{ id: string; promise: Promise<ParcelProfile> } | null>(null);

  useEffect(() => {
    ecrireStockage(SAVED_STORAGE_KEY, JSON.stringify(savedParcels));
  }, [savedParcels]);

  // Une fois au démarrage : le cache réseau est gardé sous un budget pour ne pas bloquer les sauvegardes
  useEffect(() => {
    entretenirCache();
  }, []);

  // Documentation téléchargée après le démarrage, hors du chemin critique : ouverture instantanée ensuite
  useEffect(() => {
    const timer = window.setTimeout(() => void chargerDoc().catch(() => {}), 4000);
    return () => window.clearTimeout(timer);
  }, []);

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
        // Service de recherche en panne (502, délai dépassé) : le dire plutôt qu'une liste vide muette
        if (!cancelled) {
          setSuggestions([]);
          setError("La recherche est indisponible pour le moment. Réessayez dans un instant.");
        }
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
    // L'utilisateur va cliquer sur un champ : les services du profil sont contactés à l'avance
    prechaufferConnexions();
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
    setPdfError(false);
    setActivePanel(panelDepart);
    // Sans parcelle, plus rien à charger : l'indicateur de chargement de l'ancienne parcelle s'arrête
    setProfileLoading(false);
    setPendingSources([]);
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

    // Même champ, même réponse : un profil complet déjà obtenu est réutilisé tel quel
    const memorise = profilMemorise(id);
    if (memorise && qualiteProfil(memorise) >= QUALITE_MAX) {
      const promise = Promise.resolve(memorise);
      profilePromiseRef.current = { id, promise };
      setBaseProfile(memorise);
      setProfile(memorise);
      setIsProfileEdited(false);
      setPendingSources([]);
      setProfileLoading(false);
      return promise;
    }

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
    ).then((frais) => {
      const full = stabiliserProfil(id, frais);
      if (profilePromiseRef.current?.id === id) {
        setBaseProfile(full);
        setProfile(full);
        setIsProfileEdited(false);
        setPendingSources([]);
        setProfileLoading(false);
      }
      return full;
    });
    // Échec imprévu du calcul du profil : on arrête l'attente (sinon « Calcul en cours » sans fin)
    // et on laisse l'erreur remonter à l'appelant ; un nouveau clic relance le calcul
    promise.catch(() => {
      if (profilePromiseRef.current?.id === id) {
        profilePromiseRef.current = null;
        setPendingSources([]);
        setProfileLoading(false);
      }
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
    if (!activeParcel) return;

    if (
      (panel === "reco" ||
        panel === "decision" ||
        panel === "fiche" ||
        panel === "suivi" ||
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
        const parcelId = String(activeParcel.properties.id_parcel);
        const activeProfile =
          isProfileEdited && profile ? profile : await ensureProfile(activeParcel);
        // Une autre parcelle a été choisie (ou la sélection vidée) pendant le calcul : ce résultat ne la concerne pas
        if (profilePromiseRef.current?.id !== parcelId) return;
        const res = recommendCrops(activeProfile);
        setRecommendation(res);
      } catch (err) {
        console.error("Calcul des associations impossible :", err);
      } finally {
        setCalculating(false);
      }
    }
  }

  async function handleExportPdf() {
    // Double clic (barre latérale + fiche) : un seul export à la fois
    if (!activeParcel || exportEnCours.current) return;
    exportEnCours.current = true;
    const parcelId = String(activeParcel.properties.id_parcel);
    setExportingPdf(true);
    setPdfError(false);
    try {
      const [lon, lat] = centroidOf(activeParcel.geometry);
      const [activeProfile, detectedRegion, [{ buildReportPdf }, { addDecisionPage }]] = await Promise.all([
        isProfileEdited && profile ? Promise.resolve(profile) : ensureProfile(activeParcel),
        detectParcelRegion(lat, lon).catch(() => null),
        chargerModulesPdf(),
      ]);
      const recs = recommendation ?? recommendCrops(activeProfile);
      // Parcelle changée pendant la préparation : ne pas poser ces résultats sur la nouvelle parcelle
      if (!recommendation && profilePromiseRef.current?.id === parcelId) setRecommendation(recs);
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
      setPdfError(true);
    } finally {
      exportEnCours.current = false;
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
  // Profil prêt : le bouton PDF devient actif, on précharge le générateur pendant un moment calme
  useEffect(() => {
    if (!dataReady) return;
    const timer = window.setTimeout(() => void chargerModulesPdf().catch(() => {}), 1500);
    return () => window.clearTimeout(timer);
  }, [dataReady]);
  const needsReco =
    activePanel === "reco" ||
    activePanel === "decision" ||
    activePanel === "fiche" ||
    activePanel === "suivi" ||
    activePanel === "rotation" ||
    activePanel === "itinerary" ||
    activePanel === "climate" ||
    activePanel === "compare" ||
    activePanel === "synthese" ||
    activePanel === "exploitation";

  // Association retenue : celle choisie dans les prédictions, sinon la n°1
  const hasChosenAssoc = Boolean(planChoice?.kind === "mixte");
  const chosenAssoc =
    planChoice?.kind === "mixte"
      ? planChoice.item
      : agri || ficheMode || v5
        ? (recommendation?.top_associations[0] ?? null)
        : null;
  const savedHa = savedParcels.reduce((s, p) => s + p.surfaceHa, 0);
  const savedParcelFeatures = useMemo(() => savedParcels.map((p) => p.feature), [savedParcels]);

  // Plan dessiné sur la carte : celui réglé dans l'onglet Prédictions, sinon le plan par défaut
  // de l'association retenue (bandes perpendiculaires à la pente au-delà de 2 %)
  const defaultStrips = useMemo(() => {
    if (!planChoice || !activeParcel) return null;
    const aspect = profile?.relief_and_environment.aspect_deg ?? null;
    const slope = profile?.relief_and_environment.slope_pct ?? 0;
    const bearing = aspect != null && slope > 2 ? (aspect + 90) % 180 : 0;
    return buildPlan(activeParcel.geometry, planSpec(planChoice), {}, bearing);
  }, [planChoice, activeParcel, profile]);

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

  const parcelTitle = activeParcel
    ? selectedParcels.length > 1
      ? `Îlot de ${selectedParcels.length} parcelles`
      : v1
        ? cropLabelCourt(activeParcel.properties.code_cultu)
        : cropLabel(activeParcel.properties.code_cultu)
    : "";
  const parcelSub = activeParcel
    ? `${parcelHa.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha${parcelCommuneState ? ` · ${parcelCommuneState}` : ""}`
    : "";

  const nav = agri
    ? NAV_AGRI
    : ficheMode
      ? NAV
      : NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== "fiche") }));
  const meta = (agri ? PANEL_META_AGRI[activePanel] : undefined) ?? PANEL_META[activePanel];

  function isDisabled(id: LeftPanel): boolean {
    if (id === "doc" || id === "info") return false;
    if (id === "decision" || id === "fiche") return !activeParcel;
    if (id === "reco") return !dataReady || calculating;
    return !dataReady || calculating || (!agri && !ficheMode && !v5 && !hasChosenAssoc);
  }

  function focusSearch() {
    setMapOpen(true);
    requestAnimationFrame(() => searchBoxRef.current?.querySelector("input")?.focus());
  }

  const gettingStartedSteps = [
    {
      id: "parcelle",
      title: "Trouvez votre parcelle",
      desc: "Cherchez une commune ou une adresse, puis cliquez sur votre champ sur la carte.",
      done: Boolean(activeParcel),
      actionLabel: "Rechercher",
      onAction: focusSearch,
    },
    {
      id: "association",
      title: "Choisissez une association de cultures",
      desc: "TERRA classe les associations adaptées à votre sol et à votre climat.",
      done: false,
    },
    {
      id: "economie",
      title: "Vérifiez la marge et les aides",
      desc: "Comparez avec votre culture actuelle et voyez les aides PAC possibles.",
      done: false,
    },
    {
      id: "rapport",
      title: "Téléchargez votre rapport",
      desc: "Un PDF avec la décision, le plan de semis et les questions à poser.",
      done: false,
    },
  ];

  // Suivi de saison (toutes les versions) : le champ suivi, l'association retenue au départ du suivi
  const parcelId = activeParcel ? String(activeParcel.properties.id_parcel) : null;
  const suiviCourant = parcelId ? (suivis[parcelId] ?? null) : null;
  // L'association du suivi : celle enregistrée au départ, même si le classement a changé depuis
  const suiviAssoc = suiviCourant
    ? (suiviCourant.assoc ?? recommendation?.top_associations.find((a) => a.id === suiviCourant.assocId) ?? null)
    : null;
  const champsSuivis = Object.values(suivis);
  const ouvrirSuivi = (sv: Suivi) => {
    setV4Tab("suivi");
    v5GarderEtape.current = true;
    setV5Etape("saison");
    handleSelectSaved(sv.parcel);
  };
  const seLancer = () => {
    if (!activeParcel || !chosenAssoc) return;
    handleSaveCurrent();
    setSuivis((prev) => ({
      ...prev,
      [String(activeParcel.properties.id_parcel)]: {
        parcel: toSavedParcel(activeParcel),
        assocId: chosenAssoc.id,
        assocName: chosenAssoc.name,
        assoc: chosenAssoc,
        depuis: new Date().toISOString(),
        campagne: new Date().toISOString(),
        faites: {},
        rendementQha: null,
      },
    }));
    setV4Tab("suivi");
    setV5Etape("saison");
    requestAnimationFrame(() => document.querySelector(".s2-page")?.scrollTo({ top: 0, behavior: "smooth" }));
  };

  const arreterSuivi = () => {
    setSuivis((prev) => {
      const next = { ...prev };
      if (parcelId) delete next[parcelId];
      return next;
    });
    setV4Tab("diagnostic");
  };
  const suiviPanel = () =>
    !activeParcel || !recommendation || !chosenAssoc ? null : suiviCourant && parcelCoords ? (
      <>
      {!suiviAssoc && (
        <p className="ss-warning" role="status">
          L'association suivie ({suiviCourant.assocName}) n'est plus proposée avec les données actuelles du champ : le
          calendrier ci-dessous suit {chosenAssoc.name}.
        </p>
      )}
      <SuiviSaison
        key={parcelId}
        suivi={suiviCourant}
        assoc={suiviAssoc ?? chosenAssoc}
        profile={profile}
        parcelHa={parcelHa}
        lat={parcelCoords[1]}
        lon={parcelCoords[0]}
        onChange={(sv) => setSuivis((prev) => ({ ...prev, [sv.parcel.id]: sv }))}
        onStop={arreterSuivi}
      />
      </>
    ) : (
      <div className="v4-start">
        <h2>Suivez votre culture mixte toute la saison</h2>
        <p>
          TERRA vous dit quoi faire et quand sur ce champ : commande des semences, semis, désherbage, récolte et tri,
          avec la météo de la semaine. Vous cochez ce qui est fait, et à la récolte vous comparez votre rendement à la
          prévision.
        </p>
        <button type="button" className="v4-cta" onClick={seLancer}>
          Je me lance avec {chosenAssoc.name}
          <ArrowRight size={18} />
        </button>
        <small>Sans compte : le suivi reste enregistré dans ce navigateur.</small>
      </div>
    );

  // Second site : la parcelle à gauche, la fiche à droite, le détail en volets
  if (ficheMode) {
    const DETAILS_SITE: { id: LeftPanel; label: string; desc: string }[] = [
      { id: "suivi", label: "Suivre ma culture mixte", desc: "Quoi faire et quand sur ce champ, toute la saison" },
      { id: "info", label: "Sol, climat et relief", desc: "Les données de votre parcelle" },
      { id: "reco", label: "Toutes les associations", desc: "Les propositions et leur plan sur le champ" },
      { id: "itinerary", label: "Comment semer et conduire", desc: "Doses, récolte, désherbage" },
      { id: "compare", label: "Comparer avec ma culture", desc: "Rendements, prix et charges" },
      { id: "subsidies", label: "Aides PAC", desc: "Écorégime, aides couplées, aides de la région" },
      { id: "exploitation", label: "Sur toute ma ferme", desc: "Si vous passez une part de la ferme en culture mixte" },
      { id: "rotation", label: "Rotation", desc: "L'enchaînement sur 3 à 5 ans" },
      { id: "climate", label: "Climat 2050", desc: "Projection du climat de la parcelle" },
      { id: "doc", label: "Méthodes et sources", desc: "Comment TERRA calcule" },
    ];
    const detailContent = (id: LeftPanel) => {
      if (!activeParcel) return null;
      if (id === "info")
        return (
          <ParcelCard
            parcel={activeParcel}
            profile={profile}
            profileLoading={profileLoading}
            pendingSources={pendingSources}
            onUpdateProfile={handleUpdateProfile}
            onResetProfile={handleResetProfile}
            isEdited={isProfileEdited}
          />
        );
      if (id === "doc")
        return (
          <Suspense fallback={null}>
            <DocumentationComplete />
          </Suspense>
        );
      if (!recommendation || !profile) return <p className="s2-muted">Calcul en cours…</p>;
      if (id === "suivi") return suiviPanel();
      if (id === "reco")
        return (
          <>
            <RecommendationCard
              result={recommendation}
              selectedAssocId={chosenAssoc?.id}
              onSelect={(assoc) => setPlanChoice({ kind: "mixte", score: assoc.score, item: assoc })}
            />
          </>
        );
      if (id === "itinerary") return <ItineraryCard profile={profile} result={recommendation} assoc={chosenAssoc} />;
      if (id === "compare") return <ComparatorCard profile={profile} result={recommendation} surfaceHa={parcelHa} assoc={chosenAssoc} />;
      if (id === "rotation") return <RotationPlannerCard profile={profile} result={recommendation} />;
      if (id === "climate") return <ClimateProjectionCard profile={profile} />;
      if (id === "exploitation" && chosenAssoc)
        return <ExploitationCard assoc={chosenAssoc} parcelHa={parcelHa} savedHa={savedHa} profile={profile} />;
      if (id === "subsidies")
        return (
          <>
            {chosenAssoc && <AidesCard assoc={chosenAssoc} parcelHa={parcelHa} />}
            {parcelCoords && <SubsidiesCard lat={parcelCoords[1]} lon={parcelCoords[0]} surfaceHa={parcelHa} />}
          </>
        );
      return null;
    };
    const openDetail = (id: LeftPanel) => {
      setActivePanel(id);
      requestAnimationFrame(() =>
        document.getElementById(`s2-detail-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    };

    const DETAIL_TABS: { id: NonNullable<typeof detailTab>; label: string; panels: LeftPanel[] }[] = [
      { id: "sol", label: "Sol et climat", panels: ["info", "climate"] },
      { id: "cultures", label: "Autres associations", panels: ["reco"] },
      { id: "semis", label: "Semis et conduite", panels: ["itinerary", "rotation"] },
      { id: "argent", label: "Argent et PAC", panels: ["compare", "subsidies", "exploitation"] },
      { id: "sources", label: "Sources", panels: ["doc"] },
    ];
    const pageToTab = (page: LeftPanel): NonNullable<typeof detailTab> =>
      DETAIL_TABS.find((t) => t.panels.includes(page))?.id ?? "sol";
    const ouvrirDetail = (tab: NonNullable<typeof detailTab>) => {
      setDetailTab(tab);
      requestAnimationFrame(() =>
        document.getElementById("v4-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    };
    const v4Page = !activeParcel ? (
      <div className="s2-empty v4-empty">
        <span className="s2-kicker">Diagnostic culture mixte</span>
        <h1>Quelle culture mixte pour votre champ&nbsp;?</h1>
        <p>
          Cliquez sur votre champ : TERRA lit le sol et le climat, vous dit quelles cultures associer, ce que vous y
          gagnez, puis vous accompagne toute la saison.
        </p>
        {champsSuivis.length > 0 && (
          <div className="v4-followed">
            <h2>Vos champs suivis</h2>
            {champsSuivis.map((sv) => (
              <button key={sv.parcel.id} type="button" className="v4-followed-item" onClick={() => ouvrirSuivi(sv)}>
                <span>
                  <strong>{sv.assocName}</strong>
                  <small>
                    {sv.parcel.surfaceHa.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha ·{" "}
                    {Object.keys(sv.faites).length} étape{Object.keys(sv.faites).length > 1 ? "s" : ""} faite
                    {Object.keys(sv.faites).length > 1 ? "s" : ""}
                  </small>
                </span>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        )}
        <ol className="s2-steps">
          <li>
            <span>
              <strong>Cherchez votre commune</strong> dans la barre du haut.
            </span>
          </li>
          <li>
            <span>
              <strong>Cliquez sur votre champ</strong> sur la carte, ou tracez-le avec le crayon.
            </span>
          </li>
          <li>
            <span>
              <strong>Lisez votre diagnostic</strong>, puis lancez le suivi de la saison.
            </span>
          </li>
        </ol>
      </div>
    ) : recommendation && !recommendation.top_associations.length ? (
      <div className="s2-loading">
        <h2>Aucune culture mixte adaptée à ce champ</h2>
        <p>Le sol ou le climat de cette parcelle ne convient à aucune des associations connues de TERRA. Essayez un champ voisin.</p>
      </div>
    ) : !recommendation || !chosenAssoc ? (
      <div className="s2-loading">
        <Loader2 size={22} className="spin" />
        <h2>Analyse de votre champ…</h2>
        <p>Sol, climat et relief de la parcelle, puis les cultures mixtes adaptées.</p>
      </div>
    ) : (
      <>
        <div className="v4-tabs" role="tablist" aria-label="Vue">
          <button
            type="button"
            role="tab"
            id="v4-tab-diagnostic"
            aria-selected={v4Tab === "diagnostic"}
            aria-controls="v4-panel"
            className={v4Tab === "diagnostic" ? "is-on" : ""}
            onClick={() => setV4Tab("diagnostic")}
          >
            Diagnostic
          </button>
          <button
            type="button"
            role="tab"
            id="v4-tab-suivi"
            aria-selected={v4Tab === "suivi"}
            aria-controls="v4-panel"
            className={v4Tab === "suivi" ? "is-on" : ""}
            onClick={() => setV4Tab("suivi")}
          >
            Suivi de saison
            {suiviCourant && (
              <>
                <span className="v4-dot" aria-hidden="true" />
                <span className="sr-only"> (en cours)</span>
              </>
            )}
          </button>
        </div>

        <div role="tabpanel" id="v4-panel" aria-labelledby={`v4-tab-${v4Tab}`}>
        {v4Tab === "suivi" ? (
          suiviPanel()
        ) : (
          <>
            <FicheCard
              key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
              kicker="Votre culture mixte"
              assoc={chosenAssoc}
              alternatives={recommendation.top_associations.slice(0, 3)}
              profile={profile}
              parcelHa={parcelHa}
              terresArablesHa={Math.max(savedHa, parcelHa)}
              commune={parcelCommuneState}
              cultureActuelle={parcelTitle}
              onChoose={(a) => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
              onOpen={(page) => ouvrirDetail(pageToTab(page))}
              onExport={() => void handleExportPdf()}
              exporting={exportingPdf}
              exportReady={dataReady}
              hideMore
            />

            <div className="v4-launch">
              {suiviCourant ? (
                <>
                  <div>
                    <strong>Suivi en cours sur ce champ</strong>
                    <span>{suiviCourant.assocName}</span>
                  </div>
                  <button type="button" className="v4-cta" onClick={() => setV4Tab("suivi")}>
                    Voir ma saison <ArrowRight size={18} />
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <strong>Prêt à essayer&nbsp;?</strong>
                    <span>TERRA vous dit quoi faire et quand, toute la saison.</span>
                  </div>
                  <button type="button" className="v4-cta" onClick={seLancer}>
                    Je me lance sur ce champ <ArrowRight size={18} />
                  </button>
                </>
              )}
            </div>

            <section className="v4-detail" id="v4-detail" aria-label="Détail">
              <h3>Pour aller plus loin</h3>
              <div className="v4-detail-tabs">
                {DETAIL_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-expanded={detailTab === t.id}
                    className={detailTab === t.id ? "is-on" : ""}
                    onClick={() => setDetailTab(detailTab === t.id ? null : t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {detailTab && (
                <div className="v4-detail-body">
                  {DETAIL_TABS.find((t) => t.id === detailTab)!.panels.map((p) => (
                    <div key={p}>{detailContent(p)}</div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
        </div>
      </>
    );

    const v5Page =
      !activeParcel || !recommendation || !chosenAssoc ? (
        v4Page
      ) : (
        <Parcours
          key={chosenAssoc.id}
          mode={modeParcours}
          etape={v5Etape}
          onEtape={allerEtapeV5}
          apres={v5Apres}
          onApres={(v) => {
            if (v5Timer.current) window.clearTimeout(v5Timer.current);
            setV5Apres(v);
          }}
          assoc={chosenAssoc}
          alternatives={recommendation.top_associations.slice(0, 3)}
          profile={profile}
          parcelHa={parcelHa}
          terresArablesHa={Math.max(savedHa, parcelHa)}
          commune={parcelCommuneState}
          parcelleId={String(activeParcel.properties.id_parcel)}
          onChoose={(a) => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
          saison={suiviPanel()}
          suiviEnCours={!!suiviCourant}
        />
      );

    return (
      <>
        {showOnboarding && !activeParcel && (
          <Onboarding
            titre={v4 || v5 ? "Quelle culture mixte pour votre champ\u00a0?" : undefined}
            sousTitre={
              v4 || v5
                ? "Trouvez votre champ : TERRA vous dit quelles cultures associer, ce que vous y gagnez, puis vous accompagne toute la saison."
                : undefined
            }
            onPick={(r) => {
              setShowOnboarding(false);
              selectResult(r);
            }}
            onExplore={() => setShowOnboarding(false)}
            onDraw={() => {
              setShowOnboarding(false);
              setDrawRequest((n) => n + 1);
            }}
          />
        )}
        <div className={`s2${v4 || v5 ? " v4" : ""}${v5 ? ` v5 pv-${modeParcours}` : ""}`}>
          <header className="s2-top">
            <div className="s2-brand">
              <img src={terraLogo} alt="Terra" className="s2-logo-terra" />
              <a
                href="https://vca.euratechnologies.com/"
                target="_blank"
                rel="noopener noreferrer"
                title="Vibe Coding Arena II, EuraTechnologies Lille"
              >
                <img src={byLaLineaLogo} alt="by La Linea" className="s2-logo-linea" />
              </a>
            </div>
            <div className="s2-search">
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
                    <ul className="search-dropdown">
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
            </div>
            <div className="s2-actions">
              <button type="button" className="s2-ghost" onClick={() => askAssistant("")} aria-label="Poser une question">
                <MessageSquareText size={16} />
                <span>Poser une question</span>
              </button>
              <button
                type="button"
                className="s2-primary"
                aria-label="Télécharger le rapport PDF"
                onClick={() => void handleExportPdf()}
                disabled={!dataReady || exportingPdf}
              >
                {exportingPdf ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />}
                <span>Rapport PDF</span>
              </button>
            </div>
          </header>

          <div className="s2-body">
            <section className="s2-map app-map" aria-label="Carte">
              <section className="map-section" aria-label="Carte des parcelles">
                  <SearchMap
                    target={target}
                    selectedParcels={selectedParcels}
                    savedParcels={savedParcelFeatures}
                    onSelectParcel={handleSelectParcel}
                    onCreateCustomParcel={handleCreateCustomParcel}
                    masqueDroite={modeParcours === "v6" && v5 && typeof window !== "undefined" && window.innerWidth > 900 ? 490 : 0}
                    drawRequest={drawRequest}
                  />
                </section>
            </section>

            <main className="s2-page">
              {v5 ? v5Page : v4 ? v4Page : !activeParcel ? (
                <div className="s2-empty">
                  <span className="s2-kicker">Culture mixte</span>
                  <h1>Cliquez sur votre champ.</h1>
                  <p>
                    TERRA lit le sol et le climat de la parcelle, puis vous dit quelles cultures associer, ce que vous y
                    gagnez et comment les semer.
                  </p>
                  <ol className="s2-steps">
                    <li>
                      <span>
                        <strong>Cherchez votre commune</strong> dans la barre du haut.
                      </span>
                    </li>
                    <li>
                      <span>
                        <strong>Cliquez sur votre champ</strong> sur la carte, ou tracez-le avec le crayon.
                      </span>
                    </li>
                    <li>
                      <span>
                        <strong>Lisez votre fiche</strong> : verdict, gain, aides, semis.
                      </span>
                    </li>
                  </ol>
                </div>
              ) : recommendation && !recommendation.top_associations.length ? (
                <div className="s2-loading">
                  <h2>Aucune culture mixte adaptée à ce champ</h2>
                  <p>Le sol ou le climat de cette parcelle ne convient à aucune des associations connues de TERRA.</p>
                </div>
              ) : !recommendation || !chosenAssoc ? (
                <div className="s2-loading">
                  <Loader2 size={22} className="spin" />
                  <h2>Analyse de votre champ…</h2>
                  <p>Sol, climat et relief de la parcelle, puis les associations adaptées.</p>
                </div>
              ) : (
                <>
                  <FicheCard
                    key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                    assoc={chosenAssoc}
                    alternatives={recommendation.top_associations.slice(0, 3)}
                    profile={profile}
                    parcelHa={parcelHa}
                    terresArablesHa={Math.max(savedHa, parcelHa)}
                    commune={parcelCommuneState}
                    cultureActuelle={parcelTitle}
                    onChoose={(a) => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
                    onOpen={(page) => openDetail(page)}
                    onExport={() => void handleExportPdf()}
                    exporting={exportingPdf}
                    exportReady={dataReady}
                    hideMore
                  />
                  <section className="s2-details" aria-label="Détail">
                    <h3>Pour aller plus loin</h3>
                    {DETAILS_SITE.map((d) => {
                      const open = activePanel === d.id;
                      return (
                        <div key={d.id} id={`s2-detail-${d.id}`} className={`s2-detail ${open ? "is-open" : ""}`}>
                          <button
                            type="button"
                            className="s2-detail-head"
                            onClick={() => (open ? setActivePanel("fiche") : openDetail(d.id))}
                            aria-expanded={open}
                          >
                            <span>
                              <strong>{d.label}</strong>
                              <small>{d.desc}</small>
                            </span>
                            <ChevronDown size={18} />
                          </button>
                          {open && <div className="s2-detail-body">{detailContent(d.id)}</div>}
                        </div>
                      );
                    })}
                  </section>
                </>
              )}
            </main>
          </div>
        </div>
        {!(showOnboarding && !activeParcel) && <Assistant getDossier={getDossier} sujet={assistantSujet} />}
      </>
    );
  }

  return (
    <>
      {showOnboarding && !activeParcel && (
        <Onboarding
          v1={variant === "complet"}
          titre={variant === "complet" ? "Quelle culture mixte pour votre champ\u00a0?" : undefined}
          sousTitre={
            variant === "complet"
              ? "Trouvez votre parcelle : TERRA vous dit quelles cultures mixtes semer, ce que vous y gagnez et comment les conduire."
              : undefined
          }
          onPick={(r) => {
            setShowOnboarding(false);
            selectResult(r);
          }}
          onExplore={() => setShowOnboarding(false)}
          onDraw={() => {
            setShowOnboarding(false);
            setDrawRequest((n) => n + 1);
          }}
        />
      )}

      {/* Accueil plein écran (dialogue modal) : l'application derrière ne doit pas recevoir le focus clavier */}
      <div
        className={`app-shell ${mapOpen ? "" : "is-map-closed"} ${menuReduit ? "is-nav-closed" : ""} ${v1 ? "is-v1" : ""}`}
        inert={showOnboarding && !activeParcel ? true : undefined}
      >
        {menuReduit && (
          <>
            <div
              className="sb-edge-trigger"
              onMouseEnter={() => setNavPeek(true)}
              aria-hidden="true"
            />
            {!navPeek && (
              <button
                type="button"
                className="sb-reopen-btn"
                onClick={() => {
                  setNavOpen(true);
                  setNavPeek(false);
                }}
                title="Ré-ancrer le menu"
                aria-label="Ré-ancrer le menu"
              >
                <PanelLeftOpen size={16} />
              </button>
            )}
          </>
        )}
        <aside
          className={`app-sidebar ${!navOpen && navPeek ? "is-peek" : ""}`}
          aria-label="Navigation"
          onMouseLeave={() => setNavPeek(false)}
        >
          <div className="sb-brand">
            <div className="sb-brand-row">
              <div className="sb-logos">
                <img src={terraLogo} alt="Terra" className="sb-logo-terra" />
                <a
                  href="https://vca.euratechnologies.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sb-logo-linea-link"
                  title="Vibe Coding Arena II, EuraTechnologies Lille"
                >
                  <img src={byLaLineaLogo} alt="by La Linea" className="sb-logo-linea" />
                </a>
              </div>
              <button
                type="button"
                className="sb-toggle"
                onClick={() => {
                  setNavOpen((v) => !v);
                  setNavPeek(false);
                }}
                title={navOpen ? "Replier le menu" : "Épingler le menu"}
                aria-label={navOpen ? "Replier le menu" : "Épingler le menu"}
                aria-expanded={navOpen}
              >
                {navOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              </button>
            </div>
          </div>

          {(!v1 || activeParcel || savedParcels.length > 0) && (
          <div className="sb-parcel-wrap" {...(savedParcels.length > 0 ? menuParcelles.conteneur : {})}>
            <button
              type="button"
              className={`sb-parcel ${activeParcel ? "" : "is-empty"}`}
              onClick={(e) => {
                if (savedParcels.length > 0) menuParcelles.ouvrirAuClic(e);
                if (activeParcel) void openLeftPanel("info");
                else focusSearch();
              }}
              title={activeParcel ? `${parcelTitle} · ${parcelSub}` : "Aucune parcelle"}
              aria-haspopup={savedParcels.length > 0 ? "menu" : undefined}
              aria-expanded={savedParcels.length > 0 ? menuParcelles.ouvert : undefined}
            >
              <span className="sb-parcel-icon" aria-hidden="true">
                <MapPin size={15} />
              </span>
              <span className="sb-parcel-text">
                <strong>{activeParcel ? parcelTitle : "Aucune parcelle"}</strong>
                <small>{activeParcel ? parcelSub : "Cherchez ou cliquez sur la carte"}</small>
              </span>
              {savedParcels.length > 0 && (
                <ChevronDown size={14} className="sb-parcel-chevron" aria-hidden="true" />
              )}
            </button>

            {savedParcels.length > 0 && (
              <div className="sb-parcel-menu" role="menu" aria-label="Parcelles sauvegardées">
                <span className="sb-parcel-menu-head">Parcelles sauvegardées</span>
                {savedParcels.map((item) => {
                  const isActive = activeParcel && String(activeParcel.properties.id_parcel) === item.id;
                  return (
                    <div key={item.id} className={`sb-parcel-menu-row ${isActive ? "is-active" : ""}`}>
                      <button
                        type="button"
                        className="sb-parcel-menu-item"
                        role="menuitem"
                        aria-current={isActive ? "true" : undefined}
                        onClick={() => {
                          handleSelectSaved(item);
                          menuParcelles.fermer();
                        }}
                      >
                        <strong>{item.label}</strong>
                        <small>{item.surfaceHa.toFixed(2).replace(".", ",")} ha</small>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="sb-parcel-menu-remove"
                        onClick={() => handleRemoveSaved(item.id)}
                        aria-label={`Supprimer ${item.label}`}
                        title="Supprimer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}

          <nav className="sb-nav">
            {nav.map((group) => {
              const showItems = !group.collapsible || moreOpen || group.items.some((i) => i.id === activePanel);
              return (
              <div className="sb-group" key={group.label}>
                {group.collapsible ? (
                  <button
                    type="button"
                    className={`sb-group-label sb-group-toggle ${showItems ? "is-open" : ""}`}
                    onClick={() => setMoreOpen((v) => !v)}
                    aria-expanded={showItems}
                  >
                    {group.label}
                    <ChevronDown size={13} />
                  </button>
                ) : (
                  <span className="sb-group-label">{group.label}</span>
                )}
                {showItems && group.items.map((item) => {
                  const Icon = item.icon;
                  const disabled = isDisabled(item.id);
                  const active = activePanel === item.id;
                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        className={`sb-item ${active ? "is-active" : ""}`}
                        onClick={() => void openLeftPanel(item.id)}
                        disabled={disabled}
                        aria-current={active ? "page" : undefined}
                        title={item.label}
                      >
                        {calculating && active ? <Loader2 size={16} className="spin" /> : <Icon size={16} />}
                        <span>{item.label}</span>
                      </button>
                      {item.id === "doc" && active && (
                        <Suspense fallback={null}>
                          <DocumentationNav activeId={activeDocId} onSelect={setActiveDocId} />
                        </Suspense>
                      )}
                    </div>
                  );
                })}
              </div>
              );
            })}
          </nav>

          <div className="sb-foot">
            <button
              type="button"
              className="sb-item sb-assistant"
              onClick={() => askAssistant("")}
              title="Poser une question sur la parcelle"
            >
              <MessageSquareText size={16} />
              <span>Assistant</span>
            </button>
            {(!v1 || activeParcel) && (
            <button
              type="button"
              className="sb-pdf"
              onClick={() => void handleExportPdf()}
              disabled={!dataReady || exportingPdf}
              title={pdfError ? "Le rapport n'a pas pu être créé. Cliquez pour réessayer." : "Télécharger le rapport PDF"}
            >
              {exportingPdf ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />}
              <span aria-live="polite">
                {exportingPdf ? "Préparation…" : pdfError ? "Échec du PDF, réessayer" : "Télécharger le PDF"}
              </span>
            </button>
            )}
          </div>
        </aside>

        <main className="app-main">
          <header className="main-head">
            <div className="main-head-text">
              <h1 className="main-title">{meta.title}</h1>
            </div>
            <div className="main-head-actions">
              {activeParcel && chosenAssoc && activePanel !== "doc" && activePanel !== "info" && activePanel !== "reco" && (
                <div
                  className={`main-assoc-wrap ${assocMenuOpen ? "is-open" : ""}`}
                  onMouseEnter={openAssocMenu}
                  onMouseLeave={scheduleCloseAssocMenu}
                >
                  <button
                    type="button"
                    className="main-assoc"
                    onClick={() => setAssocMenuOpen((v) => !v)}
                    aria-expanded={assocMenuOpen}
                  >
                    <Sprout size={15} />
                    <span>{chosenAssoc.name}</span>
                    {recommendation && recommendation.top_associations.length > 0 && (
                      <ChevronDown size={14} className="main-assoc-chevron" aria-hidden="true" />
                    )}
                  </button>
                  {recommendation && recommendation.top_associations.length > 0 && (
                    <div className="main-assoc-menu" role="menu" aria-label="Recommandations de cultures mixtes">
                      <span className="main-assoc-menu-head">Cultures mixtes recommandées</span>
                      {recommendation.top_associations
                        .slice(0, assocMenuExpanded ? 8 : 3)
                        .map((a) => {
                          const isActive = a.id === chosenAssoc.id;
                          return (
                            <button
                              key={a.id}
                              type="button"
                              role="menuitem"
                              className={`main-assoc-menu-item ${isActive ? "is-active" : ""}`}
                              onClick={() => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
                            >
                              <strong>{a.name}</strong>
                              <small>{Math.round(a.score)} %</small>
                            </button>
                          );
                        })}
                      {recommendation.top_associations.length > 3 && (
                        <button
                          type="button"
                          className="main-assoc-menu-more"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAssocMenuExpanded((v) => !v);
                          }}
                        >
                          {assocMenuExpanded ? "Afficher moins" : "Afficher plus"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          <div className="left-content">
            {!activeParcel && activePanel !== "doc" ? (
              <GettingStarted steps={gettingStartedSteps} />
            ) : (
              <>
                  {activePanel === "doc" ? (
                    <Suspense fallback={null}>
                      <DocumentationSection activeId={activeDocId} />
                    </Suspense>
                  ) : !activeParcel ? null : activePanel === "fiche" && recommendation && !recommendation.top_associations.length ? (
                    <div className="s2-loading">
                      <h2>Aucune culture mixte adaptée à ce champ</h2>
                      <p>Le sol ou le climat de cette parcelle ne convient à aucune des associations connues de TERRA.</p>
                    </div>
                  ) : activePanel === "fiche" && recommendation && chosenAssoc ? (
                    <FicheCard
                      key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                      assoc={chosenAssoc}
                      alternatives={recommendation.top_associations.slice(0, 3)}
                      profile={profile}
                      parcelHa={parcelHa}
                      terresArablesHa={Math.max(savedHa, parcelHa)}
                      commune={parcelCommuneState}
                      cultureActuelle={parcelTitle}
                      onChoose={(a) => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
                      onOpen={(page) => void openLeftPanel(page)}
                      onExport={() => void handleExportPdf()}
                      exporting={exportingPdf}
                      exportReady={dataReady}
                    />
                  ) : activePanel === "decision" && recommendation && chosenAssoc ? (
                    <DecisionCard
                      key={`${activeParcel.properties.id_parcel}-${chosenAssoc.id}`}
                      assoc={chosenAssoc}
                      alternatives={recommendation.top_associations.slice(0, 3)}
                      profile={profile}
                      parcelHa={parcelHa}
                      terresArablesHa={Math.max(savedHa, parcelHa)}
                      onChoose={(a) => setPlanChoice({ kind: "mixte", score: a.score, item: a })}
                      onExport={() => void handleExportPdf()}
                      exporting={exportingPdf}
                      exportReady={dataReady}
                      onMore={() => void openLeftPanel("reco")}
                    />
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
                  ) : activePanel === "suivi" ? (
                    suiviPanel()
                  ) : activePanel === "reco" && recommendation ? (
                    <>
                      <RecommendationCard
                        result={recommendation}
                        selectedAssocId={chosenAssoc?.id}
                        onSelect={(assoc) => setPlanChoice({ kind: "mixte", score: assoc.score, item: assoc })}
                      />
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
                    <ItineraryCard profile={profile} result={recommendation} assoc={chosenAssoc} />
                  ) : activePanel === "climate" && profile ? (
                    <ClimateProjectionCard profile={profile} />
                  ) : activePanel === "compare" && recommendation && profile ? (
                    <ComparatorCard
                      profile={profile}
                      result={recommendation}
                      surfaceHa={parcelHa}
                      assoc={chosenAssoc}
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
              </>
            )}
          </div>
        </main>

        {!mapOpen && (
          <>
            <div
              className="map-edge-trigger"
              onMouseEnter={() => setMapPeek(true)}
              aria-hidden="true"
            />
            {!mapPeek && (
              <button
                type="button"
                className="map-reopen-btn"
                onClick={() => {
                  setMapOpen(true);
                  setMapPeek(false);
                }}
                title="Ré-ancrer la carte"
                aria-label="Ré-ancrer la carte"
              >
                <PanelRightOpen size={16} />
              </button>
            )}
          </>
        )}

        <section
          className={`app-map ${!mapOpen && mapPeek ? "is-peek" : ""}`}
          aria-label="Carte"
          aria-hidden={!mapOpen && !mapPeek}
          onMouseLeave={() => setMapPeek(false)}
        >
          <button
            type="button"
            className="map-collapse-btn"
            onClick={() => {
              setMapOpen((v) => !v);
              setMapPeek(false);
            }}
            title={mapOpen ? "Replier la carte" : "Ré-ancrer la carte"}
            aria-label={mapOpen ? "Replier la carte" : "Ré-ancrer la carte"}
          >
            {mapOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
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
                    <ul className="search-dropdown">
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
                    savedParcels={savedParcelFeatures}
                    onSelectParcel={handleSelectParcel}
                    onCreateCustomParcel={handleCreateCustomParcel}
                    drawRequest={drawRequest}
                  />
                </section>

          <div className="map-below">
            {activeParcel && selectedParcels.length > 1 && (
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
                  onRemoveSaved={handleRemoveSaved}
                />
          </div>
        </section>
      </div>
      {!(showOnboarding && !activeParcel) && <Assistant getDossier={getDossier} sujet={assistantSujet} />}
    </>
  );
}
