import type { Feature, MultiPolygon, Polygon } from "geojson";

export type ParcelGeometry = Polygon | MultiPolygon;

/** Parcelle telle que l'utilisateur la suit dans son exploitation. */
export interface Parcel {
  id: string;
  /** Identifiant RPG d'origine si la parcelle vient du Registre Parcellaire Graphique. */
  rpgId?: string;
  name: string;
  geometry: ParcelGeometry;
  areaHa: number;
  centroid: [number, number]; // [lon, lat]
  /** Code culture RPG déclaré (ex. BTH). */
  rpgCropCode?: string;
  rpgYear?: number;
  /** Culture actuelle dans le catalogue TERRA (peut différer du code RPG). */
  currentCropId?: string;
  previousCropId?: string;
  irrigable: boolean;
  /** Culture imposée dans les simulations (contrat, pérenne…) */
  lockedCropId?: string;
  /** Analyse de sol de laboratoire fournie par l'exploitant (prime sur SoilGrids) */
  soilAnalysis?: SoilAnalysis;
  notes?: string;
}

export interface SoilAnalysis {
  date: string;
  lab?: string;
  ph?: number;
  clayPct?: number;
  siltPct?: number;
  sandPct?: number;
  /** Matière organique % */
  organicMatterPct?: number;
  /** Phosphore assimilable (Olsen), mg P2O5/kg */
  pOlsen?: number;
  /** Potassium échangeable, mg K2O/kg */
  kExch?: number;
  cec?: number;
  limestonePct?: number;
}

export type ParcelFeature = Feature<ParcelGeometry, { id: string }>;

export interface SoilProfile {
  /** pH eau, 0–30 cm */
  ph: number;
  clayPct: number;
  sandPct: number;
  siltPct: number;
  /** Carbone organique g/kg */
  socGkg: number;
  /** Azote total g/kg */
  nitrogenGkg: number;
  /** Densité apparente kg/dm³ */
  bulkDensity: number;
  /** Capacité d'échange cationique cmol(c)/kg */
  cec?: number;
  /** Éléments grossiers (cailloux, graviers), % du volume, 0–30 cm */
  coarseFragmentsPct?: number | null;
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

/** Diagnostic exploitable : sol et climat présents (sinon il sera relancé à la prochaine ouverture). */
export const isCompleteDiagnostic = (d: SiteDiagnostic | null | undefined): d is SiteDiagnostic => !!d?.soil && !!d.climate;

export type RiskLevel = "faible" | "modéré" | "élevé" | "très élevé";

export interface RiskIndicator {
  id: "secheresse" | "gel" | "chaleur" | "erosion" | "engorgement" | "concentration";
  label: string;
  score: number; // 0–100
  level: RiskLevel;
  explanation: string;
}
