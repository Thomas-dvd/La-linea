import type { SiteDiagnostic } from "../types";
import type { Crop } from "./crops";
import { CROP_BY_ID } from "./crops";

export interface SuitabilityFactor {
  label: string;
  /** Multiplicateur appliqué au rendement de référence (0–1) */
  factor: number;
  detail: string;
}

export interface Suitability {
  cropId: string;
  /** 0–100 */
  score: number;
  /** Multiplicateur de rendement estimé (borné 0,5–1,05) */
  yieldFactor: number;
  irrigationNeeded: boolean;
  factors: SuitabilityFactor[];
  /** Raisons rédhibitoires (culture déconseillée) */
  blockers: string[];
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * Adéquation sol × climat × relief d'une culture — modèle à pénalités multiplicatives, explicable.
 * Ce n'est PAS un modèle de culture (type STICS) : il module un rendement de référence
 * selon des seuils agronomiques publiés. Les rendements réels saisis par l'exploitant le remplacent.
 */
export function assessCrop(crop: Crop, diag: SiteDiagnostic, irrigated: boolean): Suitability {
  const factors: SuitabilityFactor[] = [];
  const blockers: string[] = [];
  const r = crop.req;
  const { soil, climate, relief } = diag;

  if (crop.components) {
    // Association : la plus contraignante des composantes
    const parts = crop.components.map((c) => assessCrop(CROP_BY_ID[c.cropId], diag, irrigated));
    const worst = parts.reduce((a, b) => (a.score < b.score ? a : b));
    return { ...worst, cropId: crop.id, factors: worst.factors.map((f) => ({ ...f, detail: `${f.detail}` })), blockers: [...new Set(parts.flatMap((p) => p.blockers))] };
  }

  if (soil) {
    let f = 1;
    let d = `pH ${soil.ph.toFixed(1)} dans la plage ${r.phMin}–${r.phMax}`;
    if (soil.ph < r.phMin) {
      f = clamp(1 - (r.phMin - soil.ph) * 0.25, 0.4, 1);
      d = `pH ${soil.ph.toFixed(1)} trop acide (min ${r.phMin}) — chaulage à envisager`;
      if (soil.ph < r.phMin - 1) blockers.push(`Sol trop acide (pH ${soil.ph.toFixed(1)})`);
    } else if (soil.ph > r.phMax) {
      f = clamp(1 - (soil.ph - r.phMax) * 0.3, 0.4, 1);
      d = `pH ${soil.ph.toFixed(1)} trop basique (max ${r.phMax})`;
      if (soil.ph > r.phMax + 0.8) blockers.push(`Sol trop calcaire/basique (pH ${soil.ph.toFixed(1)})`);
    }
    factors.push({ label: "pH du sol", factor: f, detail: d });

    let t = 1;
    let td = `Texture ${soil.textureClass.toLowerCase()} adaptée`;
    if (soil.clayPct > r.clayMax) {
      t = clamp(1 - (soil.clayPct - r.clayMax) * 0.02, 0.6, 1);
      td = `Sol lourd (${soil.clayPct.toFixed(0)} % d'argile > ${r.clayMax} %) : implantation et ressuyage difficiles`;
    } else if (soil.sandPct > r.sandMax) {
      t = clamp(1 - (soil.sandPct - r.sandMax) * 0.02, 0.6, 1);
      td = `Sol filtrant (${soil.sandPct.toFixed(0)} % de sable > ${r.sandMax} %) : faible réserve utile`;
    }
    factors.push({ label: "Texture", factor: t, detail: td });

    // Engorgement : argile élevée + pluie hivernale forte
    if (climate && soil.clayPct > 35 && climate.annualRainMm > 850 && r.waterloggingTolerance < 0.35) {
      const w = 0.85 + r.waterloggingTolerance * 0.3;
      factors.push({ label: "Excès d'eau", factor: w, detail: `Sol argileux et pluviométrie élevée (${climate.annualRainMm.toFixed(0)} mm/an) : risque d'hydromorphie` });
    }
  }

  let irrigationNeeded = false;
  if (climate) {
    // Bilan hydrique saison de croissance
    const deficitRatio = climate.growingRainMm / Math.max(1, r.growingRainMin);
    let w = 1;
    let wd = `Pluie avril–sept. ${climate.growingRainMm.toFixed(0)} mm ≥ besoin indicatif ${r.growingRainMin} mm`;
    if (deficitRatio < 1) {
      const sensitivity = 1 - r.droughtTolerance;
      w = clamp(1 - (1 - deficitRatio) * (0.4 + sensitivity * 0.8), 0.35, 1);
      wd = `Pluie avril–sept. ${climate.growingRainMm.toFixed(0)} mm < besoin indicatif ${r.growingRainMin} mm`;
    }
    // Cultures d'été : déficit estival
    if (crop.season === "ete" && climate.summerDeficitMm > 250) {
      const extra = clamp(1 - ((climate.summerDeficitMm - 250) / 400) * (1 - r.droughtTolerance), 0.4, 1);
      w *= extra;
      wd += ` ; déficit estival ${climate.summerDeficitMm.toFixed(0)} mm`;
    }
    if (irrigated && crop.econ.irrigationMm) {
      wd += " — compensé par l'irrigation";
      w = Math.max(w, 0.97);
    } else if (w < 0.75 && crop.econ.irrigationMm) {
      irrigationNeeded = true;
    }
    factors.push({ label: "Alimentation en eau", factor: w, detail: wd });

    if (r.gddSummerMin) {
      const ratio = climate.gddSummerCrops / r.gddSummerMin;
      const g = ratio >= 1 ? 1 : clamp(ratio ** 2, 0.3, 1);
      factors.push({
        label: "Chaleur disponible",
        factor: g,
        detail: `${climate.gddSummerCrops.toFixed(0)} °C·j (base 6, avr–sept) pour ${r.gddSummerMin} requis`,
      });
      if (ratio < 0.75) blockers.push("Somme de températures insuffisante pour mûrir");
    }

    if (r.springFrostSensitive && climate.lastSpringFrostDoy != null && climate.lastSpringFrostDoy > 120) {
      factors.push({ label: "Gel tardif", factor: 0.92, detail: "Dernières gelées après le 30 avril : semis à décaler" });
    }
    if (crop.season !== "hiver" && climate.heatDaysPerYear > 12 && r.droughtTolerance < 0.5) {
      factors.push({ label: "Échaudage", factor: 0.93, detail: `${climate.heatDaysPerYear.toFixed(0)} j/an > 32 °C en mai–juillet` });
    } else if (crop.family === "cereale_hiver" && climate.heatDaysPerYear > 8) {
      factors.push({ label: "Échaudage", factor: 0.96, detail: `${climate.heatDaysPerYear.toFixed(0)} j/an > 32 °C en mai–juillet (remplissage du grain)` });
    }
  }

  if (relief) {
    let s = 1;
    let sd = `Pente ${relief.slopePct.toFixed(1)} % compatible`;
    if (relief.slopePct > r.slopeMax) {
      s = clamp(1 - (relief.slopePct - r.slopeMax) * 0.03, 0.6, 1);
      sd = `Pente ${relief.slopePct.toFixed(1)} % > ${r.slopeMax} % conseillés : érosion et mécanisation`;
    }
    factors.push({ label: "Relief", factor: s, detail: sd });
  }

  const product = factors.reduce((p, f) => p * f.factor, 1);
  const yieldFactor = clamp(product, 0.5, 1.05);
  const score = Math.round(clamp(product, 0, 1) * 100);
  return { cropId: crop.id, score, yieldFactor, irrigationNeeded, factors, blockers };
}
