import type { CropScore, EcoCropRange, ParcelProfile, PlantSpec } from "./types";
import { computeWaterBalance } from "./waterBalance";

/**
 * Courbe trapézoïdale FAO EcoCrop :
 * - 100 dans [opt_min, opt_max]
 * - décroissance linéaire dans [abs_min, opt_min] et [opt_max, abs_max]
 * - 0 hors bornes absolues
 */
export function ecocropTrapScore(value: number, range: EcoCropRange): number {
  if (!Number.isFinite(value)) return 70;
  if (value >= range.opt_min && value <= range.opt_max) return 100;
  if (value < range.abs_min || value > range.abs_max) return 0;
  if (value < range.opt_min) {
    const span = range.opt_min - range.abs_min;
    return span > 0 ? Math.round(((value - range.abs_min) / span) * 100) : 0;
  }
  const span = range.abs_max - range.opt_max;
  return span > 0 ? Math.round(((range.abs_max - value) / span) * 100) : 0;
}

function textureCategory(clay: number | null, sand: number | null): "leger" | "equilibre" | "lourd" | null {
  if (clay == null || sand == null) return null;
  if (sand >= 55) return "leger";
  if (clay >= 35) return "lourd";
  return "equilibre";
}

function avg(nums: number[]): number {
  return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 70;
}

const RPG_CODE_FAMILY: Record<string, string> = {
  BTH: "Poaceae",
  BDH: "Poaceae",
  ORH: "Poaceae",
  ORP: "Poaceae",
  MIS: "Poaceae",
  AVH: "Poaceae",
  AVP: "Poaceae",
  SGL: "Poaceae",
  TRH: "Poaceae",
  SOG: "Poaceae",
  CZH: "Brassicaceae",
  CZP: "Brassicaceae",
  MOUT: "Brassicaceae",
  TRN: "Asteraceae",
  POI: "Fabaceae",
  FEV: "Fabaceae",
  SOJ: "Fabaceae",
  LUZ: "Fabaceae",
  TRE: "Fabaceae",
  LEN: "Fabaceae",
  PCH: "Fabaceae",
  HAR: "Fabaceae",
  PDT: "Solanaceae",
  TOM: "Solanaceae",
  BET: "Amaranthaceae",
  LIN: "Linaceae",
};

const XEROPHYTIC_ASPHYXIA_SENSITIVE = new Set([
  "pois_chiche",
  "lentille",
  "luzerne",
  "sainfoin",
  "lupin_blanc",
  "ail",
  "oignon",
  "lavande",
  "mais",
  "haricot",
  "pomme_de_terre",
  "tomate",
  "pois",
  "colza",
  "tournesol",
  "chanvre",
  "ble_dur",
  "orge",
]);

function inferFamilyFromCrop(code?: string | null, label?: string | null, explicit?: string | null): string | null {
  if (explicit) return explicit;
  const c = (code ?? "").trim().toUpperCase();
  if (c && RPG_CODE_FAMILY[c]) return RPG_CODE_FAMILY[c];
  const lbl = (label ?? "").toLowerCase();
  if (!lbl) return null;
  if (lbl.includes("blé") || lbl.includes("orge") || lbl.includes("maïs") || lbl.includes("seigle") || lbl.includes("avoine")) {
    return "Poaceae";
  }
  if (lbl.includes("colza") || lbl.includes("moutarde") || lbl.includes("chou")) return "Brassicaceae";
  if (lbl.includes("tournesol")) return "Asteraceae";
  if (lbl.includes("pois") || lbl.includes("féverole") || lbl.includes("soja") || lbl.includes("luzerne") || lbl.includes("trèfle")) {
    return "Fabaceae";
  }
  return null;
}

const SENSITIVE_RETURN_FAMILIES = new Set(["Fabaceae", "Brassicaceae", "Solanaceae", "Asteraceae"]);

/**
 * Calcule la température moyenne sur les mois actifs de la culture (semis -> récolte)
 * à partir de `monthly_mean_c` (12 valeurs jan..déc). Repli sur `annual_mean_c`.
 */
export function growingSeasonMeanTemp(
  plant: PlantSpec,
  monthlyMeanC: (number | null)[] | undefined,
  annualMeanC: number | null,
): number | null {
  if (!monthlyMeanC || monthlyMeanC.length < 12 || !plant.sowing_months.length || !plant.harvest_months.length) {
    return annualMeanC;
  }

  let start = plant.sowing_months[0];
  let end = plant.harvest_months[plant.harvest_months.length - 1];
  if (plant.season === "ete") {
    start = Math.min(...plant.sowing_months);
    end = Math.max(...plant.harvest_months);
  } else if (plant.season === "hiver") {
    // Pour les cultures d'hiver (vernalisation hivernale), la croissance active
    // comparée aux bornes EcoCrop TOPMN..TOPMX s'effectue de mars jusqu'à la récolte.
    start = Math.min(...plant.sowing_months) <= 5 ? Math.min(...plant.sowing_months) : 3;
    const summerHarvest = plant.harvest_months.filter((mo) => mo >= 5);
    end = summerHarvest.length ? Math.max(...summerHarvest) : 10;
  }

  const activeMonths: number[] = [];
  let m = start;
  for (let i = 0; i < 12; i++) {
    activeMonths.push(m);
    if (m === end) break;
    m = (m % 12) + 1;
  }

  const temps = activeMonths
    .map((mo) => monthlyMeanC[mo - 1])
    .filter((v): v is number => v != null && Number.isFinite(v));

  if (!temps.length) return annualMeanC;
  return Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 10) / 10;
}

/** Évalue l'aptitude pédoclimatique d'une plante sur un profil de parcelle (0–100). */
export function scorePlant(
  plant: PlantSpec,
  profile: ParcelProfile,
  opts: { irrigated?: boolean } = {},
): CropScore {
  const irrigated = Boolean(opts.irrigated);
  const warnings: string[] = [];
  const criticalScores: number[] = [];

  // 1. Sol
  const soilParts: number[] = [];
  if (profile.soil.ph != null) {
    const sPh = ecocropTrapScore(profile.soil.ph, plant.ecocrop.ph);
    soilParts.push(sPh);
    criticalScores.push(sPh);
    if (sPh < 45) warnings.push(`pH (${profile.soil.ph}) peu adapté`);
  }

  const tex = textureCategory(profile.soil.texture.clay_pct, profile.soil.texture.sand_pct);
  if (tex) {
    const ok = plant.ecocrop.preferred_textures.includes(tex);
    soilParts.push(ok ? 100 : 60);
    if (!ok) warnings.push(`Texture (${tex}) non optimale`);
  }

  if (profile.soil.drainage.class) {
    const ok = plant.ecocrop.accepted_drainage.includes(profile.soil.drainage.class);
    let sDrain = 100;
    if (!ok) {
      if (profile.soil.drainage.hydromorphic) {
        if (
          XEROPHYTIC_ASPHYXIA_SENSITIVE.has(plant.id) ||
          (plant.drought_tolerance === "elevee" && (plant.root_type === "pivotante" || plant.root_type === "bulbe"))
        ) {
          sDrain = 15;
          criticalScores.push(sDrain);
          warnings.push("Très sensible à l'hydromorphie / asphyxie racinaire");
        } else if (plant.ecocrop.preferred_textures.includes("lourd")) {
          sDrain = 50;
          warnings.push("Tolérance moyenne à l'excès d'eau");
        } else {
          sDrain = 25;
          criticalScores.push(sDrain);
          warnings.push("Sensible à l'hydromorphie");
        }
      } else {
        sDrain = 65;
      }
    }
    soilParts.push(sDrain);
  }

  if (profile.soil.depth_and_stoniness.coarse_fragments_pct != null) {
    const cf = profile.soil.depth_and_stoniness.coarse_fragments_pct;
    soilParts.push(cf > 25 && plant.root_depth === "profonde" ? 60 : 95);
  }

  const soilScore = avg(soilParts);

  // 2. Climat (température sur la vraie saison de croissance)
  const climateParts: number[] = [];
  const seasonTemp = growingSeasonMeanTemp(
    plant,
    profile.climate.temperatures.monthly_mean_c,
    profile.climate.temperatures.annual_mean_c,
  );
  if (seasonTemp != null) {
    const sTemp = ecocropTrapScore(seasonTemp, plant.ecocrop.temp_c);
    climateParts.push(sTemp);
    criticalScores.push(sTemp);
    if (sTemp < 45) warnings.push(`Température de saison (${seasonTemp} °C) limite`);
  }

  if (profile.climate.precipitation.annual_mm != null) {
    let sRain = ecocropTrapScore(profile.climate.precipitation.annual_mm, plant.ecocrop.rain_mm);
    if (irrigated && profile.climate.precipitation.annual_mm < plant.ecocrop.rain_mm.opt_min) {
      sRain = Math.max(sRain, 85);
    }
    climateParts.push(sRain);
    criticalScores.push(sRain);
    if (sRain < 45) warnings.push(`Pluviométrie (${profile.climate.precipitation.annual_mm} mm) limite`);
  }

  const water = computeWaterBalance(profile, plant);

  if (water != null) {
    if (!irrigated) {
      const sWater = water.yield_retention_pct;
      climateParts.push(sWater);
      if (sWater < 45) criticalScores.push(sWater);
      if (water.irrigation_needed_mm > 60 && sWater < 80) {
        const peak = water.peak_month ? ` (pic ${water.peak_month})` : "";
        warnings.push(`Déficit hydrique FAO-56 : ${water.irrigation_needed_mm} mm${peak}`);
      }
    } else {
      climateParts.push(95);
    }
  } else if (profile.climate.evapotranspiration.summer_deficit_mm != null) {
    const def = profile.climate.evapotranspiration.summer_deficit_mm;
    const maxDry = profile.climate.evapotranspiration.max_consecutive_dry_days ?? 0;
    const isSummerExposed = plant.season === "ete" || (plant.season === "vivace" && plant.drought_tolerance === "faible");
    if (!irrigated && def > 150 && isSummerExposed) {
      let sDrought = 95;
      if (plant.drought_tolerance === "faible") {
        const t = Math.min(1, Math.max(0, (def - 150) / (320 - 150)));
        sDrought = Math.round(75 - t * (75 - 12));
        if (maxDry > 25) sDrought = Math.min(sDrought, 24);
        if (sDrought < 30) criticalScores.push(sDrought);
        if (sDrought < 55) warnings.push("Sensible au déficit hydrique estival (sans irrigation)");
      } else if (plant.drought_tolerance === "moderee") {
        if (def > 180) {
          const t = Math.min(1, Math.max(0, (def - 180) / (350 - 180)));
          sDrought = Math.round(85 - t * (85 - 40));
          if (sDrought < 55) warnings.push("Déficit hydrique estival contraignant");
        } else {
          sDrought = 85;
        }
      } else {
        sDrought = 92;
      }
      climateParts.push(sDrought);
    } else {
      climateParts.push(95);
    }
  }

  if (profile.climate.frost.frost_days_per_year != null || profile.climate.temperatures.annual_mean_c != null) {
    const fd = profile.climate.frost.frost_days_per_year ?? 0;
    const tAnn = profile.climate.temperatures.annual_mean_c ?? 12;
    const ffd = profile.climate.frost.frost_free_days ?? 200;

    if (plant.season === "hiver" && fd > 35 && plant.frost_tolerance === "sensible") {
      climateParts.push(20);
      criticalScores.push(20);
      warnings.push("Risque de gel hivernal");
    } else if (
      (fd > 45 || tAnn < 9.0) &&
      plant.frost_tolerance === "sensible" &&
      (ffd < 160 || (seasonTemp != null && seasonTemp < plant.ecocrop.temp_c.opt_min))
    ) {
      const sCold = seasonTemp != null && seasonTemp < plant.ecocrop.temp_c.opt_min - 2 ? 25 : 40;
      climateParts.push(sCold);
      if (sCold < 35) criticalScores.push(sCold);
      warnings.push("Saison trop courte ou fraîche pour cette espèce gélive");
    } else {
      climateParts.push(95);
    }
  }

  const climateScore = avg(climateParts);

  // 3. Relief
  let reliefScore = 95;
  if (profile.relief_and_environment.slope_pct != null) {
    const slope = profile.relief_and_environment.slope_pct;
    if (slope > 8) {
      reliefScore = plant.push_pull_role === "couvre_sol" || plant.category === "couvert" ? 100 : 65;
      if (reliefScore < 80) warnings.push(`Pente forte (${slope}%) : privilégier un couvert`);
    }
  }

  // 4. Rotation multi-annuelle (N-1 et retour sensible N-2)
  let rotationScore = 85;
  const prevFamily = inferFamilyFromCrop(
    profile.history.previous_crop.code_cultu,
    profile.history.previous_crop.label,
    profile.history.previous_crop.botanical_family,
  );
  const olderHist = profile.history.rotation_history.slice(1, 3);
  const olderSameSensitive = olderHist.find((h) => {
    const fam = inferFamilyFromCrop(h.code_cultu, h.label, null);
    return fam === plant.botanical_family && SENSITIVE_RETURN_FAMILIES.has(fam);
  });

  if (prevFamily && prevFamily === plant.botanical_family) {
    rotationScore = 35;
    warnings.push(`Même famille botanique que le précédent (${profile.history.previous_crop.label ?? prevFamily})`);
  } else if (olderSameSensitive) {
    rotationScore = 60;
    warnings.push(`Retour rapide (< 3 ans) après ${olderSameSensitive.label} (${olderSameSensitive.year})`);
  } else if (
    prevFamily &&
    ((prevFamily === "Poaceae" && plant.nitrogen_fixer) ||
      (prevFamily === "Fabaceae" && plant.botanical_family === "Poaceae"))
  ) {
    rotationScore = 100;
  } else if (prevFamily) {
    rotationScore = 90;
  }

  let globalScore = Math.round(soilScore * 0.35 + climateScore * 0.4 + reliefScore * 0.1 + rotationScore * 0.15);

  // Loi du minimum de Liebig continue : si minCritical < 45, plafonner la note globale
  if (criticalScores.length > 0) {
    const minCritical = Math.min(...criticalScores);
    if (minCritical < 45) {
      globalScore = Math.min(globalScore, Math.round(minCritical * 0.85 + 12));
    }
  }

  return {
    id: plant.id,
    common_name: plant.common_name,
    scientific_name: plant.scientific_name,
    botanical_family: plant.botanical_family,
    category: plant.category,
    score: globalScore,
    subscores: {
      soil: soilScore,
      climate: climateScore,
      relief: reliefScore,
      rotation: rotationScore,
    },
    water_balance: water,
    warnings,
  };
}
