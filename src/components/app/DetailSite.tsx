/**
 * Contenu d'un volet de détail du second site (versions fiche, V4 et suivantes) : sol et climat,
 * associations, semis, économie, aides PAC, suivi ou documentation, selon la page demandée.
 */
import type { ReactNode } from "react";
import ParcelCard from "../ParcelCard";
import RecommendationCard from "../RecommendationCard";
import ItineraryCard from "../ItineraryCard";
import ComparatorCard from "../ComparatorCard";
import RotationPlannerCard from "../RotationPlannerCard";
import ClimateProjectionCard from "../ClimateProjectionCard";
import ExploitationCard from "../ExploitationCard";
import AidesCard from "../AidesCard";
import SubsidiesCard from "../SubsidiesCard";
import { rendreSuivi } from "./SuiviPanneau";
import type { ContexteApp, LeftPanel } from "./contexteApp";

/** Volets qui ne dépendent que du profil et des associations calculées */
function detailCalcule(id: LeftPanel, ctx: ContexteApp): ReactNode {
  const { profile, recommendation, chosenAssoc, parcelHa, parcelCoords } = ctx;
  if (!recommendation || !profile) return null;
  if (id === "reco")
    return (
      <>
        <RecommendationCard result={recommendation} selectedAssocId={chosenAssoc?.id} onSelect={ctx.choisir} />
      </>
    );
  if (id === "itinerary") return <ItineraryCard profile={profile} result={recommendation} assoc={chosenAssoc} />;
  if (id === "compare") return <ComparatorCard profile={profile} result={recommendation} surfaceHa={parcelHa} assoc={chosenAssoc} />;
  if (id === "rotation") return <RotationPlannerCard profile={profile} result={recommendation} />;
  if (id === "climate") return <ClimateProjectionCard profile={profile} />;
  if (id === "exploitation" && chosenAssoc)
    return <ExploitationCard assoc={chosenAssoc} parcelHa={parcelHa} savedHa={ctx.savedHa} profile={profile} />;
  if (id === "subsidies")
    return (
      <>
        {chosenAssoc && <AidesCard assoc={chosenAssoc} parcelHa={parcelHa} />}
        {parcelCoords && <SubsidiesCard lat={parcelCoords[1]} lon={parcelCoords[0]} surfaceHa={parcelHa} />}
      </>
    );
  return null;
}

/** Contenu du volet `id` ; `documentation` est la documentation complète, chargée à la demande */
export function rendreDetailSite(id: LeftPanel, ctx: ContexteApp, documentation: ReactNode): ReactNode {
  const { activeParcel } = ctx;
  if (!activeParcel) return null;
  if (id === "info")
    return (
      <ParcelCard
        parcel={activeParcel}
        profile={ctx.profile}
        profileLoading={ctx.profileLoading}
        pendingSources={ctx.pendingSources}
        onUpdateProfile={ctx.onUpdateProfile}
        onResetProfile={ctx.onResetProfile}
        isEdited={ctx.isProfileEdited}
      />
    );
  if (id === "doc") return documentation;
  if (!ctx.recommendation || !ctx.profile) return <p className="s2-muted">Calcul en cours…</p>;
  if (id === "suivi") return rendreSuivi(ctx);
  return detailCalcule(id, ctx);
}
