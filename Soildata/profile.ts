import { CLIMAT_DELAI_MS, fetchClimate } from "./climate";
import { RELIEF_DELAI_MS, fetchRelief } from "./relief";
import { SOILGRIDS_DELAI_MS, fetchSoil, type ExtendedSoilProfile } from "./soil";
import fallbackData from "./fallbackProfile.json";
import { fetchRpgHistory, cropLabel } from "../src/lib/data/rpg";
import { sampleInside } from "../src/lib/geo";
import type { ClimateSummary, ParcelGeometry, ReliefSummary } from "../src/lib/types";

export interface ParcelInput {
  id_parc: string | null;
  lat: number;
  lon: number;
  geometry?: ParcelGeometry | null;
  surface_ha?: number | null;
  surface_m2?: number | null;
  commune_insee?: string | null;
  bio?: boolean | null;
  culture?: string | null;
  gc_rpg?: string | null;
  source?: string | null;
}

function doyToMmDd(doy: number | null): string | null {
  if (doy == null) return null;
  const dt = new Date(Date.UTC(2023, 0, doy));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

function photoperiodBounds(latDeg: number): { minWinter: number; maxSummer: number } {
  const latRad = (latDeg * Math.PI) / 180;
  const decl = (23.44 * Math.PI) / 180;
  const dayLen = (d: number) => {
    const cosH = Math.max(-1, Math.min(1, -Math.tan(latRad) * Math.tan(d)));
    return Math.round(((2 * Math.acos(cosH) * 180) / Math.PI / 15) * 10) / 10;
  };
  return {
    minWinter: dayLen(-decl),
    maxSummer: dayLen(decl),
  };
}

/** Sources interrogées pour construire un profil. */
export type ProfileSource = "soil" | "climate" | "relief" | "history";

/**
 * Délai maximal accordé à chaque source avant de passer aux données de secours. Sol, climat et relief
 * reprennent le budget de leur module (marge de 500 ms) ; l'historique RPG répond en moins d'une seconde
 * d'habitude, mais son module prévoit jusqu'à 40 s par millésime.
 */
const DELAIS_MS: Record<ProfileSource, number> = {
  soil: SOILGRIDS_DELAI_MS + 500,
  climate: CLIMAT_DELAI_MS + 500,
  relief: RELIEF_DELAI_MS + 500,
  history: 15000,
};

/** Libellé lisible de chaque source, pour les messages d'erreur. */
const NOMS: Record<ProfileSource, string> = {
  soil: "API sol",
  climate: "API climat",
  relief: "API relief",
  history: "API RPG",
};

type Donnees = {
  soil: ExtendedSoilProfile;
  climate: ClimateSummary;
  relief: ReliefSummary;
  history: Awaited<ReturnType<typeof fetchRpgHistory>>;
};

/**
 * Cache mémoire des données brutes par parcelle (coordonnées arrondies à 1 m près et points de relief).
 * Seuls les profils obtenus sans aucune donnée de secours y entrent : un échec est retenté au clic suivant.
 */
const cacheProfils = new Map<string, Donnees>();
const CACHE_MAX = 50;

function cleProfil(lat: number, lon: number, reliefSamples: [number, number][]): string {
  // Empreinte courte des points de relief (hachage djb2), qui dépendent de la géométrie de la parcelle
  let h = 5381;
  for (const [x, y] of reliefSamples) {
    for (const c of `${x.toFixed(5)},${y.toFixed(5)};`) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  }
  return `${lat.toFixed(5)},${lon.toFixed(5)}|${reliefSamples.length}|${h.toString(36)}`;
}

/** Vide le cache mémoire des profils (tests). */
export function viderCacheProfils() {
  cacheProfils.clear();
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} : délai dépassé (${Math.round(ms / 1000)} s)`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function fallbackReliefGrid(lon: number, lat: number): [number, number][] {
  const dLat = 35 / 110540;
  const dLon = 35 / (111320 * Math.cos((lat * Math.PI) / 180));
  const pts: [number, number][] = [];
  for (const dx of [-1, 0, 1]) {
    for (const dy of [-1, 0, 1]) {
      pts.push([lon + dx * dLon, lat + dy * dLat]);
    }
  }
  return pts;
}

/**
 * Programme 1 (Soildata) : prend les coordonnées/infos de la parcelle en entrée
 * et génère le JSON complet `parcel_profile` pour le Programme 2.
 * Si `onProgress` est fourni, émet le profil progressivement à mesure que chaque source répond.
 * Toute source en échec est remplacée par les données de démonstration de `fallbackProfile.json`
 * (une autre parcelle) : elle est alors listée dans `metadata.fallback_sources` et son message
 * d'erreur dans `metadata.errors`, pour que l'interface puisse le signaler.
 */
export async function buildParcelProfile(
  input: ParcelInput,
  onProgress?: (partial: any, pending: string[]) => void,
) {
  const { lat, lon } = input;
  const reliefSamples = input.geometry ? sampleInside(input.geometry, 36) : fallbackReliefGrid(lon, lat);
  const photo = photoperiodBounds(lat);
  const pending = new Set<ProfileSource>(["soil", "climate", "relief", "history"]);
  const secours = new Set<ProfileSource>();

  let soil: Awaited<ReturnType<typeof fetchSoil>> | null = null;
  let climate: Awaited<ReturnType<typeof fetchClimate>> | null = null;
  let relief: Awaited<ReturnType<typeof fetchRelief>> | null = null;
  let history: Awaited<ReturnType<typeof fetchRpgHistory>> = [];
  const errors: Record<string, string> = {};

  const assemble = () => {
    const monthlyRain = climate?.monthly.map((m) => Math.round(m.rainMm * 10) / 10) ?? [];
    const monthlyEt0 = climate?.monthly.map((m) => Math.round(m.et0Mm * 10) / 10) ?? [];
    const monthlyTemp =
      climate?.monthly.map((m) => (Number.isFinite(m.tMean) ? Math.round(m.tMean * 10) / 10 : null)) ?? [];

    const sumMonths = (indices: number[]) =>
      climate ? Math.round(indices.reduce((acc, idx) => acc + (climate!.monthly[idx]?.rainMm ?? 0), 0)) : null;

    const prev = history[0] ?? null;

    return {
      parcel: {
        id_parc: input.id_parc ?? null,
        lat,
        lon,
        surface_ha: input.surface_ha ?? null,
        surface_m2: input.surface_m2 ?? (input.surface_ha != null ? Math.round(input.surface_ha * 10000) : null),
        commune_insee: input.commune_insee ?? null,
        bio: input.bio ?? null,
      },
      soil: {
        ph: soil ? Math.round(soil.ph * 100) / 100 : null,
        texture: {
          clay_pct: soil ? Math.round(soil.clayPct * 10) / 10 : null,
          silt_pct: soil ? Math.round(soil.siltPct * 10) / 10 : null,
          sand_pct: soil ? Math.round(soil.sandPct * 10) / 10 : null,
          texture_class: soil?.textureClass ?? null,
        },
        drainage: {
          class: soil?.drainageClass ?? null,
          available_water_capacity_mm: soil?.availableWaterCapacityMm ?? null,
          hydromorphic: soil ? soil.drainageClass === "hydromorphe" : null,
        },
        depth_and_stoniness: {
          useful_depth_cm: null,
          coarse_fragments_pct: soil?.coarseFragmentsPct ?? null,
        },
        fertility: {
          organic_matter_pct: soil?.organicMatterPct ?? null,
          organic_carbon_g_kg: soil ? Math.round(soil.socGkg * 10) / 10 : null,
          nitrogen_g_kg: soil ? Math.round(soil.nitrogenGkg * 100) / 100 : null,
          phosphorus_mg_kg: null,
          potassium_mg_kg: null,
          cec_cmol_kg: soil?.cec != null ? Math.round(soil.cec * 10) / 10 : null,
        },
        salinity_and_limestone: {
          salinity_ds_m: null,
          active_limestone_pct: null,
        },
        compaction: {
          bulk_density_g_cm3: soil ? Math.round(soil.bulkDensity * 100) / 100 : null,
        },
      },
      climate: {
        temperatures: {
          annual_mean_c: climate && Number.isFinite(climate.meanTempC) ? Math.round(climate.meanTempC * 10) / 10 : null,
          min_extreme_c: climate?.minExtremeC ?? null,
          max_extreme_c: climate?.maxExtremeC ?? null,
          growing_degree_days_base10: climate ? Math.round(climate.gddSummerCrops) : null,
          gdd_winter_crops: climate ? Math.round(climate.gddWinterCrops) : null,
          heat_days_per_year: climate ? Math.round(climate.heatDaysPerYear * 10) / 10 : null,
          monthly_mean_c: monthlyTemp,
        },
        frost: {
          last_spring_frost_mm_dd: climate ? doyToMmDd(climate.lastSpringFrostDoy) : null,
          first_autumn_frost_mm_dd: climate ? doyToMmDd(climate.firstAutumnFrostDoy) : null,
          frost_free_days:
            climate?.lastSpringFrostDoy != null && climate?.firstAutumnFrostDoy != null
              ? Math.max(0, climate.firstAutumnFrostDoy - climate.lastSpringFrostDoy)
              : null,
          frost_days_per_year: climate ? Math.round(climate.frostDaysPerYear * 10) / 10 : null,
        },
        precipitation: {
          annual_mm: climate ? Math.round(climate.annualRainMm) : null,
          heavy_rain_days_per_year: climate ? Math.round(climate.heavyRainDaysPerYear * 10) / 10 : null,
          rain_variability: climate ? Math.round(climate.rainVariability * 1000) / 1000 : null,
          seasonal_mm: {
            spring: sumMonths([2, 3, 4]),
            summer: sumMonths([5, 6, 7]),
            autumn: sumMonths([8, 9, 10]),
            winter: sumMonths([11, 0, 1]),
          },
          monthly_mm: monthlyRain,
        },
        evapotranspiration: {
          annual_etp_mm: climate ? Math.round(climate.annualEt0Mm) : null,
          ...(monthlyEt0.length === 12 ? { monthly_et0_mm: monthlyEt0 } : {}),
          water_balance_mm: climate ? Math.round(climate.annualRainMm - climate.annualEt0Mm) : null,
          summer_deficit_mm: climate ? Math.round(climate.summerDeficitMm) : null,
          drought_events_per_year: climate?.droughtEventsPerYear ?? null,
          max_consecutive_dry_days: climate?.maxConsecutiveDryDays ?? null,
        },
        sunshine: {
          annual_hours: climate?.sunshineHoursPerYear != null ? Math.round(climate.sunshineHoursPerYear) : null,
          solar_radiation_mj_m2_day: climate?.solarRadiationMjM2Day ?? null,
          photoperiod_min_winter_hours: photo.minWinter,
          photoperiod_max_summer_hours: photo.maxSummer,
        },
        wind: {
          mean_speed_kmh: climate?.windMeanSpeedKmh ?? null,
          max_gust_kmh: climate?.windMaxGustKmh ?? null,
          dominant_direction_deg: climate?.windDominantDirDeg ?? null,
        },
      },
      relief_and_environment: {
        altitude_m: relief ? Math.round(relief.elevationM) : null,
        slope_pct: relief ? Math.round(relief.slopePct * 10) / 10 : null,
        aspect_deg: relief?.aspectDeg != null ? Math.round(relief.aspectDeg) : null,
        hedgerows_present: null,
        shade_level: null,
        windbreak_present: null,
        wetland_proximity: null,
      },
      history: {
        previous_crop: prev
          ? {
              year: prev.year,
              code_cultu: prev.code,
              label: cropLabel(prev.code),
              botanical_family: null as string | null,
              catch_crops: [],
            }
          : {
              year: null,
              code_cultu: null,
              label: null,
              botanical_family: null as string | null,
              catch_crops: [],
            },
        rotation_history: history.map((h) => ({
          year: h.year,
          code_cultu: h.code,
          label: cropLabel(h.code),
        })),
        local_sanitary_pressures: {
          pests: [],
          diseases: [],
        },
      },
      metadata: {
        generated_at: new Date().toISOString(),
        sources: {
          soil: soil?.source ?? null,
          climate: climate?.source ?? null,
          relief: relief?.source ?? null,
          history: secours.has("history")
            ? "Fallback local (historique de démonstration)"
            : history.length
              ? "IGN API Carto RPG v2"
              : null,
        },
        ...(Object.keys(errors).length ? { errors: { ...errors } } : {}),
        // Sources remplacées par les données de démonstration (absent si toutes les sources ont répondu)
        ...(secours.size ? { fallback_sources: [...secours] as ProfileSource[] } : {}),
      },
    };
  };

  const emit = () => onProgress?.(assemble(), [...pending]);

  // Parcelle déjà construite pendant cette session : aucune requête
  const cle = cleProfil(lat, lon, reliefSamples);
  const enCache = cacheProfils.get(cle);
  if (enCache) {
    ({ soil, climate, relief, history } = enCache);
    pending.clear();
    emit();
    return assemble();
  }

  emit();

  /** Interroge une source avec son délai ; en cas d'échec, données de secours marquées comme telles. */
  const charger = <K extends ProfileSource>(
    cle: K,
    appel: () => Promise<Donnees[K]>,
    affecter: (v: Donnees[K]) => void,
  ) =>
    withTimeout(appel(), DELAIS_MS[cle], NOMS[cle])
      .then(affecter)
      .catch((e: unknown) => {
        affecter(fallbackData[cle] as Donnees[K]);
        secours.add(cle);
        errors[cle] = `${(e as Error)?.message ?? `${NOMS[cle]} indisponible`} (données de secours utilisées)`;
      })
      .finally(() => {
        pending.delete(cle);
        emit();
      });

  // Les quatre sources sont indépendantes : interrogées en parallèle
  await Promise.all([
    charger("soil", () => fetchSoil(lon, lat), (v) => { soil = v; }),
    charger("climate", () => fetchClimate(lon, lat), (v) => { climate = v; }),
    charger("relief", () => fetchRelief(reliefSamples), (v) => { relief = v; }),
    charger("history", () => fetchRpgHistory(lon, lat), (v) => { history = v; }),
  ]);

  if (!secours.size && soil && climate && relief) {
    if (cacheProfils.size >= CACHE_MAX) cacheProfils.delete(cacheProfils.keys().next().value!);
    cacheProfils.set(cle, { soil, climate, relief, history });
  }

  return assemble();
}

const LIBELLES_SOURCES: Record<ProfileSource, string> = {
  soil: "sol",
  climate: "climat",
  relief: "relief",
  history: "historique des cultures",
};

/**
 * Phrase d'avertissement à afficher quand une partie du profil vient des données de démonstration,
 * ou null si toutes les sources ont répondu. Les profils mémorisés avant l'ajout de `fallback_sources`
 * sont reconnus à leurs messages d'erreur (une erreur signifie toujours un repli sur les données de secours).
 */
export function avertissementSecours(metadata: {
  fallback_sources?: readonly string[];
  errors?: Record<string, string>;
} | null | undefined): string | null {
  const sources = (metadata?.fallback_sources ?? Object.keys(metadata?.errors ?? {})).filter(
    (s): s is ProfileSource => s in LIBELLES_SOURCES,
  );
  if (!sources.length) return null;
  const liste = sources.map((s) => LIBELLES_SOURCES[s]).join(", ");
  return `Données de démonstration pour : ${liste}. Le service n'a pas répondu ; ces valeurs ne décrivent pas cette parcelle.`;
}
