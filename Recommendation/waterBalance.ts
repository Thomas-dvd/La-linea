/**
 * Bilan hydrique mensuel d'une culture sur la parcelle (méthode FAO-56) : besoins en eau, pluie
 * efficace, déficit et perte de rendement attendue sans irrigation.
 */
import type { ParcelProfile, PlantSpec, WaterBalanceSummary } from "./types";

const MONTHS_FR = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** FAO-56 (Allen et al., 1998, Tableau 12) : coefficients culturaux Kc (ini, mid, end). */
const FAO56_KC: Record<string, { ini: number; mid: number; end: number }> = {
  ble_tendre: { ini: 0.4, mid: 1.15, end: 0.3 },
  ble_dur: { ini: 0.4, mid: 1.15, end: 0.3 },
  epeautre: { ini: 0.4, mid: 1.15, end: 0.3 },
  orge: { ini: 0.3, mid: 1.15, end: 0.25 },
  avoine: { ini: 0.3, mid: 1.15, end: 0.25 },
  seigle: { ini: 0.35, mid: 1.1, end: 0.3 },
  mais: { ini: 0.3, mid: 1.2, end: 0.35 },
  sorgho: { ini: 0.3, mid: 1.05, end: 0.55 },
  millet: { ini: 0.3, mid: 1.0, end: 0.3 },
  sarrasin: { ini: 0.35, mid: 1.05, end: 0.3 },
  quinoa: { ini: 0.35, mid: 1.0, end: 0.35 },
  tournesol: { ini: 0.35, mid: 1.1, end: 0.35 },
  colza: { ini: 0.35, mid: 1.1, end: 0.35 },
  cameline: { ini: 0.35, mid: 1.05, end: 0.3 },
  lin: { ini: 0.35, mid: 1.1, end: 0.25 },
  chanvre: { ini: 0.35, mid: 1.1, end: 0.25 },
  soja: { ini: 0.4, mid: 1.15, end: 0.5 },
  pois: { ini: 0.5, mid: 1.15, end: 0.3 },
  feverole: { ini: 0.5, mid: 1.15, end: 0.3 },
  pois_chiche: { ini: 0.4, mid: 1.0, end: 0.35 },
  lentille: { ini: 0.4, mid: 1.1, end: 0.3 },
  lupin_blanc: { ini: 0.45, mid: 1.1, end: 0.35 },
  haricot: { ini: 0.4, mid: 1.15, end: 0.35 },
  luzerne: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_blanc: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_violet: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_incarnat: { ini: 0.4, mid: 1.0, end: 0.5 },
  sainfoin: { ini: 0.4, mid: 0.9, end: 0.85 },
  lotier: { ini: 0.4, mid: 0.9, end: 0.85 },
  vesce: { ini: 0.45, mid: 1.05, end: 0.4 },
  ray_grass: { ini: 0.4, mid: 1.0, end: 0.85 },
  dactyle: { ini: 0.4, mid: 0.95, end: 0.85 },
  pomme_de_terre: { ini: 0.5, mid: 1.15, end: 0.75 },
  betterave: { ini: 0.35, mid: 1.2, end: 0.7 },
  tomate: { ini: 0.6, mid: 1.15, end: 0.8 },
  courge: { ini: 0.5, mid: 1.0, end: 0.8 },
  courgette: { ini: 0.5, mid: 0.95, end: 0.75 },
  concombre: { ini: 0.6, mid: 1.0, end: 0.75 },
  melon: { ini: 0.5, mid: 1.05, end: 0.75 },
  aubergine: { ini: 0.6, mid: 1.05, end: 0.9 },
  poivron: { ini: 0.6, mid: 1.05, end: 0.9 },
  carotte: { ini: 0.7, mid: 1.05, end: 0.95 },
  oignon: { ini: 0.7, mid: 1.05, end: 0.75 },
  poireau: { ini: 0.7, mid: 1.0, end: 0.95 },
  ail: { ini: 0.7, mid: 1.0, end: 0.7 },
  chou: { ini: 0.7, mid: 1.05, end: 0.95 },
  laitue: { ini: 0.7, mid: 1.0, end: 0.95 },
  radis: { ini: 0.7, mid: 0.9, end: 0.85 },
  epinard: { ini: 0.7, mid: 1.0, end: 0.95 },
  fraise: { ini: 0.4, mid: 0.85, end: 0.75 },
};

/** FAO-33 (Doorenbos & Kassam, 1979, Tableau 24) : sensibilité saisonnière Ky au déficit d'eau. */
const FAO33_KY: Record<string, number> = {
  ble_tendre: 1.05,
  ble_dur: 1.0,
  epeautre: 0.95,
  orge: 0.95,
  avoine: 1.0,
  seigle: 0.9,
  mais: 1.25,
  sorgho: 0.9,
  millet: 0.85,
  sarrasin: 0.95,
  tournesol: 0.95,
  colza: 1.0,
  cameline: 0.85,
  soja: 0.85,
  pois: 1.15,
  feverole: 1.15,
  pois_chiche: 0.85,
  lentille: 0.85,
  haricot: 1.15,
  luzerne: 1.1,
  pomme_de_terre: 1.1,
  betterave: 1.0,
  tomate: 1.05,
  oignon: 1.1,
  chou: 0.95,
  poivron: 1.1,
};

function defaultKc(plant: PlantSpec): { ini: number; mid: number; end: number } {
  if (plant.category === "couvert") return { ini: 0.4, mid: 0.95, end: 0.6 };
  if (plant.category === "aromatique") return { ini: 0.5, mid: 0.9, end: 0.75 };
  if (plant.category.startsWith("legume")) return { ini: 0.65, mid: 1.0, end: 0.85 };
  return { ini: 0.4, mid: 1.1, end: 0.35 };
}

function defaultKy(plant: PlantSpec): number {
  if (plant.drought_tolerance === "elevee") return 0.85;
  if (plant.drought_tolerance === "moderee") return 1.0;
  return 1.15;
}

/**
 * Profondeur d'enracinement effective (m) par classe, pour la réserve utile (FAO-56, Tableau 22).
 * Toute autre valeur est traitée comme « profonde ».
 */
const ROOT_DEPTH_M: Record<string, number> = { superficielle: 0.45, moyenne: 0.85, profonde: 1.15 };

/** Pluie efficace mensuelle (mm) — méthode USDA Soil Conservation Service (FAO CROPWAT). */
export function effectiveRain(p: number): number {
  if (p <= 0) return 0;
  return p <= 250 ? (p * (125 - 0.2 * p)) / 125 : 125 + 0.1 * p;
}

/** Courbe FAO-56 de Kc sur la fraction de cycle [0, 1]. */
export function kcAt(frac: number, kc: { ini: number; mid: number; end: number }): number {
  if (frac <= 0.15) return kc.ini;
  if (frac <= 0.4) return kc.ini + ((frac - 0.15) / 0.25) * (kc.mid - kc.ini);
  if (frac <= 0.75) return kc.mid;
  return kc.mid + ((frac - 0.75) / 0.25) * (kc.end - kc.mid);
}

/** Utilise `monthly_et0_mm` réel (Open-Meteo) si fourni, sinon répartit l'ETP annuelle (Thornthwaite). */
function getMonthlyEt0(profile: ParcelProfile): number[] | null {
  const given = (profile.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm;
  if (given && given.length === 12 && given.every((v) => v != null && Number.isFinite(v))) {
    return given;
  }
  const annual = profile.climate.evapotranspiration.annual_etp_mm;
  const temps = profile.climate.temperatures.monthly_mean_c;
  if (annual == null || temps.length !== 12) return null;
  const lat = (profile.parcel.lat * Math.PI) / 180;
  const midDoy = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  const dayLen = (doy: number) => {
    const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
    return (24 / Math.PI) * Math.acos(clamp(-Math.tan(lat) * Math.tan(decl), -1, 1));
  };
  const weights = temps.map((t, i) => Math.max(0.5, t ?? 0.5) * dayLen(midDoy[i]));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  return weights.map((w) => (annual * w) / sum);
}

function getCycleMonths(plant: PlantSpec): number[] {
  if (!plant.sowing_months.length || !plant.harvest_months.length) return [3, 4, 5, 6, 7, 8];
  let start = Math.min(...plant.sowing_months);
  let end = Math.max(...plant.harvest_months);
  if (plant.season === "hiver") {
    // Culture d'hiver : le cycle commence au semis d'automne (ex. orge [10, 3] → octobre,
    // le mois 3 correspondant à la variante de printemps), jamais au semis de printemps.
    const autumnSowing = plant.sowing_months.filter((m) => m >= 8);
    start = autumnSowing.length ? Math.max(...autumnSowing) : Math.max(...plant.sowing_months);
    // Fin de cycle = PREMIER mois de récolte (blé [7, 8] → juillet) : la fourchette de récolte
    // couvre les régions précoces et tardives, et prendre le dernier mois ajoutait un mois
    // de déficit estival après maturité (Kc FAO-56 décalé d'un mois, rétention sous-estimée).
    const springHarvest = plant.harvest_months.filter((m) => m >= 5 && m <= 8);
    end = springHarvest.length ? Math.min(...springHarvest) : Math.min(...plant.harvest_months);
  }
  const out: number[] = [];
  let m = start - 1;
  for (let i = 0; i < 12; i++) {
    out.push(m);
    if (m === end - 1) break;
    m = (m + 1) % 12;
  }
  return out;
}

/**
 * Calcule le bilan hydrique mensuel FAO-56 / FAO-33 pour une plante sur le profil de parcelle.
 * Retourne `null` si les pluies mensuelles ou l'ETP ne sont pas renseignées.
 */
export function computeWaterBalance(profile: ParcelProfile, plant: PlantSpec): WaterBalanceSummary | null {
  const rain = profile.climate.precipitation.monthly_mm;
  const et0 = getMonthlyEt0(profile);
  if (!et0 || !rain || rain.length !== 12) return null;

  const kc = FAO56_KC[plant.id] ?? defaultKc(plant);
  const ky = FAO33_KY[plant.id] ?? defaultKy(plant);
  const months = getCycleMonths(plant);

  let etcMm = 0;
  let effectiveRainMm = 0;
  let totalDeficit = 0;
  let peakMonth: string | null = null;
  let peakDeficit = 0;

  months.forEach((m, i) => {
    const k = kcAt((i + 0.5) / months.length, kc);
    const etc = k * et0[m];
    const eff = effectiveRain(rain[m] ?? 0);
    const def = Math.max(0, etc - eff);
    etcMm += etc;
    effectiveRainMm += eff;
    totalDeficit += def;
    if (def > peakDeficit) {
      peakDeficit = def;
      peakMonth = MONTHS_FR[m];
    }
  });

  // Réserve facilement utilisable (RFU ≈ 0,5 × RU sur la profondeur d'enracinement, FAO-56 Tableau 22)
  const awcPerM = profile.soil.drainage.available_water_capacity_mm ?? 150;
  const rootDepthM = ROOT_DEPTH_M[plant.root_depth] ?? ROOT_DEPTH_M.profonde;
  const effectiveRu = awcPerM * rootDepthM;
  const soilReserveMm = Math.min(totalDeficit, 0.5 * effectiveRu);
  const irrigationNeededMm = Math.max(0, totalDeficit - soilReserveMm);

  // Réponse du rendement au déficit hydrique (FAO-33 : Ya/Ym = 1 - Ky * (deficit_net / ETc))
  const deficitRatio = etcMm > 0 ? irrigationNeededMm / etcMm : 0;
  const yieldRetentionPct = Math.round(clamp(1 - ky * deficitRatio) * 100);

  return {
    etc_mm: Math.round(etcMm),
    effective_rain_mm: Math.round(effectiveRainMm),
    soil_reserve_mm: Math.round(soilReserveMm),
    irrigation_needed_mm: Math.round(irrigationNeededMm),
    yield_retention_pct: yieldRetentionPct,
    peak_month: peakMonth,
  };
}
