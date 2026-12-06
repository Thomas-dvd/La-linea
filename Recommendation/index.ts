/**
 * Point d'entrée du moteur de recommandation : tout ce que l'interface et le rapport PDF utilisent.
 */
export { recommendCrops, PLANTS, ASSOCIATIONS } from "./matcher";
export { scorePlant, ecocropTrapScore } from "./suitability";
export { computeWaterBalance, effectiveRain, kcAt } from "./waterBalance";
export {
  buildMultiYearRotation,
  rotationReturnPenalty,
  rotationPenaltyFromHistory,
  applyRotationPenalties,
  type RotationPlan,
  type RotationStep,
  type RotationPenalty,
} from "./rotation";
export {
  buildTechnicalItinerary,
  type TechnicalItinerary,
  type SeedingDensityItem,
} from "./itinerary";
export {
  estimateAssociationEconomics,
  estimatePureCropEconomics,
  estCouvertInterculture,
  estAssociationMaraichere,
  estChiffrable,
  principalIndex,
  partsSemees,
  agresteRegionalFactor,
  RETENTION_TYPE_PCT,
  type CultureSeuleMoteur,
  type AssociationEconomics,
  type SpeciesEconomicBreakdown,
} from "./economics";
export {
  projectParcelClimate,
  compareClimateHorizons,
  type ClimateHorizon,
  type ClimateProjectionComparison,
  type ProjectedAssociationDelta,
} from "./climateProjection";
export type {
  AssociationRecommendation,
  AssociationRule,
  CropScore,
  EcoCropRange,
  ParcelProfile,
  PlantSpec,
  RecommendationObjective,
  RecommendationOptions,
  RecommendationResult,
  WaterBalanceSummary,
} from "./types";
