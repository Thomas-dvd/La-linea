import { buildTechnicalItinerary } from "./itinerary";
import { PLANTS } from "./matcher";
import { scorePlant } from "./suitability";
import type { AssociationRecommendation, ParcelProfile, PlantSpec } from "./types";
import { computeWaterBalance } from "./waterBalance";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

export interface CropEconomicRef {
  /** Rendement potentiel national Agreste (q/ha en grain, ou q MS/ha en fourrage) */
  baseYieldQha: number;
  /** Cours de référence FranceAgriMer / Euronext / ITAB (€/t) */
  priceEurPerT: number;
  /** Charges semences en culture pure (€/ha) */
  seedCostEurHa: number;
  /** Charges engrais de référence en culture pure (€/ha) */
  fertCostEurHa: number;
  /** Charges phytosanitaires de référence en culture pure (€/ha) */
  phytoCostEurHa: number;
  /** Récoltée en grain/biomasse marchande (faux pour couvert pur/compagne gélive) */
  harvestedForGrain: boolean;
}

/**
 * Références Agreste SAA (moyennes 2019–2023) & cours FranceAgriMer / Terres Inovia / ITAB.
 */
const CROP_ECONOMICS: Record<string, CropEconomicRef> = {
  ble_tendre: { baseYieldQha: 72, priceEurPerT: 215, seedCostEurHa: 95, fertCostEurHa: 210, phytoCostEurHa: 155, harvestedForGrain: true },
  ble_dur: { baseYieldQha: 58, priceEurPerT: 295, seedCostEurHa: 115, fertCostEurHa: 205, phytoCostEurHa: 150, harvestedForGrain: true },
  orge: { baseYieldQha: 68, priceEurPerT: 195, seedCostEurHa: 85, fertCostEurHa: 185, phytoCostEurHa: 135, harvestedForGrain: true },
  avoine: { baseYieldQha: 52, priceEurPerT: 190, seedCostEurHa: 75, fertCostEurHa: 130, phytoCostEurHa: 80, harvestedForGrain: true },
  seigle: { baseYieldQha: 54, priceEurPerT: 195, seedCostEurHa: 80, fertCostEurHa: 135, phytoCostEurHa: 75, harvestedForGrain: true },
  epeautre: { baseYieldQha: 46, priceEurPerT: 320, seedCostEurHa: 110, fertCostEurHa: 110, phytoCostEurHa: 60, harvestedForGrain: true },
  triticale: { baseYieldQha: 60, priceEurPerT: 195, seedCostEurHa: 85, fertCostEurHa: 165, phytoCostEurHa: 105, harvestedForGrain: true },
  mais: { baseYieldQha: 92, priceEurPerT: 205, seedCostEurHa: 185, fertCostEurHa: 225, phytoCostEurHa: 135, harvestedForGrain: true },
  sorgho: { baseYieldQha: 64, priceEurPerT: 195, seedCostEurHa: 115, fertCostEurHa: 155, phytoCostEurHa: 90, harvestedForGrain: true },
  millet: { baseYieldQha: 34, priceEurPerT: 310, seedCostEurHa: 70, fertCostEurHa: 95, phytoCostEurHa: 50, harvestedForGrain: true },
  sarrasin: { baseYieldQha: 18, priceEurPerT: 580, seedCostEurHa: 75, fertCostEurHa: 50, phytoCostEurHa: 30, harvestedForGrain: true },
  colza: { baseYieldQha: 35, priceEurPerT: 445, seedCostEurHa: 115, fertCostEurHa: 225, phytoCostEurHa: 195, harvestedForGrain: true },
  tournesol: { baseYieldQha: 25, priceEurPerT: 460, seedCostEurHa: 135, fertCostEurHa: 95, phytoCostEurHa: 105, harvestedForGrain: true },
  lin: { baseYieldQha: 21, priceEurPerT: 520, seedCostEurHa: 110, fertCostEurHa: 105, phytoCostEurHa: 95, harvestedForGrain: true },
  cameline: { baseYieldQha: 16, priceEurPerT: 590, seedCostEurHa: 75, fertCostEurHa: 65, phytoCostEurHa: 45, harvestedForGrain: true },
  chanvre: { baseYieldQha: 75, priceEurPerT: 175, seedCostEurHa: 145, fertCostEurHa: 95, phytoCostEurHa: 20, harvestedForGrain: true },
  pois: { baseYieldQha: 38, priceEurPerT: 265, seedCostEurHa: 135, fertCostEurHa: 35, phytoCostEurHa: 120, harvestedForGrain: true },
  feverole: { baseYieldQha: 36, priceEurPerT: 260, seedCostEurHa: 125, fertCostEurHa: 30, phytoCostEurHa: 105, harvestedForGrain: true },
  soja: { baseYieldQha: 29, priceEurPerT: 430, seedCostEurHa: 140, fertCostEurHa: 35, phytoCostEurHa: 110, harvestedForGrain: true },
  lupin_blanc: { baseYieldQha: 28, priceEurPerT: 320, seedCostEurHa: 120, fertCostEurHa: 30, phytoCostEurHa: 85, harvestedForGrain: true },
  lentille: { baseYieldQha: 14, priceEurPerT: 920, seedCostEurHa: 145, fertCostEurHa: 25, phytoCostEurHa: 70, harvestedForGrain: true },
  pois_chiche: { baseYieldQha: 17, priceEurPerT: 780, seedCostEurHa: 135, fertCostEurHa: 25, phytoCostEurHa: 75, harvestedForGrain: true },
  vesce: { baseYieldQha: 42, priceEurPerT: 155, seedCostEurHa: 85, fertCostEurHa: 20, phytoCostEurHa: 45, harvestedForGrain: true },
  luzerne: { baseYieldQha: 95, priceEurPerT: 150, seedCostEurHa: 120, fertCostEurHa: 40, phytoCostEurHa: 35, harvestedForGrain: true },
  trefle_blanc: { baseYieldQha: 45, priceEurPerT: 135, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  trefle_incarnat: { baseYieldQha: 48, priceEurPerT: 130, seedCostEurHa: 60, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  ray_grass: { baseYieldQha: 85, priceEurPerT: 135, seedCostEurHa: 75, fertCostEurHa: 95, phytoCostEurHa: 30, harvestedForGrain: true },
  dactyle: { baseYieldQha: 82, priceEurPerT: 135, seedCostEurHa: 80, fertCostEurHa: 90, phytoCostEurHa: 25, harvestedForGrain: true },
  phacelie: { baseYieldQha: 35, priceEurPerT: 90, seedCostEurHa: 55, fertCostEurHa: 10, phytoCostEurHa: 10, harvestedForGrain: false },
  moutarde: { baseYieldQha: 36, priceEurPerT: 90, seedCostEurHa: 45, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false },
};

function fallbackCropRef(spec: PlantSpec | undefined): CropEconomicRef {
  if (!spec) {
    return { baseYieldQha: 40, priceEurPerT: 220, seedCostEurHa: 95, fertCostEurHa: 110, phytoCostEurHa: 80, harvestedForGrain: true };
  }
  switch (spec.category) {
    case "cereale":
      return { baseYieldQha: 62, priceEurPerT: 205, seedCostEurHa: 90, fertCostEurHa: 175, phytoCostEurHa: 120, harvestedForGrain: true };
    case "legumineuse":
    case "proteagineux":
      return { baseYieldQha: 32, priceEurPerT: 300, seedCostEurHa: 125, fertCostEurHa: 30, phytoCostEurHa: 95, harvestedForGrain: true };
    case "oleagineux":
      return { baseYieldQha: 28, priceEurPerT: 450, seedCostEurHa: 120, fertCostEurHa: 150, phytoCostEurHa: 125, harvestedForGrain: true };
    case "couvert":
      return { baseYieldQha: 40, priceEurPerT: 110, seedCostEurHa: 55, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false };
    case "fourrage":
    case "prairie":
      return { baseYieldQha: 80, priceEurPerT: 140, seedCostEurHa: 85, fertCostEurHa: 80, phytoCostEurHa: 30, harvestedForGrain: true };
    default:
      // Maraîchage / diversification : valorisation exprimée en marge brute normalisée
      return { baseYieldQha: 140, priceEurPerT: 380, seedCostEurHa: 420, fertCostEurHa: 180, phytoCostEurHa: 160, harvestedForGrain: true };
  }
}

/**
 * Facteur régional Agreste simplifié selon latitude / longitude / altitude de la parcelle.
 */
export function agresteRegionalFactor(profile: ParcelProfile): {
  factor: number;
  zoneLabel: string;
} {
  const lat = profile.parcel.lat;
  const lon = profile.parcel.lon;
  const alt = profile.relief_and_environment.altitude_m ?? 120;

  if (alt >= 500) {
    return { factor: 0.84, zoneLabel: "Agreste · Zone de montagne (> 500 m)" };
  }
  if (lat >= 48.0 && lon >= 0.5 && lon <= 4.5) {
    return { factor: 1.12, zoneLabel: "Agreste · Bassin parisien & Hauts-de-France" };
  }
  if (lat >= 47.0 && lon < 0.5) {
    return { factor: 1.05, zoneLabel: "Agreste · Grand Ouest & Bretagne" };
  }
  if (lat < 44.5 && lon >= 3.2) {
    return { factor: 0.86, zoneLabel: "Agreste · Arc méditerranéen" };
  }
  if (lat < 45.8 && lon < 3.2) {
    return { factor: 0.94, zoneLabel: "Agreste · Sud-Ouest & Aquitaine" };
  }
  return { factor: 1.0, zoneLabel: "Agreste · Centre / Grand Est" };
}

export interface SpeciesEconomicBreakdown {
  speciesId: string;
  commonName: string;
  role: string;
  harvested: boolean;
  sharePct: number;
  pureYieldQha: number;
  mixYieldQha: number;
  waterRetentionPct: number;
  priceEurPerT: number;
  revenueEurHa: number;
}

export interface AssociationEconomics {
  associationId: string;
  associationName: string;
  agresteZone: string;
  agresteFactor: number;
  lerMid: number;
  speciesBreakdown: SpeciesEconomicBreakdown[];
  totalYieldQha: number;
  grossRevenueEurHa: number;
  costs: {
    seedsEurHa: number;
    fertilizerEurHa: number;
    phytoEurHa: number;
    sortingEurHa: number;
    mechanizationEurHa: number;
    totalOperationalEurHa: number;
  };
  grossMarginEurHa: number;
  grossMarginTotalEur: number;
  nSavingRatePct: number;
  pSavingRatePct: number;
  /** Coût de référence culture pure principale (pour situer les économies) */
  pureBaselineCosts: {
    fertilizerEurHa: number;
    phytoEurHa: number;
  };
}

/**
 * Croise le bilan hydrique FAO-33, les rendements départementaux/régionaux Agreste
 * et les cours de référence des matières premières pour estimer le rendement réel (q/ha)
 * et la marge brute (€/ha) de l'association sur cette parcelle.
 */
export function estimateAssociationEconomics(
  assoc: AssociationRecommendation,
  profile: ParcelProfile,
  surfaceHa: number,
  options: { irrigated?: boolean } = {},
): AssociationEconomics {
  const { factor: agresteFactor, zoneLabel: agresteZone } = agresteRegionalFactor(profile);
  const lerMid = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;
  const itinerary = buildTechnicalItinerary(assoc, profile);

  // Répartition des parts semées selon les rôles dans le mélange
  const rawWeights = assoc.species.map((s) => {
    const spec = PLANT_BY_ID.get(s.id);
    const roleLower = s.role.toLowerCase();
    if (roleLower.includes("gélive") || roleLower.includes("couvre-sol") || spec?.category === "couvert") {
      return 0.25;
    }
    if (spec?.category === "cereale" || spec?.category === "oleagineux") return 0.6;
    if (spec?.nitrogen_fixer) return 0.45;
    return 0.5;
  });

  // Normalise la quote-part marchande sur les espèces récoltées
  const harvestedFlags = assoc.species.map((s) => {
    const spec = PLANT_BY_ID.get(s.id);
    const ref = CROP_ECONOMICS[s.id] ?? fallbackCropRef(spec);
    const isFrostKilled = s.role.toLowerCase().includes("gélive");
    return !isFrostKilled && ref.harvestedForGrain;
  });

  const harvestedWeightSum =
    rawWeights.reduce((acc, w, i) => acc + (harvestedFlags[i] ? w : 0), 0) || 1;
  const totalWeightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;

  const speciesBreakdown: SpeciesEconomicBreakdown[] = assoc.species.map((s, idx) => {
    const spec = PLANT_BY_ID.get(s.id);
    const ref = CROP_ECONOMICS[s.id] ?? fallbackCropRef(spec);
    const harvested = harvestedFlags[idx];

    const wb = spec ? computeWaterBalance(profile, spec) : null;
    const waterRetentionPct = options.irrigated
      ? 98
      : Math.max(40, Math.min(100, wb?.yield_retention_pct ?? 85));

    const plantEval = spec ? scorePlant(spec, profile, { irrigated: options.irrigated }) : null;
    // Facteur sol + relief (hors eau déjà prise via FAO-33) borné entre 0.60 et 1.05
    const nonWaterScore = plantEval
      ? (plantEval.subscores.soil * 0.6 + plantEval.subscores.relief * 0.4) / 100
      : s.individual_score / 100;
    const soilReliefFactor = Math.max(0.6, Math.min(1.05, 0.55 + nonWaterScore * 0.5));

    const pureYieldQha =
      Math.round(ref.baseYieldQha * agresteFactor * (waterRetentionPct / 100) * soilReliefFactor * 10) / 10;

    const share = harvested ? rawWeights[idx] / harvestedWeightSum : 0;
    const mixYieldQha = harvested
      ? Math.round(pureYieldQha * share * lerMid * 10) / 10
      : 0;

    const revenueEurHa = Math.round((mixYieldQha / 10) * ref.priceEurPerT);

    return {
      speciesId: s.id,
      commonName: s.common_name,
      role: s.role,
      harvested,
      sharePct: Math.round((rawWeights[idx] / totalWeightSum) * 100),
      pureYieldQha,
      mixYieldQha,
      waterRetentionPct: Math.round(waterRetentionPct),
      priceEurPerT: ref.priceEurPerT,
      revenueEurHa,
    };
  });

  const totalYieldQha =
    Math.round(speciesBreakdown.reduce((acc, b) => acc + b.mixYieldQha, 0) * 10) / 10;
  const grossRevenueEurHa = speciesBreakdown.reduce((acc, b) => acc + b.revenueEurHa, 0);

  // Coûts de référence de la culture principale en pur + doses réelles en mélange
  const primaryId = assoc.species[0]?.id ?? "";
  const primarySpec = PLANT_BY_ID.get(primaryId);
  const primaryRef = CROP_ECONOMICS[primaryId] ?? fallbackCropRef(primarySpec);

  const nSavingRate = Math.min(0.62, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.6);
  const pSavingRate = Math.min(0.52, (assoc.synergy_breakdown.pest_protection / 100) * 0.5);

  const seedsEurHa = Math.round(
    assoc.species.reduce((acc, s, idx) => {
      const spec = PLANT_BY_ID.get(s.id);
      const ref = CROP_ECONOMICS[s.id] ?? fallbackCropRef(spec);
      // Dose réelle du mélange (~50-65 % en binaire, ~30-45 % si 3+ espèces)
      const doseRatio = Math.max(0.25, Math.min(0.85, rawWeights[idx]));
      return acc + ref.seedCostEurHa * doseRatio;
    }, 0),
  );

  const fertilizerEurHa = Math.round(primaryRef.fertCostEurHa * (1 - nSavingRate));
  const phytoEurHa = Math.round(primaryRef.phytoCostEurHa * (1 - pSavingRate));

  // Coût de triage réel basé sur le tonnage récolté (12 €/t si séparation mécanique nécessaire, 0 € sinon)
  const needsSorting = !itinerary.sortingAndSeparation.method.toLowerCase().includes("aucun");
  const totalTonnesHa = totalYieldQha / 10;
  const sortingEurHa = needsSorting ? Math.round(totalTonnesHa * 12) : 0;

  const doublePass = itinerary.sowingStrategy.toLowerCase().includes("double");
  const mechanizationEurHa = doublePass ? 130 : 115;

  const totalOperationalEurHa =
    seedsEurHa + fertilizerEurHa + phytoEurHa + sortingEurHa + mechanizationEurHa;
  const grossMarginEurHa = grossRevenueEurHa - totalOperationalEurHa;
  const grossMarginTotalEur = Math.round(grossMarginEurHa * surfaceHa);

  return {
    associationId: assoc.id,
    associationName: assoc.name,
    agresteZone,
    agresteFactor,
    lerMid,
    speciesBreakdown,
    totalYieldQha,
    grossRevenueEurHa,
    costs: {
      seedsEurHa,
      fertilizerEurHa,
      phytoEurHa,
      sortingEurHa,
      mechanizationEurHa,
      totalOperationalEurHa,
    },
    grossMarginEurHa,
    grossMarginTotalEur,
    nSavingRatePct: Math.round(nSavingRate * 100),
    pSavingRatePct: Math.round(pSavingRate * 100),
    pureBaselineCosts: {
      fertilizerEurHa: primaryRef.fertCostEurHa,
      phytoEurHa: primaryRef.phytoCostEurHa,
    },
  };
}
