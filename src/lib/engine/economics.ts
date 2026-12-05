import { CROP_BY_ID, CROPS, type Crop, type CropEconomics } from "./crops.js";
import type { Suitability } from "./suitability";

/** Hypothèses économiques de l'exploitation (modifiables par l'utilisateur). */
export interface Assumptions {
  crops: Record<string, CropEconomics>;
  energy: {
    /** kWh par m³ pompé et mis sous pression (enrouleur ≈ 0,5–0,8 ; pivot ≈ 0,3–0,5) */
    kWhPerM3: number;
    /** Prix de l'électricité €/kWh HT */
    pricePerKWh: number;
    /** Redevance prélèvement + abonnement réseau, €/m³ */
    waterFeePerM3: number;
  };
  /** Prix de l'azote minéral, €/kg N (économie après légumineuse) */
  nitrogenPricePerKg: number;
}

export function defaultAssumptions(): Assumptions {
  return {
    crops: Object.fromEntries(CROPS.map((c) => [c.id, { ...c.econ }])),
    energy: { kWhPerM3: 0.6, pricePerKWh: 0.2, waterFeePerM3: 0.08 },
    nitrogenPricePerKg: 1.15,
  };
}

/** Chocs appliqués pour les stress-tests. */
export interface Shocks {
  /** Sévérité de sécheresse 0–1 (0 = année normale) */
  drought: number;
  priceMultiplierByCrop: Record<string, number>;
  yieldMultiplierByCrop: Record<string, number>;
  energyPriceMultiplier: number;
}
export const NO_SHOCK: Shocks = { drought: 0, priceMultiplierByCrop: {}, yieldMultiplierByCrop: {}, energyPriceMultiplier: 1 };

export interface ParcelContext {
  parcelId: string;
  name: string;
  areaHa: number;
  irrigable: boolean;
  previousCropId?: string;
  currentCropId?: string;
  /** Culture imposée par l'exploitant */
  lockedCropId?: string;
  suitability: Record<string, Suitability>;
  /** Rendements réellement mesurés sur la parcelle (suivi), t/ha — priment sur la référence */
  measuredYields?: Record<string, number>;
}

export interface OptionEval {
  cropId: string;
  irrigated: boolean;
  /** t/ha par produit vendu */
  products: { cropId: string; yieldTPerHa: number; pricePerT: number }[];
  revenuePerHa: number;
  variableCostPerHa: number;
  waterM3PerHa: number;
  kWhPerHa: number;
  energyCostPerHa: number;
  marginPerHa: number;
  notes: string[];
  blocked: string | null;
}

const LEGUME_N_CREDIT_KG = 40;

/** Effet du précédent cultural. Renvoie un multiplicateur de rendement, un crédit azote et un éventuel blocage. */
export function rotationEffect(crop: Crop, previous?: Crop): { yieldMult: number; nCreditKg: number; block: string | null; note?: string } {
  if (!previous) return { yieldMult: 1, nCreditKg: 0, block: null };
  if (previous.id === crop.id) {
    if (crop.returnYears <= 1) return { yieldMult: 0.9, nCreditKg: 0, block: null, note: `${crop.label} sur ${crop.label} : −10 % (maladies du pied, adventices)` };
    return { yieldMult: 1, nCreditKg: 0, block: `Retour trop rapide : ${crop.label} demande ${crop.returnYears} ans entre deux cultures` };
  }
  const sameFamilyRisky = previous.family === crop.family && ["legumineuse", "oleagineux", "racine"].includes(crop.family);
  if (sameFamilyRisky && crop.returnYears >= 3) {
    return { yieldMult: 0.85, nCreditKg: 0, block: null, note: `Même famille que le précédent (${previous.label}) : risque sanitaire, −15 %` };
  }
  const prevFixes = previous.nFixing;
  if (prevFixes && (crop.family === "cereale_hiver" || crop.family === "cereale_ete" || crop.id === "colza")) {
    return { yieldMult: 1.08, nCreditKg: LEGUME_N_CREDIT_KG, block: null, note: `Précédent légumineuse : +8 % de rendement et ~${LEGUME_N_CREDIT_KG} kg N/ha économisés` };
  }
  if ((previous.id === "colza" || previous.family === "legumineuse") && crop.id.startsWith("ble")) {
    return { yieldMult: 1.05, nCreditKg: 0, block: null, note: "Bon précédent pour le blé : +5 %" };
  }
  return { yieldMult: 1, nCreditKg: 0, block: null };
}

/** Évalue une option (culture × irrigation) sur une parcelle, sous un jeu de chocs. */
export function evaluateOption(ctx: ParcelContext, cropId: string, irrigated: boolean, a: Assumptions, shocks: Shocks = NO_SHOCK): OptionEval {
  const crop = CROP_BY_ID[cropId];
  const suit = ctx.suitability[cropId];
  const prev = ctx.previousCropId ? CROP_BY_ID[ctx.previousCropId] : undefined;
  const rot = rotationEffect(crop, prev);
  const notes: string[] = [];
  if (rot.note) notes.push(rot.note);
  const blocked = rot.block ?? (suit?.blockers.length ? suit.blockers.join(" ; ") : null);

  const droughtLoss = crop.droughtSensitivity * shocks.drought * (irrigated ? 0.25 : 1);
  const yieldOf = (id: string, relative = 1): number => {
    const econ = a.crops[id] ?? CROP_BY_ID[id].econ;
    const measured = ctx.measuredYields?.[id];
    let y: number;
    if (measured != null && relative === 1) {
      y = measured;
    } else {
      const ref = irrigated && econ.irrigatedYieldTPerHa ? econ.irrigatedYieldTPerHa : econ.yieldTPerHa;
      y = ref * (suit ? suit.yieldFactor : 1);
    }
    return y * relative * rot.yieldMult * (1 - droughtLoss) * (shocks.yieldMultiplierByCrop[id] ?? 1);
  };
  const price = (id: string) => (a.crops[id] ?? CROP_BY_ID[id].econ).pricePerT * (shocks.priceMultiplierByCrop[id] ?? 1);

  const products = crop.components
    ? crop.components.map((c) => ({ cropId: c.cropId, yieldTPerHa: yieldOf(c.cropId, c.relativeYield), pricePerT: price(c.cropId) }))
    : (a.crops[cropId] ?? crop.econ).yieldTPerHa > 0
      ? [{ cropId, yieldTPerHa: yieldOf(cropId), pricePerT: price(cropId) }]
      : [];

  const econ = a.crops[cropId] ?? crop.econ;
  const revenue = products.reduce((s, p) => s + p.yieldTPerHa * p.pricePerT, 0);
  const nCredit = rot.nCreditKg * a.nitrogenPricePerKg;
  const variable = Math.max(0, econ.variableCostPerHa - nCredit);
  const irrigMm = irrigated ? (econ.irrigationMm ?? 0) * (1 + 0.4 * shocks.drought) : 0;
  const water = irrigMm * 10; // 1 mm sur 1 ha = 10 m³
  const kWh = water * a.energy.kWhPerM3;
  const energyCost = kWh * a.energy.pricePerKWh * shocks.energyPriceMultiplier + water * a.energy.waterFeePerM3;
  if (irrigated) notes.push(`Irrigation ${irrigMm.toFixed(0)} mm : ${Math.round(water)} m³/ha, ${Math.round(kWh)} kWh/ha`);
  return {
    cropId, irrigated, products, revenuePerHa: revenue, variableCostPerHa: variable,
    waterM3PerHa: water, kWhPerHa: kWh, energyCostPerHa: energyCost,
    marginPerHa: revenue - variable - energyCost, notes, blocked,
  };
}
