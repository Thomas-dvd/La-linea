import type { Parcel, SiteDiagnostic } from "../../types";
import { cropLabel } from "../../data/rpg";
import { CROP_BY_ID } from "../crops";

/**
 * Contrat d'entrée du Programme 2 : le JSON `parcel_profile` produit par le Programme 1
 * (Soildata/profile.ts, branche SoilData). Seuls les champs lus ici sont typés ; tout est nullable,
 * le Programme 2 dégrade proprement quand une donnée manque.
 *
 * Extension facultative : `climate.evapotranspiration.monthly_et0_mm` (12 valeurs). Absente,
 * l'ET0 annuelle est répartie sur l'année au prorata des températures mensuelles.
 */
export interface ParcelProfile {
  parcel: { id_parc: string | null; lat: number; lon: number; surface_ha?: number | null; bio?: boolean | null };
  soil: {
    ph: number | null;
    texture: { clay_pct: number | null; silt_pct: number | null; sand_pct: number | null; texture_class?: string | null };
    drainage?: { class?: string | null; available_water_capacity_mm?: number | null; hydromorphic?: boolean | null };
    depth_and_stoniness?: { coarse_fragments_pct?: number | null };
    fertility?: { organic_matter_pct?: number | null; nitrogen_g_kg?: number | null; cec_cmol_kg?: number | null };
  };
  climate: {
    temperatures: { annual_mean_c: number | null; monthly_mean_c: (number | null)[]; heat_days_per_year?: number | null; min_extreme_c?: number | null; max_extreme_c?: number | null };
    frost: { last_spring_frost_mm_dd: string | null; first_autumn_frost_mm_dd: string | null; frost_days_per_year?: number | null };
    precipitation: { annual_mm: number | null; monthly_mm: number[] };
    evapotranspiration: {
      annual_etp_mm: number | null; summer_deficit_mm?: number | null; monthly_et0_mm?: number[];
      drought_events_per_year?: number | null; max_consecutive_dry_days?: number | null;
    };
    sunshine?: { annual_hours?: number | null; solar_radiation_mj_m2_day?: number | null };
    wind?: { mean_speed_kmh?: number | null; max_gust_kmh?: number | null; dominant_direction_deg?: number | null };
  };
  relief_and_environment?: { altitude_m?: number | null; slope_pct?: number | null };
  history: {
    previous_crop: { year: number | null; code_cultu: string | null; label: string | null };
    rotation_history: { year: number; code_cultu: string; label: string }[];
  };
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const mmdd = (doy: number | null) => {
  if (doy == null) return null;
  const d = new Date(Date.UTC(2023, 0, doy));
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

/**
 * Réserve utile approchée (mm sur 0–100 cm) d'après la texture : ordres de grandeur des abaques GEPPA
 * (Jamagne et al., 1977), environ 0,7 mm/cm pour un sable, 1,4 pour un limon sableux, 1,5–1,7 pour
 * une argile, 1,9 pour un limon. Profondeur supposée 1 m faute de donnée sur l'épaisseur du sol.
 */
export function estimateAwcMm(clay: number, sand: number, coarseFragmentsPct?: number | null): number {
  const fine = sand > 65 ? 70 : sand > 45 ? 140 : clay > 40 ? 150 : clay > 25 ? 170 : 190;
  // Les cailloux ne retiennent pas d'eau : réserve réduite en proportion de leur volume (au plus 80 %)
  const stones = Math.min(80, Math.max(0, coarseFragmentsPct ?? 0));
  return Math.round(fine * (1 - stones / 100));
}

/** Engorgement probable : sol argileux ET climat humide (l'argile seule ne suffit pas, cf. Limagne). */
export function isHydromorphic(clay: number, annualRainMm: number): boolean {
  return clay > 35 && annualRainMm > 850;
}

const normalized = new WeakMap<ParcelProfile, ParcelProfile>();

/**
 * Harmonise la partie « eau du sol » d'un profil, quel que soit le Programme 1 qui l'a produit :
 *  - réserve utile : un chiffre très inférieur à l'estimation texturale sur 1 m (moins de 60 %)
 *    correspond à un calcul sur l'horizon de surface seulement ; on le remplace par l'estimation GEPPA ;
 *  - hydromorphie : recalculée avec la règle commune (argile ET pluie), dès que les deux sont connues.
 * Le profil d'origine n'est pas modifié.
 */
export function normalizeProfile(p: ParcelProfile): ParcelProfile {
  const hit = normalized.get(p);
  if (hit) return hit;
  const { clay_pct: clay, sand_pct: sand } = p.soil.texture;
  const rain = p.climate.precipitation.annual_mm ?? (p.climate.precipitation.monthly_mm.length === 12 ? p.climate.precipitation.monthly_mm.reduce((a, b) => a + b, 0) : null);
  let out = p;
  if (clay != null && sand != null) {
    const d = p.soil.drainage ?? {};
    const est = estimateAwcMm(clay, sand, p.soil.depth_and_stoniness?.coarse_fragments_pct);
    const awc = d.available_water_capacity_mm == null || d.available_water_capacity_mm < 0.6 * est ? est : d.available_water_capacity_mm;
    const hydromorphic = rain != null ? isHydromorphic(clay, rain) : d.hydromorphic ?? null;
    if (awc !== d.available_water_capacity_mm || hydromorphic !== d.hydromorphic) {
      out = { ...p, soil: { ...p.soil, drainage: { ...d, class: hydromorphic ? "hydromorphe" : d.class === "hydromorphe" ? "bien drainé" : d.class, available_water_capacity_mm: awc, hydromorphic } } };
    }
  }
  normalized.set(p, out);
  normalized.set(out, out);
  return out;
}

/**
 * Construit le profil d'une parcelle à partir du diagnostic déjà calculé par l'application
 * (même format que le Programme 1, sans refaire les requêtes sol / climat / relief).
 */
export function profileFromDiagnostic(
  diag: SiteDiagnostic,
  parcel?: Pick<Parcel, "id" | "rpgId" | "areaHa" | "centroid" | "rpgCropCode" | "rpgYear">,
  history: { year: number; code: string }[] = [],
): ParcelProfile {
  const { soil, climate, relief } = diag;
  const [lon, lat] = parcel?.centroid ?? [0, 0];
  const rot = history.length
    ? history
    : parcel?.rpgCropCode
      ? [{ year: parcel.rpgYear ?? new Date().getFullYear() - 1, code: parcel.rpgCropCode }]
      : [];
  const prev = rot[0];
  const hydromorphic = soil && climate ? isHydromorphic(soil.clayPct, climate.annualRainMm) : null;
  return {
    parcel: { id_parc: parcel?.rpgId ?? parcel?.id ?? null, lat, lon, surface_ha: parcel?.areaHa ?? null },
    soil: {
      ph: soil ? r1(soil.ph) : null,
      texture: { clay_pct: soil?.clayPct ?? null, silt_pct: soil?.siltPct ?? null, sand_pct: soil?.sandPct ?? null, texture_class: soil?.textureClass ?? null },
      drainage: {
        class: hydromorphic ? "hydromorphe" : soil ? "bien drainé" : null,
        available_water_capacity_mm: soil ? estimateAwcMm(soil.clayPct, soil.sandPct, soil.coarseFragmentsPct) : null,
        hydromorphic,
      },
      depth_and_stoniness: { coarse_fragments_pct: soil?.coarseFragmentsPct ?? null },
      fertility: { organic_matter_pct: soil ? r1(soil.socGkg * 0.1724) : null, nitrogen_g_kg: soil?.nitrogenGkg ?? null, cec_cmol_kg: soil?.cec ?? null },
    },
    climate: {
      temperatures: {
        annual_mean_c: climate ? r1(climate.meanTempC) : null,
        monthly_mean_c: climate?.monthly.map((m) => (Number.isFinite(m.tMean) ? r1(m.tMean) : null)) ?? [],
        heat_days_per_year: climate?.heatDaysPerYear ?? null,
        min_extreme_c: climate?.minExtremeC ?? null,
        max_extreme_c: climate?.maxExtremeC ?? null,
      },
      frost: {
        last_spring_frost_mm_dd: mmdd(climate?.lastSpringFrostDoy ?? null),
        first_autumn_frost_mm_dd: mmdd(climate?.firstAutumnFrostDoy ?? null),
        frost_days_per_year: climate?.frostDaysPerYear ?? null,
      },
      precipitation: { annual_mm: climate ? Math.round(climate.annualRainMm) : null, monthly_mm: climate?.monthly.map((m) => r1(m.rainMm)) ?? [] },
      evapotranspiration: {
        annual_etp_mm: climate ? Math.round(climate.annualEt0Mm) : null,
        summer_deficit_mm: climate ? Math.round(climate.summerDeficitMm) : null,
        monthly_et0_mm: climate?.monthly.map((m) => r1(m.et0Mm)),
        drought_events_per_year: climate?.droughtEventsPerYear ?? null,
        max_consecutive_dry_days: climate?.maxConsecutiveDryDays ?? null,
      },
      sunshine: { annual_hours: climate?.sunshineHoursPerYear != null ? Math.round(climate.sunshineHoursPerYear) : null, solar_radiation_mj_m2_day: climate?.solarRadiationMjM2Day ?? null },
      wind: { mean_speed_kmh: climate?.windMeanSpeedKmh ?? null, max_gust_kmh: climate?.windMaxGustKmh ?? null, dominant_direction_deg: climate?.windDominantDirDeg ?? null },
    },
    relief_and_environment: { altitude_m: relief ? Math.round(relief.elevationM) : null, slope_pct: relief ? r1(relief.slopePct) : null },
    history: {
      previous_crop: { year: prev?.year ?? null, code_cultu: prev?.code ?? null, label: prev ? cropLabel(prev.code) : null },
      rotation_history: rot.map((h) => ({ year: h.year, code_cultu: h.code, label: cropLabel(h.code) })),
    },
  };
}

/**
 * Profil d'une parcelle de l'exploitation : l'historique part des cultures saisies par l'exploitant
 * (culture en place, précédent), complété par la culture déclarée au RPG.
 */
export function profileForParcel(parcel: Parcel, diag: SiteDiagnostic): ParcelProfile {
  const year = new Date().getFullYear();
  const code = (id?: string) => (id ? CROP_BY_ID[id]?.rpgCodes[0] : undefined);
  const hist: { year: number; code: string }[] = [];
  const cur = code(parcel.currentCropId) ?? parcel.rpgCropCode;
  if (cur) hist.push({ year: parcel.currentCropId ? year : parcel.rpgYear ?? year - 1, code: cur });
  const prev = code(parcel.previousCropId);
  if (prev) hist.push({ year: (hist[0]?.year ?? year) - 1, code: prev });
  return profileFromDiagnostic(diag, parcel, hist);
}
