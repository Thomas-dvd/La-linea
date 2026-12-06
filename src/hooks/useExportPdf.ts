/**
 * Export du rapport PDF de la parcelle affichée : état du bouton (en cours, échec), préchargement
 * du générateur une fois le profil prêt, puis construction du rapport et de sa page « Votre décision ».
 */
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { recommendCrops, type ParcelProfile, type RecommendationResult } from "../../Recommendation";
import { centroidOf } from "../lib/geo";
import { detectParcelRegion, type DetectedRegion } from "../lib/data/subsidies";
import type { RpgFeature } from "../lib/data/rpg";
import { buildPlan, planSpec, type UnifiedRecommendation } from "../lib/plan3d";
import { useChargementDiffere } from "./useChargementDiffere";

/**
 * Générateur PDF (jsPDF et ses dépendances, environ 200 ko compressés) chargé à la demande :
 * il n'est utile qu'au clic sur « Rapport PDF » et ne doit pas retarder l'ouverture de l'application.
 * La promesse est gardée : un seul téléchargement, même après plusieurs exports.
 */
let modulesPdf: Promise<[typeof import("../../ReportPdf"), typeof import("../lib/decisionPdf")]> | null = null;
function chargerModulesPdf() {
  if (!modulesPdf) {
    modulesPdf = Promise.all([import("../../ReportPdf"), import("../lib/decisionPdf")]);
    // Échec réseau : on oublie la promesse pour qu'un nouveau clic retente le chargement
    modulesPdf.catch(() => {
      modulesPdf = null;
    });
  }
  return modulesPdf;
}

/**
 * Plan de semis en bandes de l'association retenue, pour la page « Votre décision » du rapport PDF :
 * au-delà de 2 % de pente, les bandes suivent les courbes de niveau (perpendiculaires à la pente).
 */
function planEnBandes(parcel: RpgFeature, choice: UnifiedRecommendation, profile: ParcelProfile | null) {
  const aspect = profile?.relief_and_environment.aspect_deg ?? null;
  const slope = profile?.relief_and_environment.slope_pct ?? 0;
  const bearing = aspect != null && slope > 2 ? (aspect + 90) % 180 : 0;
  return buildPlan(parcel.geometry, planSpec(choice), {}, bearing);
}

/** Lieu affiché dans le PDF : « Commune (dép.) - Région », ou la région seule. */
function libelleLieu(region: DetectedRegion): string {
  const commune = region.commune ? `${region.commune} (${region.departmentCode}) - ` : "";
  return commune + region.regionName;
}

interface ProprietesExportPdf {
  activeParcel: RpgFeature | null;
  profile: ParcelProfile | null;
  isProfileEdited: boolean;
  ensureProfile: (parcel: RpgFeature) => Promise<ParcelProfile>;
  /** Identifiant de la parcelle dont le profil est attendu ou chargé */
  idProfilCourant: () => string | undefined;
  recommendation: RecommendationResult | null;
  setRecommendation: Dispatch<SetStateAction<RecommendationResult | null>>;
  planChoice: UnifiedRecommendation | null;
  parcelHa: number;
  savedHa: number;
  /** Profil prêt : le bouton PDF devient actif */
  dataReady: boolean;
}

export function useExportPdf({
  activeParcel,
  profile,
  isProfileEdited,
  ensureProfile,
  idProfilCourant,
  recommendation,
  setRecommendation,
  planChoice,
  parcelHa,
  savedHa,
  dataReady,
}: ProprietesExportPdf) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const exportEnCours = useRef(false);
  // Profil prêt : on précharge le générateur pendant un moment calme
  useChargementDiffere(chargerModulesPdf, 1500, dataReady);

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
      if (!recommendation && idProfilCourant() === parcelId) setRecommendation(recs);
      // Association retenue : la même pour la page « Votre décision », le comparatif et les aides du rapport
      const assoc = planChoice?.kind === "mixte" ? planChoice.item : recs.top_associations[0];
      const doc = buildReportPdf({
        profile: activeProfile,
        recommendations: recs,
        geometry: activeParcel.geometry,
        surfaceHa: parcelHa,
        detectedRegion,
        association: assoc,
      });
      if (assoc) {
        addDecisionPage(doc, {
          assoc,
          profile: activeProfile,
          parcelHa,
          plan:
            planChoice?.kind === "mixte" && planChoice.item.id === assoc.id
              ? planEnBandes(activeParcel, planChoice, activeProfile)
              : null,
          terresArablesHa: Math.max(savedHa, parcelHa),
          // Somme des parcelles enregistrées : une hypothèse, pas une saisie (même réserve que la carte Aides PAC)
          surfaceExploitationConnue: false,
          lieu: detectedRegion ? libelleLieu(detectedRegion) : null,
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

  return { exportingPdf, pdfError, setPdfError, handleExportPdf };
}
