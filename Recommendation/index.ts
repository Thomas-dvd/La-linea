export { recommendCrops, PLANTS, ASSOCIATIONS } from "./matcher";
export { scorePlant, ecocropTrapScore } from "./suitability";
export { computeWaterBalance, effectiveRain, kcAt } from "./waterBalance";
export { buildMultiYearRotation, type RotationPlan, type RotationStep } from "./rotation";
export {
  buildTechnicalItinerary,
  type TechnicalItinerary,
  type SeedingDensityItem,
} from "./itinerary";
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
