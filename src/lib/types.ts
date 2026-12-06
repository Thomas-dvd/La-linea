/**
 * Types partagés entre l'interface et Soildata : géométrie d'une parcelle et résumés du sol, du climat
 * et du relief tels que les services de données les renvoient.
 */
import type { MultiPolygon, Polygon } from "geojson";

export type ParcelGeometry = Polygon | MultiPolygon;

export interface SoilProfile {
  /** pH eau, 0–30 cm */
  ph: number;
  clayPct: number;
  sandPct: number;
  siltPct: number;
  /** Carbone organique g/kg */
  socGkg: number | null;
  /** Azote total g/kg */
  nitrogenGkg: number | null;
  /** Densité apparente kg/dm³ */
  bulkDensity: number | null;
  /** Capacité d'échange cationique cmol(c)/kg */
  cec?: number;
  textureClass: string;
  source: string;
}

export interface ClimateSummary {
  years: number;
  periodLabel: string;
  annualRainMm: number;
  /** Pluie avril → septembre */
  growingRainMm: number;
  annualEt0Mm: number;
  /** Déficit hydrique estival (ET0 - pluie, juin → août) */
  summerDeficitMm: number;
  meanTempC: number;
  /** Degrés-jours base 0 °C, 1er oct → 31 juil (céréales d'hiver) */
  gddWinterCrops: number;
  /** Degrés-jours base 6 °C, 1er avr → 30 sept (cultures d'été) */
  gddSummerCrops: number;
  frostDaysPerYear: number;
  /** Date médiane du dernier gel de printemps (jour de l'année) */
  lastSpringFrostDoy: number | null;
  firstAutumnFrostDoy: number | null;
  /** Jours/an où Tmax > 32 °C entre mai et juillet */
  heatDaysPerYear: number;
  /** Jours/an avec pluie > 30 mm */
  heavyRainDaysPerYear: number;
  sunshineHoursPerYear: number | null;
  /** Rendement interannuel du bilan hydrique (écart-type pluie croissance / moyenne) */
  rainVariability: number;
  minExtremeC?: number | null;
  maxExtremeC?: number | null;
  droughtEventsPerYear?: number | null;
  maxConsecutiveDryDays?: number | null;
  solarRadiationMjM2Day?: number | null;
  windMeanSpeedKmh?: number | null;
  windMaxGustKmh?: number | null;
  windDominantDirDeg?: number | null;
  monthly: { month: number; rainMm: number; et0Mm: number; tMean: number }[];
  source: string;
  /** Service réellement utilisé pour la série journalière. */
  provider?: "open-meteo-era5" | "nasa-power";
  /** Méthode de l'ETP de référence (ET0). */
  et0Method?: string;
}

export interface ReliefSummary {
  elevationM: number;
  slopePct: number;
  /** Azimut de la pente en degrés (0 = nord) */
  aspectDeg: number | null;
  aspectLabel: string;
  source: string;
}

export interface SiteDiagnostic {
  soil: SoilProfile | null;
  climate: ClimateSummary | null;
  relief: ReliefSummary | null;
  errors: string[];
  fetchedAt: string;
}
