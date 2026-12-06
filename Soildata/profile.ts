/**
 * Programme 1 (Soildata) : construit le profil `parcel_profile` d'une parcelle (sol, climat, relief,
 * historique RPG) en interrogeant les sources en parallèle, avec délais, données de secours et cache mémoire.
 */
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

type Soil = Awaited<ReturnType<typeof fetchSoil>>;
type Climate = Awaited<ReturnType<typeof fetchClimate>>;
type Relief = Awaited<ReturnType<typeof fetchRelief>>;
type History = Awaited<ReturnType<typeof fetchRpgHistory>>;

/** État courant de la construction : chaque source vaut null tant qu'elle n'a pas répondu. */
interface EtatProfil {
  input: ParcelInput;
  photo: { minWinter: number; maxSummer: number };
  soil: Soil | null;
  climate: Climate | null;
  relief: Relief | null;
  history: History;
  errors: Record<string, string>;
  secours: Set<ProfileSource>;
}

/** Arrondi à `decimales` chiffres après la virgule. */
function arrondi(v: number, decimales: number): number {
  const f = 10 ** decimales;
  return Math.round(v * f) / f;
}

function sectionParcelle(input: ParcelInput) {
  const surfaceM2Calculee = input.surface_ha == null ? null : Math.round(input.surface_ha * 10000);
  return {
    id_parc: input.id_parc ?? null,
    lat: input.lat,
    lon: input.lon,
    surface_ha: input.surface_ha ?? null,
    surface_m2: input.surface_m2 ?? surfaceM2Calculee,
    commune_insee: input.commune_insee ?? null,
    bio: input.bio ?? null,
  };
}

function sectionSol(soil: Soil | null) {
  return {
    ph: soil ? arrondi(soil.ph, 2) : null,
    texture: {
      clay_pct: soil ? arrondi(soil.clayPct, 1) : null,
      silt_pct: soil ? arrondi(soil.siltPct, 1) : null,
      sand_pct: soil ? arrondi(soil.sandPct, 1) : null,
      texture_class: soil?.textureClass ?? null,
    },
    drainage: {
      class: soil?.drainageClass ?? null,
      available_water_capacity_mm: soil?.availableWaterCapacityMm ?? null,
      ...optionnels({
        available_water_capacity_depth_cm: soil?.awcDepthCm ?? null,
        available_water_capacity_method: soil?.awcMethod ?? null,
        class_method: soil?.drainageMethod ?? null,
      }),
      hydromorphic: soil ? soil.drainageClass === "hydromorphe" : null,
    },
    depth_and_stoniness: {
      useful_depth_cm: null,
      coarse_fragments_pct: soil?.coarseFragmentsPct ?? null,
    },
    fertility: {
      organic_matter_pct: soil?.organicMatterPct ?? null,
      organic_carbon_g_kg: soil?.socGkg == null ? null : arrondi(soil.socGkg, 1),
      nitrogen_g_kg: soil?.nitrogenGkg == null ? null : arrondi(soil.nitrogenGkg, 2),
      phosphorus_mg_kg: null,
      potassium_mg_kg: null,
      cec_cmol_kg: soil?.cec == null ? null : arrondi(soil.cec, 1),
    },
    salinity_and_limestone: {
      salinity_ds_m: null,
      active_limestone_pct: null,
    },
    compaction: {
      bulk_density_g_cm3: soil?.bulkDensity == null ? null : arrondi(soil.bulkDensity, 2),
    },
  };
}

/** Températures et gel : sans données climat, toutes les valeurs sont null (séries mensuelles vides). */
function sectionTemperaturesEtGel(climate: Climate | null) {
  const monthlyTemp = climate?.monthly.map((m) => (Number.isFinite(m.tMean) ? arrondi(m.tMean, 1) : null)) ?? [];
  const debut = climate?.lastSpringFrostDoy;
  const fin = climate?.firstAutumnFrostDoy;
  return {
    temperatures: {
      annual_mean_c: climate && Number.isFinite(climate.meanTempC) ? arrondi(climate.meanTempC, 1) : null,
      min_extreme_c: climate?.minExtremeC ?? null,
      max_extreme_c: climate?.maxExtremeC ?? null,
      growing_degree_days_base10: climate ? Math.round(climate.gddSummerCrops) : null,
      gdd_winter_crops: climate ? Math.round(climate.gddWinterCrops) : null,
      heat_days_per_year: climate ? arrondi(climate.heatDaysPerYear, 1) : null,
      monthly_mean_c: monthlyTemp,
    },
    frost: {
      last_spring_frost_mm_dd: climate ? doyToMmDd(climate.lastSpringFrostDoy) : null,
      first_autumn_frost_mm_dd: climate ? doyToMmDd(climate.firstAutumnFrostDoy) : null,
      frost_free_days: debut != null && fin != null ? Math.max(0, fin - debut) : null,
      frost_days_per_year: climate ? arrondi(climate.frostDaysPerYear, 1) : null,
    },
  };
}

function sectionPluieEtEvapo(climate: Climate | null) {
  const monthlyRain = climate?.monthly.map((m) => arrondi(m.rainMm, 1)) ?? [];
  const monthlyEt0 = climate?.monthly.map((m) => arrondi(m.et0Mm, 1)) ?? [];
  // Cumul de pluie sur une saison (indices de mois 0 à 11), null sans données climat
  const sumMonths = (indices: number[]) =>
    climate ? Math.round(indices.reduce((acc, idx) => acc + (climate.monthly[idx]?.rainMm ?? 0), 0)) : null;
  return {
    precipitation: {
      annual_mm: climate ? Math.round(climate.annualRainMm) : null,
      heavy_rain_days_per_year: climate ? arrondi(climate.heavyRainDaysPerYear, 1) : null,
      rain_variability: climate ? arrondi(climate.rainVariability, 3) : null,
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
      ...optionnels({ et0_method: climate?.et0Method ?? null }),
      // Série mensuelle d'ET0 seulement si elle est complète
      ...(monthlyEt0.length === 12 ? { monthly_et0_mm: monthlyEt0 } : {}),
      water_balance_mm: climate ? Math.round(climate.annualRainMm - climate.annualEt0Mm) : null,
      summer_deficit_mm: climate ? Math.round(climate.summerDeficitMm) : null,
      drought_events_per_year: climate?.droughtEventsPerYear ?? null,
      max_consecutive_dry_days: climate?.maxConsecutiveDryDays ?? null,
    },
  };
}

function sectionClimat(climate: Climate | null, photo: EtatProfil["photo"]) {
  const { temperatures, frost } = sectionTemperaturesEtGel(climate);
  const { precipitation, evapotranspiration } = sectionPluieEtEvapo(climate);
  return {
    /** Service réellement utilisé (Open-Meteo ERA5 ou NASA POWER) et période de référence. */
    ...optionnels({ provider: climate?.provider ?? null, reference_period: climate?.periodLabel ?? null }),
    temperatures,
    frost,
    precipitation,
    evapotranspiration,
    sunshine: {
      annual_hours: climate?.sunshineHoursPerYear == null ? null : Math.round(climate.sunshineHoursPerYear),
      solar_radiation_mj_m2_day: climate?.solarRadiationMjM2Day ?? null,
      photoperiod_min_winter_hours: photo.minWinter,
      photoperiod_max_summer_hours: photo.maxSummer,
    },
    wind: {
      mean_speed_kmh: climate?.windMeanSpeedKmh ?? null,
      max_gust_kmh: climate?.windMaxGustKmh ?? null,
      dominant_direction_deg: climate?.windDominantDirDeg ?? null,
    },
  };
}

function sectionRelief(relief: Relief | null) {
  return {
    altitude_m: relief ? Math.round(relief.elevationM) : null,
    slope_pct: relief ? arrondi(relief.slopePct, 1) : null,
    aspect_deg: relief?.aspectDeg == null ? null : Math.round(relief.aspectDeg),
    hedgerows_present: null,
    shade_level: null,
    windbreak_present: null,
    wetland_proximity: null,
  };
}

function sectionHistorique(history: History) {
  const prev = history[0] ?? null;
  // Deux formes distinctes (et non des champs nullables un à un) : le type du profil en dépend.
  const previousCrop = prev
    ? { year: prev.year, code_cultu: prev.code, label: cropLabel(prev.code), botanical_family: null as string | null, catch_crops: [] }
    : { year: null, code_cultu: null, label: null, botanical_family: null as string | null, catch_crops: [] };
  return {
    previous_crop: previousCrop,
    rotation_history: history.map((h) => ({
      year: h.year,
      code_cultu: h.code,
      label: cropLabel(h.code),
    })),
    local_sanitary_pressures: {
      pests: [],
      diseases: [],
    },
  };
}

/** Libellé de la source de l'historique : secours, IGN si des millésimes ont été trouvés, sinon null. */
function sourceHistorique(etat: EtatProfil): string | null {
  if (etat.secours.has("history")) return "Valeur type, donnée indisponible (RPG non obtenu) : non mesurée sur la parcelle";
  return etat.history.length ? "IGN API Carto RPG v2" : null;
}

/** Origine des valeurs d'une section du profil. */
export type OrigineValeur = "service" | "valeur_type" | "en_attente";

function origine(etat: EtatProfil, source: ProfileSource): OrigineValeur {
  if (etat.secours.has(source)) return "valeur_type";
  if (source === "history") return "service";
  return etat[source] == null ? "en_attente" : "service";
}

/** Champs ajoutés au profil, optionnels dans son type pour rester compatibles avec les profils déjà enregistrés. */
function optionnels<T extends object>(champs: T): Partial<T> {
  return champs;
}

/** Mention à placer à côté de chaque valeur issue du profil de repli. */
export const MENTION_VALEUR_TYPE = "valeur type, donnée indisponible";

/**
 * Vrai si les valeurs de la section viennent du profil de repli. Les profils mémorisés avant l'ajout
 * de `origins` sont reconnus par `fallback_sources` ou par leurs messages d'erreur.
 */
export function estValeurType(
  metadata: { origins?: Partial<Record<string, string>>; fallback_sources?: readonly string[]; errors?: Record<string, string> } | null | undefined,
  source: ProfileSource,
): boolean {
  if (!metadata) return false;
  if (metadata.origins?.[source]) return metadata.origins[source] === "valeur_type";
  return (metadata.fallback_sources ?? Object.keys(metadata.errors ?? {})).includes(source);
}

function sectionMetadonnees(etat: EtatProfil) {
  const { soil, climate, relief, errors, secours } = etat;
  return {
    generated_at: new Date().toISOString(),
    sources: {
      soil: soil?.source ?? null,
      climate: climate?.source ?? null,
      relief: relief?.source ?? null,
      history: sourceHistorique(etat),
    },
    /**
     * Origine des valeurs de chaque section : « service » (estimation du service interrogé pour ces
     * coordonnées, voir `sources`), « valeur_type » (profil de repli : valeur type, donnée indisponible,
     * jamais mesurée ici), « en_attente » (source pas encore arrivée). L'interface l'affiche à côté de chaque valeur.
     */
    ...optionnels({
      origins: {
        soil: origine(etat, "soil"),
        climate: origine(etat, "climate"),
        relief: origine(etat, "relief"),
        history: origine(etat, "history"),
      },
    }),
    ...(Object.keys(errors).length ? { errors: { ...errors } } : {}),
    // Sources remplacées par les données de démonstration (absent si toutes les sources ont répondu)
    ...(secours.size ? { fallback_sources: [...secours] as ProfileSource[] } : {}),
  };
}

/** Assemble le JSON `parcel_profile` à partir de l'état courant (sources éventuellement encore absentes). */
function assemblerProfil(etat: EtatProfil) {
  return {
    parcel: sectionParcelle(etat.input),
    soil: sectionSol(etat.soil),
    climate: sectionClimat(etat.climate, etat.photo),
    relief_and_environment: sectionRelief(etat.relief),
    history: sectionHistorique(etat.history),
    metadata: sectionMetadonnees(etat),
  };
}

/** Profil de parcelle produit par `buildParcelProfile`. */
export type ParcelProfileJson = ReturnType<typeof assemblerProfil>;

/** Range la réponse d'une source dans l'état du profil. */
function affecterSource<K extends ProfileSource>(etat: EtatProfil, source: K, valeur: Donnees[K]): void {
  Object.assign(etat, { [source]: valeur });
}

/** Message d'erreur d'une source passée en données de secours. */
function messageSecours(cle: ProfileSource, e: unknown): string {
  const cause = (e as Error | undefined)?.message ?? `${NOMS[cle]} indisponible`;
  return `${cause} (données de secours utilisées)`;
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
  onProgress?: (partial: ParcelProfileJson, pending: string[]) => void,
): Promise<ParcelProfileJson> {
  const { lat, lon } = input;
  const reliefSamples = input.geometry ? sampleInside(input.geometry, 36) : fallbackReliefGrid(lon, lat);
  const pending = new Set<ProfileSource>(["soil", "climate", "relief", "history"]);
  const etat: EtatProfil = {
    input,
    photo: photoperiodBounds(lat),
    soil: null,
    climate: null,
    relief: null,
    history: [],
    errors: {},
    secours: new Set<ProfileSource>(),
  };

  const emit = () => onProgress?.(assemblerProfil(etat), [...pending]);

  // Parcelle déjà construite pendant cette session : aucune requête
  const cle = cleProfil(lat, lon, reliefSamples);
  const enCache = cacheProfils.get(cle);
  if (enCache) {
    Object.assign(etat, enCache);
    pending.clear();
    emit();
    return assemblerProfil(etat);
  }

  emit();

  /** Interroge une source avec son délai ; en cas d'échec, données de secours marquées comme telles. */
  const charger = <K extends ProfileSource>(source: K, appel: () => Promise<Donnees[K]>) =>
    withTimeout(appel(), DELAIS_MS[source], NOMS[source])
      .then((v) => affecterSource(etat, source, v))
      .catch((e: unknown) => {
        affecterSource(etat, source, fallbackData[source] as Donnees[K]);
        etat.secours.add(source);
        etat.errors[source] = messageSecours(source, e);
      })
      .finally(() => {
        pending.delete(source);
        emit();
      });

  // Les quatre sources sont indépendantes : interrogées en parallèle
  await Promise.all([
    charger("soil", () => fetchSoil(lon, lat)),
    charger("climate", () => fetchClimate(lon, lat)),
    charger("relief", () => fetchRelief(reliefSamples)),
    charger("history", () => fetchRpgHistory(lon, lat)),
  ]);

  const { soil, climate, relief, history } = etat;
  if (!etat.secours.size && soil && climate && relief) {
    // Cache plein : on retire l'entrée la plus ancienne (ordre d'insertion de la Map)
    const plusAncienne = cacheProfils.keys().next().value;
    if (cacheProfils.size >= CACHE_MAX && plusAncienne !== undefined) cacheProfils.delete(plusAncienne);
    cacheProfils.set(cle, { soil, climate, relief, history });
  }

  return assemblerProfil(etat);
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
  return `Valeurs types, données indisponibles pour : ${liste}. Le service n’a pas répondu : ces valeurs ne sont pas mesurées sur cette parcelle.`;
}
