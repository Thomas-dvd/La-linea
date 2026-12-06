/**
 * Contexte partagé par les fonctions de rendu des pages de l'application : la parcelle affichée,
 * son profil, les associations calculées et les actions de l'en-tête (choix, export PDF, suivi).
 * Construit une fois par rendu dans App, puis transmis tel quel aux pages.
 */
import type { AssociationRecommendation, ParcelProfile, RecommendationResult } from "../../../Recommendation";
import type { RpgFeature } from "../../lib/data/rpg";
import type { Suivi } from "../../lib/suivi";

/** Pages de l'application (menu latéral et volets de détail) */
export type LeftPanel =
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

export interface ContexteApp {
  activeParcel: RpgFeature | null;
  profile: ParcelProfile | null;
  profileLoading: boolean;
  pendingSources: string[];
  isProfileEdited: boolean;
  recommendation: RecommendationResult | null;
  chosenAssoc: AssociationRecommendation | null;
  parcelHa: number;
  savedHa: number;
  parcelCoords: [number, number] | null;
  parcelTitle: string;
  commune: string | null;
  exportingPdf: boolean;
  dataReady: boolean;
  /** Retient une association (choix dans la fiche, le menu ou la liste) */
  choisir: (a: AssociationRecommendation) => void;
  /** Lance l'export du rapport PDF */
  exporter: () => void;
  onUpdateProfile: (p: ParcelProfile) => void;
  onResetProfile: () => void;
  /** Suivi de saison du champ affiché */
  parcelId: string | null;
  suiviCourant: Suivi | null;
  suiviAssoc: AssociationRecommendation | null;
  changerSuivi: (sv: Suivi) => void;
  arreterSuivi: () => void;
  seLancer: () => void;
}
