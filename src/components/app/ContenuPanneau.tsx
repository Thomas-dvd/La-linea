/**
 * Contenu de la page ouverte dans la version complète et la version agriculteur : documentation,
 * fiche, décision, informations, recommandations, organisation, économie ou climat.
 * Fonction de rendu à conditions successives, dans l'ordre de priorité d'origine.
 */
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import ParcelCard from "../ParcelCard";
import RecommendationCard from "../RecommendationCard";
import AidesCard from "../AidesCard";
import ComparatorCard from "../ComparatorCard";
import SubsidiesCard from "../SubsidiesCard";
import RotationPlannerCard from "../RotationPlannerCard";
import ItineraryCard from "../ItineraryCard";
import SyntheseCard from "../SyntheseCard";
import ExploitationCard from "../ExploitationCard";
import DecisionCard from "../DecisionCard";
import FicheCard from "../FicheCard";
import ClimateProjectionCard from "../ClimateProjectionCard";
import type { RpgFeature } from "../../lib/data/rpg";
import { AucuneAssociation } from "./PageSite";
import { rendreSuivi } from "./SuiviPanneau";
import type { ContexteApp, LeftPanel } from "./contexteApp";
import "./PanneauxMobile.css";

export interface ProprietesContenuPanneau {
  ctx: ContexteApp;
  activePanel: LeftPanel;
  /** La page affiche des résultats du moteur */
  needsReco: boolean;
  /** La page est construite autour de l'association retenue */
  pageAssociation: boolean;
  /** Section de documentation, chargée à la demande */
  documentation: ReactNode;
  openLeftPanel: (p: LeftPanel) => void;
}

/** Pages centrées sur l'association retenue : fiche, décision, sécheresse, exploitation */
function pageAssociationRetenue(p: ProprietesContenuPanneau, parcel: RpgFeature): ReactNode | undefined {
  const { ctx, activePanel } = p;
  const { recommendation, chosenAssoc } = ctx;
  if (!recommendation || !chosenAssoc) return undefined;
  const key = `${parcel.properties.id_parcel}-${chosenAssoc.id}`;
  if (activePanel === "fiche")
    return (
      <FicheCard
        key={key}
        assoc={chosenAssoc}
        alternatives={recommendation.top_associations.slice(0, 3)}
        profile={ctx.profile}
        parcelHa={ctx.parcelHa}
        terresArablesHa={Math.max(ctx.savedHa, ctx.parcelHa)}
        commune={ctx.commune}
        cultureActuelle={ctx.parcelTitle}
        onChoose={ctx.choisir}
        onOpen={(page) => p.openLeftPanel(page)}
        onExport={ctx.exporter}
        exporting={ctx.exportingPdf}
        exportReady={ctx.dataReady}
      />
    );
  if (activePanel === "decision")
    return (
      <DecisionCard
        key={key}
        assoc={chosenAssoc}
        alternatives={recommendation.top_associations.slice(0, 3)}
        profile={ctx.profile}
        parcelHa={ctx.parcelHa}
        terresArablesHa={Math.max(ctx.savedHa, ctx.parcelHa)}
        onChoose={ctx.choisir}
        onExport={ctx.exporter}
        exporting={ctx.exportingPdf}
        exportReady={ctx.dataReady}
        onMore={() => p.openLeftPanel("reco")}
      />
    );
  return undefined;
}

/** Pages de résultats une fois le calcul prêt ; `null` si la page n'a rien à montrer */
function pageResultats(p: ProprietesContenuPanneau, parcel: RpgFeature): ReactNode {
  const { ctx, activePanel } = p;
  const { recommendation, chosenAssoc, profile, parcelHa } = ctx;
  const key = chosenAssoc ? `${parcel.properties.id_parcel}-${chosenAssoc.id}` : "";
  if (activePanel === "suivi") return rendreSuivi(ctx);
  if (activePanel === "reco" && recommendation)
    return (
      <>
        <RecommendationCard result={recommendation} selectedAssocId={chosenAssoc?.id} onSelect={ctx.choisir} />
      </>
    );
  if (activePanel === "synthese" && recommendation && chosenAssoc)
    return <SyntheseCard key={key} assoc={chosenAssoc} profile={profile} parcelHa={parcelHa} />;
  if (activePanel === "exploitation" && recommendation && chosenAssoc)
    return <ExploitationCard key={key} assoc={chosenAssoc} parcelHa={parcelHa} savedHa={ctx.savedHa} profile={profile} />;
  return pageAnalyses(p, key);
}

/** Suite des pages de résultats : rotation, itinéraire, climat, comparateur et aides */
function pageAnalyses(p: ProprietesContenuPanneau, key: string): ReactNode {
  const { ctx, activePanel } = p;
  const { recommendation, chosenAssoc, profile, parcelHa, parcelCoords } = ctx;
  if (activePanel === "rotation" && recommendation && profile)
    return <RotationPlannerCard profile={profile} result={recommendation} />;
  if (activePanel === "itinerary" && recommendation)
    return <ItineraryCard profile={profile} result={recommendation} assoc={chosenAssoc} />;
  if (activePanel === "climate" && profile) return <ClimateProjectionCard profile={profile} />;
  if (activePanel === "compare" && recommendation && profile)
    return <ComparatorCard profile={profile} result={recommendation} surfaceHa={parcelHa} assoc={chosenAssoc} />;
  if (activePanel === "subsidies")
    return (
      <>
        {chosenAssoc && <AidesCard key={key} assoc={chosenAssoc} parcelHa={parcelHa} />}
        {parcelCoords && <SubsidiesCard lat={parcelCoords[1]} lon={parcelCoords[0]} surfaceHa={parcelHa} />}
      </>
    );
  return null;
}

export function rendreContenuPanneau(p: ProprietesContenuPanneau): ReactNode {
  const { ctx, activePanel } = p;
  const { activeParcel, recommendation, chosenAssoc, profile } = ctx;
  if (activePanel === "doc") return p.documentation;
  if (!activeParcel) return null;
  if (p.pageAssociation && recommendation && !recommendation.top_associations.length) return <AucuneAssociation />;
  const retenue = pageAssociationRetenue(p, activeParcel);
  if (retenue !== undefined) return retenue;
  if (activePanel === "info")
    return (
      <ParcelCard
        parcel={activeParcel}
        profile={profile}
        profileLoading={ctx.profileLoading}
        pendingSources={ctx.pendingSources}
        onUpdateProfile={ctx.onUpdateProfile}
        onResetProfile={ctx.onResetProfile}
        isEdited={ctx.isProfileEdited}
      />
    );
  if (p.needsReco && (!recommendation || !profile))
    return (
      <section className="block-card empty-left-card">
        <Loader2 size={18} className="spin" />
        <span>Calcul agronomique en cours…</span>
      </section>
    );
  if (p.pageAssociation && !chosenAssoc)
    // L'association choisie n'est plus proposée après une modification du profil
    return (
      <section className="block-card empty-left-card">
        <span>Choisissez d'abord une culture mixte dans Recommandations.</span>
      </section>
    );
  return pageResultats(p, activeParcel);
}
