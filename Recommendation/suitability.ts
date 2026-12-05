import type { CropScore, EcoCropRange, ParcelProfile, PlantSpec } from "./types";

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
    start = Math.max(...plant.sowing_months);
    end = Math.min(...plant.harvest_months);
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
export function scorePlant(plant: PlantSpec, profile: ParcelProfile): CropScore {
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
    const sDrain = ok ? 100 : profile.soil.drainage.hydromorphic ? 20 : 60;
    soilParts.push(sDrain);
    if (!ok && profile.soil.drainage.hydromorphic) {
      criticalScores.push(sDrain);
      warnings.push("Sensible à l'hydromorphie");
    }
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
    const sRain = ecocropTrapScore(profile.climate.precipitation.annual_mm, plant.ecocrop.rain_mm);
    climateParts.push(sRain);
    criticalScores.push(sRain);
    if (sRain < 45) warnings.push(`Pluviométrie (${profile.climate.precipitation.annual_mm} mm) limite`);
  }

  if (profile.climate.evapotranspiration.summer_deficit_mm != null) {
    const def = profile.climate.evapotranspiration.summer_deficit_mm;
    if (def > 200 && plant.season === "ete") {
      const sDrought =
        plant.drought_tolerance === "elevee" ? 95 : plant.drought_tolerance === "moderee" ? 65 : 30;
      climateParts.push(sDrought);
      if (sDrought < 50) warnings.push("Sensible au déficit hydrique estival");
    } else {
      climateParts.push(95);
    }
  }

  if (profile.climate.frost.frost_days_per_year != null) {
    const fd = profile.climate.frost.frost_days_per_year;
    if (fd > 35 && plant.season === "hiver" && plant.frost_tolerance === "sensible") {
      climateParts.push(25);
      criticalScores.push(25);
      warnings.push("Risque de gel hivernal");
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

  // 4. Rotation (pénalité si même famille que le précédent cultural)
  let rotationScore = 100;
  const prevLabel = (profile.history.previous_crop.label ?? "").toLowerCase();
  const prevCode = (profile.history.previous_crop.code_cultu ?? "").toUpperCase();
  const prevFamily = profile.history.previous_crop.botanical_family;

  const samePoaceae =
    plant.botanical_family === "Poaceae" &&
    (prevFamily === "Poaceae" ||
      ["BTH", "BDH", "ORH", "ORP", "MIS", "AVH", "AVP", "SGL"].includes(prevCode) ||
      prevLabel.includes("blé") ||
      prevLabel.includes("orge") ||
      prevLabel.includes("maïs"));

  if (samePoaceae || (prevFamily && prevFamily === plant.botanical_family)) {
    rotationScore = 45;
    warnings.push(`Même famille botanique que le précédent (${profile.history.previous_crop.label ?? prevFamily})`);
  } else if (plant.nitrogen_fixer && !samePoaceae && prevLabel) {
    rotationScore = 100;
  }

  let globalScore = Math.round(soilScore * 0.35 + climateScore * 0.4 + reliefScore * 0.1 + rotationScore * 0.15);

  // Loi du minimum de Liebig : un facteur bloquant (< 25) plafonne la note globale
  if (criticalScores.length > 0) {
    const minCritical = Math.min(...criticalScores);
    if (minCritical < 25) {
      globalScore = Math.min(globalScore, minCritical + 15);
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
    warnings,
  };
}
