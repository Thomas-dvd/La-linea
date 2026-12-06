/**
 * Second site (fiche et parcours V4 à V10) : la parcelle à gauche, la fiche à droite,
 * le détail en volets. Rendu par App quand la version affiche la fiche.
 */
import { Suspense, type ComponentProps, type ComponentType, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { FileDown, Loader2, MessageSquareText } from "lucide-react";
import type { AssociationRecommendation, ParcelProfile, RecommendationResult } from "../../../Recommendation";
import type { RpgFeature } from "../../lib/data/rpg";
import type { Suivi } from "../../lib/suivi";
import type { assistantDossier } from "../../lib/assistantDossier";
import type { MapTarget } from "../SearchMap";
import type SearchMapComposant from "../SearchMap";
import Onboarding from "../Onboarding";
import Assistant, { askAssistant } from "../Assistant";
import Parcours, { type ModeParcours } from "../Parcours";
import BarreRecherche, { type useRecherche } from "../BarreRecherche";
import type { useEtapeParcours } from "../../hooks/useEtapeParcours";
import type { ContexteApp, LeftPanel } from "./contexteApp";
import { rendreDetailSite } from "./DetailSite";
import { rendrePageSite, rendrePageV4, type OngletDetail, type OngletV4 } from "./PageSite";
import terraLogo from "../../assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "../../assets/logos/by-la-linea-logo.svg";

interface ProprietesSiteFiche {
  ctx: ContexteApp;
  v4: boolean;
  v5: boolean;
  modeParcours: ModeParcours;
  activePanel: LeftPanel;
  setActivePanel: Dispatch<SetStateAction<LeftPanel>>;
  v4Tab: OngletV4;
  setV4Tab: Dispatch<SetStateAction<OngletV4>>;
  detailTab: OngletDetail | null;
  setDetailTab: Dispatch<SetStateAction<OngletDetail | null>>;
  champsSuivis: Suivi[];
  ouvrirSuivi: (sv: Suivi) => void;
  suiviCourant: Suivi | null;
  suiviPanel: () => ReactNode;
  parcours: ReturnType<typeof useEtapeParcours>;
  profile: ParcelProfile | null;
  parcelHa: number;
  savedHa: number;
  parcelCommuneState: string | null;
  activeParcel: RpgFeature | null;
  showOnboarding: boolean;
  setShowOnboarding: (v: boolean) => void;
  recherche: ReturnType<typeof useRecherche>;
  drawRequest: number;
  setDrawRequest: Dispatch<SetStateAction<number>>;
  dataReady: boolean;
  exportingPdf: boolean;
  handleExportPdf: () => Promise<void>;
  target: MapTarget;
  selectedParcels: RpgFeature[];
  savedParcelFeatures: RpgFeature[];
  handleSelectParcel: (parcel: RpgFeature) => void;
  handleCreateCustomParcel: (parcel: RpgFeature) => void;
  getDossier: () => ReturnType<typeof assistantDossier> | null;
  assistantSujet: string | null;
  /** Carte chargée à part (voir App) */
  SearchMap: ComponentType<ComponentProps<typeof SearchMapComposant>>;
  /** Dossier scientifique complet, chargé à la demande */
  DocumentationComplete: ComponentType;
}

export default function SiteFiche(p: Readonly<ProprietesSiteFiche>) {
  const {
    ctx,
    v4,
    v5,
    modeParcours,
    activePanel,
    setActivePanel,
    v4Tab,
    setV4Tab,
    detailTab,
    setDetailTab,
    champsSuivis,
    ouvrirSuivi,
    suiviCourant,
    suiviPanel,
    parcours,
    profile,
    parcelHa,
    savedHa,
    parcelCommuneState,
    activeParcel,
    showOnboarding,
    setShowOnboarding,
    recherche,
    drawRequest,
    setDrawRequest,
    dataReady,
    exportingPdf,
    handleExportPdf,
    target,
    selectedParcels,
    savedParcelFeatures,
    handleSelectParcel,
    handleCreateCustomParcel,
    getDossier,
    assistantSujet,
    SearchMap,
    DocumentationComplete,
  } = p;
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
  const detailContent = (id: LeftPanel) =>
    rendreDetailSite(
      id,
      ctx,
      <Suspense fallback={null}>
        <DocumentationComplete />
      </Suspense>,
    );
  const openDetail = (id: LeftPanel) => {
    setActivePanel(id);
    requestAnimationFrame(() =>
      document.getElementById(`s2-detail-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const DETAIL_TABS: { id: OngletDetail; label: string; panels: LeftPanel[] }[] = [
    { id: "sol", label: "Sol et climat", panels: ["info", "climate"] },
    { id: "cultures", label: "Autres associations", panels: ["reco"] },
    { id: "semis", label: "Semis et conduite", panels: ["itinerary", "rotation"] },
    { id: "argent", label: "Argent et PAC", panels: ["compare", "subsidies", "exploitation"] },
    { id: "sources", label: "Sources", panels: ["doc"] },
  ];
  const pageToTab = (page: LeftPanel): OngletDetail =>
    DETAIL_TABS.find((t) => t.panels.includes(page))?.id ?? "sol";
  const ouvrirDetail = (tab: OngletDetail) => {
    setDetailTab(tab);
    requestAnimationFrame(() =>
      document.getElementById("v4-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const pageV4 = () =>
    rendrePageV4({
      ctx,
      champsSuivis,
      ouvrirSuivi,
      v4Tab,
      setV4Tab,
      detailTab,
      setDetailTab,
      detailTabs: DETAIL_TABS,
      ouvrirDetail,
      pageToTab,
      detailContent,
    });
  const parcoursV5 = (parcel: RpgFeature, reco: RecommendationResult, assoc: AssociationRecommendation) => (
    <Parcours
      key={assoc.id}
      mode={modeParcours}
      etape={parcours.etape}
      onEtape={parcours.allerEtape}
      apres={parcours.apres}
      onApres={parcours.choisirApres}
      assoc={assoc}
      alternatives={reco.top_associations.slice(0, 3)}
      profile={profile}
      parcelHa={parcelHa}
      terresArablesHa={Math.max(savedHa, parcelHa)}
      commune={parcelCommuneState}
      parcelleId={String(parcel.properties.id_parcel)}
      onChoose={ctx.choisir}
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
              ? "Trouvez votre champ : TERRA vous dit quelles cultures associer, ce que vous pouvez y gagner (estimation), puis vous accompagne toute la saison."
              : undefined
          }
          onPick={(r) => {
            setShowOnboarding(false);
            recherche.choisir(r);
          }}
          onExplore={() => setShowOnboarding(false)}
          onDraw={() => {
            setShowOnboarding(false);
            setDrawRequest((n) => n + 1);
          }}
        />
      )}
      <div className={["s2", v4 || v5 ? "v4" : "", v5 ? "v5 pv-" + modeParcours : ""].filter(Boolean).join(" ")}>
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
            <BarreRecherche recherche={recherche} />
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
            {rendrePageSite({
              ctx,
              v4,
              v5,
              pageV4,
              parcours: parcoursV5,
              detailsSite: DETAILS_SITE,
              activePanel,
              setActivePanel,
              openDetail,
              detailContent,
            })}
          </main>
        </div>
      </div>
      {!(showOnboarding && !activeParcel) && <Assistant getDossier={getDossier} sujet={assistantSujet} />}
    </>
  );
}
