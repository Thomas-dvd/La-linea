export { recommendCrops, PLANTS, ASSOCIATIONS } from "./matcher";
export { scorePlant, ecocropTrapScore } from "./suitability";
export { computeWaterBalance, effectiveRain, kcAt } from "./waterBalance";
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
