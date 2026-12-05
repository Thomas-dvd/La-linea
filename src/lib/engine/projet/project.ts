import { CROP_BY_ID, CROPS } from "../crops";
import { defaultAssumptions, type Assumptions } from "../economics";
import { evaluateCrop, waterBalance } from "../programme2/evaluate";
import { FAO33_KY } from "../programme2/faoData";
import type { ParcelProfile } from "../programme2/profile";
import { campaignScenarios, withWeather, type YearWeather } from "./weather";
import { MIX_BY_ID, MIX_SPECS, PERENNIAL_CROPS, associationOf, mixSuitability, type MixSpec } from "./mixes";

/**
 * Projet pluriannuel d'une parcelle : rendement, marge et risque prévus campagne par campagne,
 * pour une culture pure ou une culture associée, sur un horizon libre.
 *
 * Méthode (chaque étape est sourcée dans le Programme 2, qui n'est pas modifié ici) :
 *  1. Chaque campagne future est simulée avec la météo réelle de chacune des campagnes passées
 *     (prévision d'ensemble par années analogues) : on obtient une fourchette, pas un chiffre unique.
 *  2. Pour chaque espèce et chaque année : facteurs FAO EcoCrop (température, pluie, pH, texture,
 *     drainage, gel) et alimentation en eau FAO-56 / FAO-33 calculés avec la météo de l'année.
 *     Le rendement relatif est le facteur le plus limitant (loi du minimum).
 *  3. Rotation : les campagnes déjà planifiées deviennent l'historique des suivantes (délais de
 *     retour, précédent légumineuse, Aphanomyces…).
 *  4. Culture associée : chaque espèce est simulée, puis pondérée par sa part du LER publié.
 *  5. Marge = produits × prix − charges − irrigation (eau et énergie), avec les hypothèses de
 *     l'exploitant ; les rendements mesurés dans le Suivi recalent le potentiel de la parcelle.
 */

export type Option = { kind: "crop"; id: string } | { kind: "mix"; id: string };
export const optionKey = (o: Option) => `${o.kind}:${o.id}`;
export function parseOptionKey(k: string): Option | null {
  const [kind, id] = k.split(":");
  if (kind === "crop" && CROP_BY_ID[id]) return { kind, id };
  if (kind === "mix" && MIX_BY_ID[id]) return { kind, id };
  return null;
}
export function optionLabel(o: Option): string {
  return o.kind === "crop" ? CROP_BY_ID[o.id].label : associationOf(o.id)?.label ?? o.id;
}

export interface ProjectInput {
  /** Profil de la parcelle (climat moyen + historique réel), cf. `profileForParcel` */
  profile: ParcelProfile;
  /** Météo réelle des années passées (au moins 3 années complètes) */
  years: YearWeather[];
  irrigable: boolean;
  assumptions?: Assumptions;
  /** Rendements mesurés sur la parcelle (t/ha), par culture */
  measuredYields?: Record<string, number>;
  /** Facteur hors eau pour les cultures sans fiche FAO EcoCrop (repli sur le modèle d'adéquation de l'application) */
  fallbackFactor?: Record<string, number>;
}

/** Réponse d'une espèce au climat d'une campagne, indépendante de la rotation. */
interface ClimateResponse {
  harvestYears: number[];
  /** Rendement relatif à la parcelle de référence (1 = rendement national) par campagne analogue */
  factor: number[];
  /** Irrigation nette par campagne (mm), si la culture est irriguée */
  irrigationMm: number[];
  limiting: (string | null)[];
  irrigated: boolean;
  /** Note agronomique 0–100 sur le climat moyen (sans débouché ni rotation) */
  meanScore: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const quantile = (xs: number[], q: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export interface Band {
  p10: number;
  p50: number;
  p90: number;
  mean: number;
}
export const band = (xs: number[]): Band => ({ p10: quantile(xs, 0.1), p50: quantile(xs, 0.5), p90: quantile(xs, 0.9), mean: mean(xs) });

export class ProjectModel {
  readonly input: ProjectInput;
  readonly a: Assumptions;
  /** Campagnes analogues communes à toutes les cultures (année de récolte) */
  readonly scenarioYears: number[];
  private climate = new Map<string, ClimateResponse>();
  private rotation = new Map<string, { factor: number; notes: string[] }>();
  private noHistory: ParcelProfile;

  constructor(input: ProjectInput) {
    // Sans météo, aucune fourchette n'est calculable : on refuse plutôt que de renvoyer des valeurs vides
    if (!input.years.length) throw new Error("Projet : aucune année météo disponible pour la parcelle");
    this.input = input;
    this.a = input.assumptions ?? defaultAssumptions();
    const have = new Set(input.years.map((y) => y.year));
    // Une campagne d'hiver demande aussi l'automne précédent : on garde les années où les deux existent
    this.scenarioYears = input.years.map((y) => y.year).filter((y) => have.has(y - 1));
    if (this.scenarioYears.length < 2) this.scenarioYears = input.years.map((y) => y.year);
    this.noHistory = { ...input.profile, history: { previous_crop: { year: null, code_cultu: null, label: null }, rotation_history: [] } };
  }

  /** Réponse climatique d'une espèce, campagne par campagne (mise en cache). */
  response(cropId: string): ClimateResponse {
    const hit = this.climate.get(cropId);
    if (hit) return hit;
    const crop = CROP_BY_ID[cropId];
    const irrigated = this.input.irrigable && !!(this.a.crops[cropId] ?? crop.econ).irrigationMm;
    const scen = new Map(campaignScenarios(this.input.years, cropId).map((s) => [s.harvestYear, s]));
    // Même calcul sur la parcelle de référence, où le rendement national est atteint
    const refF = Math.max(0.2, cropFactor(REFERENCE_PROFILE, cropId, irrigated, irrigated, 1).f);
    const factor: number[] = [], irrigationMm: number[] = [], limiting: (string | null)[] = [], years: number[] = [];
    for (const y of this.scenarioYears) {
      const s = scen.get(y);
      if (!s) continue;
      const { f, lim, irr } = cropFactor(withWeather(this.noHistory, s), cropId, this.input.irrigable, irrigated, this.input.fallbackFactor?.[cropId] ?? 1);
      years.push(y);
      factor.push(clamp(f / refF, 0, MAX_RELATIVE));
      irrigationMm.push(irr);
      limiting.push(lim);
    }
    const meanEval = evaluateCrop(this.noHistory, cropId, this.input.irrigable);
    const meanScore = meanEval?.ecocrop ? meanEval.ecocrop.score : Math.round(mean(factor) * 100);
    const out = { harvestYears: years, factor, irrigationMm, limiting, irrigated, meanScore };
    this.climate.set(cropId, out);
    return out;
  }

  /** Effet de l'historique sur une culture (règles de rotation du Programme 2). */
  rotationFor(cropId: string, history: HistoryEntry[]) {
    const key = cropId + "|" + history.map((h) => `${h.year}${h.code}`).join(",");
    const hit = this.rotation.get(key);
    if (hit) return hit;
    const p: ParcelProfile = {
      ...this.input.profile,
      history: {
        previous_crop: history[0] ? { year: history[0].year, code_cultu: history[0].code, label: null } : { year: null, code_cultu: null, label: null },
        rotation_history: history.map((h) => ({ year: h.year, code_cultu: h.code, label: "" })),
      },
    };
    const r = evaluateCrop(p, cropId, this.input.irrigable);
    const out = { factor: r?.rotation.factor ?? 1, notes: r?.rotation.notes ?? [] };
    this.rotation.set(key, out);
    return out;
  }

  /** Rendement potentiel de la parcelle (t/ha) : référence, ou rendement mesuré recalé sur le climat. */
  potential(cropId: string, irrigated: boolean): number {
    const econ = this.a.crops[cropId] ?? CROP_BY_ID[cropId].econ;
    const ref = irrigated && econ.irrigatedYieldTPerHa ? econ.irrigatedYieldTPerHa : econ.yieldTPerHa;
    const measured = this.input.measuredYields?.[cropId];
    if (measured == null || measured <= 0) return ref;
    const f = mean(this.response(cropId).factor);
    return f > 0 ? clamp(measured / f, 0.5 * ref, 2 * ref) : ref;
  }

  price(cropId: string) {
    return (this.a.crops[cropId] ?? CROP_BY_ID[cropId].econ).pricePerT;
  }
}

/**
 * Parcelle de référence : limon profond de Beauce (pH 7, réserve utile 180 mm), climat normal du
 * Centre-Val de Loire, premier bassin français de grandes cultures. Les rendements de référence
 * (moyennes nationales Agreste) y sont réputés atteints. Le rendement prévu d'une parcelle est la
 * référence × (facteur de la parcelle cette année ÷ facteur de la parcelle de référence) : les
 * approximations communes du modèle (EcoCrop, bilan mensuel FAO-56) se compensent ainsi, et seul
 * reste l'écart dû au sol et à la météo de la parcelle.
 */
export const REFERENCE_PROFILE: ParcelProfile = {
  parcel: { id_parc: "reference", lat: 48.2, lon: 1.7 },
  soil: { ph: 7, texture: { clay_pct: 24, silt_pct: 60, sand_pct: 16 }, drainage: { available_water_capacity_mm: 180, hydromorphic: false } },
  climate: {
    temperatures: { annual_mean_c: 11.3, monthly_mean_c: [4, 5, 8, 10.5, 14, 17.5, 19.5, 19.5, 16, 12, 7.5, 4.5] },
    frost: { last_spring_frost_mm_dd: "04-10", first_autumn_frost_mm_dd: "10-30" },
    precipitation: { annual_mm: 645, monthly_mm: [50, 42, 45, 48, 60, 50, 52, 45, 48, 58, 55, 52] },
    evapotranspiration: { annual_etp_mm: 745, monthly_et0_mm: [10, 20, 45, 72, 100, 120, 132, 112, 70, 36, 18, 10] },
  },
  relief_and_environment: { slope_pct: 1 },
  history: { previous_crop: { year: null, code_cultu: null, label: null }, rotation_history: [] },
};

/** Une bonne parcelle ne dépasse pas la référence de plus de 15 % (au-delà, le modèle n'est plus crédible). */
const MAX_RELATIVE = 1.15;

/** Facteur de rendement d'une espèce sur un profil (facteur le plus limitant, méthode EcoCrop + FAO-33). */
function cropFactor(p: ParcelProfile, cropId: string, irrigable: boolean, irrigated: boolean, other: number): { f: number; lim: string | null; irr: number } {
  const r = evaluateCrop(p, cropId, irrigable);
  const heat = heatFactor(p, cropId);
  if (r?.ecocrop) {
    const eco = r.ecocrop.score / 100;
    return heat < eco
      ? { f: heat, lim: "Chaleur pour mûrir", irr: irrigated ? r.water?.irrigationMm ?? 0 : 0 }
      : { f: eco, lim: r.ecocrop.limiting, irr: irrigated ? r.water?.irrigationMm ?? 0 : 0 };
  }
  // Pas de fiche EcoCrop : eau FAO-56 / FAO-33 + facteur hors eau du modèle d'adéquation
  const wb = waterBalance(p, cropId);
  const ky = FAO33_KY[cropId] ?? 1;
  const water = !wb || wb.etcMm <= 0 || irrigated ? 1 : clamp(1 - (ky * wb.irrigationMm) / wb.etcMm, 0, 1);
  const f = Math.min(water, other, heat);
  return { f, lim: f < 1 ? (f === heat ? "Chaleur pour mûrir" : water <= other ? "Alimentation en eau" : "Sol / relief") : null, irr: irrigated ? wb?.irrigationMm ?? 0 : 0 };
}

/**
 * Chaleur disponible pour les cultures d'été : somme de températures base 6 °C d'avril à septembre,
 * comparée au besoin de la culture (`gddSummerMin`, Arvalis / Terres Inovia, repris du modèle
 * d'adéquation). Calculée avec les températures de l'année simulée : un été frais pénalise le maïs ou
 * le tournesol, ce que les fiches EcoCrop (température moyenne) ne voient pas.
 */
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export function heatFactor(p: ParcelProfile, cropId: string): number {
  const need = CROP_BY_ID[cropId]?.req.gddSummerMin;
  const t = p.climate.temperatures.monthly_mean_c;
  if (!need || t.length !== 12) return 1;
  let gdd = 0;
  for (let m = 3; m <= 8; m++) gdd += Math.max(0, (t[m] ?? 0) - 6) * DAYS[m];
  const ratio = gdd / need;
  return ratio >= 1 ? 1 : clamp(ratio ** 2, 0.3, 1);
}

/** Une campagne de l'historique : année de récolte et code RPG. */
export interface HistoryEntry {
  year: number;
  code: string;
}

export function historyFromProfile(p: ParcelProfile): HistoryEntry[] {
  return p.history.rotation_history
    .map((h) => ({ year: h.year, code: h.code_cultu }))
    .sort((a, b) => b.year - a.year);
}

/** Codes RPG d'une option, pour l'inscrire dans l'historique des campagnes suivantes. */
function codesOf(o: Option): string[] {
  const ids = o.kind === "crop" ? [o.id] : MIX_BY_ID[o.id].members.map((m) => m.cropId).filter((x): x is string => !!x);
  return ids.map((id) => CROP_BY_ID[id]?.rpgCodes[0]).filter((c): c is string => !!c);
}

/**
 * Rotation → effet sur le rendement : blé sur blé (note 0,85) ≈ −9 %, conforme aux références
 * (−10 % environ) ; un retour très rapide (note 0,5) ≈ −30 %.
 */
const rotationYield = (factor: number) => clamp(1 - 0.6 * (1 - factor), 0.5, 1.05);

export interface CampaignResult {
  index: number;
  harvestYear: number;
  option: Option;
  label: string;
  /** Rendement par produit (t/ha), fourchette sur les campagnes analogues */
  products: { cropId: string; label: string; yield: Band }[];
  margin: Band;
  /** Marge de chaque campagne analogue (même ordre que `scenarioYears`) */
  marginByScenario: number[];
  irrigationMm: Band | null;
  /** Probabilité de marge négative */
  lossProbability: number;
  limiting: string | null;
  notes: string[];
  /** Note agronomique 0–100 */
  score: number;
  blocked: string | null;
}

const NITROGEN_CREDIT_KG = 40;

/** Simule une campagne : option choisie, historique des campagnes précédentes. */
export function simulateCampaign(m: ProjectModel, option: Option, history: HistoryEntry[], harvestYear: number, index: number, previous?: Option): CampaignResult {
  const notes: string[] = [];
  const members: { cropId: string; ry: number }[] =
    option.kind === "crop" ? [{ cropId: option.id, ry: 1 }] : MIX_BY_ID[option.id].members.filter((x) => x.cropId).map((x) => ({ cropId: x.cropId!, ry: x.ry }));
  const sameAsBefore = previous && optionKey(previous) === optionKey(option);
  const perennial = option.kind === "crop" ? PERENNIAL_CROPS[option.id] : MIX_BY_ID[option.id].perennialYears;
  // Années consécutives déjà passées avec la même culture pérenne
  let streak = 0;
  if (perennial && sameAsBefore) {
    const codes = codesOf(option).join();
    for (const h of groupByYear(history)) {
      if (h.codes.join() === codes) streak++;
      else break;
    }
  }
  let blocked: string | null = null;
  if (perennial && streak >= perennial) blocked = `Au-delà de ${perennial} ans, la ${optionLabel(option).toLowerCase()} est à retourner`;

  const scenarioYears = m.scenarioYears;
  const margins = scenarioYears.map(() => 0);
  const products: CampaignResult["products"] = [];
  const irrigation = scenarioYears.map(() => 0);
  const limitingCount = new Map<string, number>();
  const memberScores: number[] = [];
  let anyIrrigated = false;

  const lastCodes = groupByYear(history)[0]?.codes ?? [];
  for (const mem of members) {
    const crop = CROP_BY_ID[mem.cropId];
    // Même culture deux ans de suite alors qu'elle demande un délai de retour : à exclure (maladies, ravageurs)
    if (!(perennial && sameAsBefore) && crop.returnYears > 1 && crop.rpgCodes.some((c) => lastCodes.includes(c))) {
      blocked ??= `Retour trop rapide : ${crop.label.toLowerCase()} demande ${crop.returnYears} ans entre deux cultures`;
    }
    const resp = m.response(mem.cropId);
    const rot = perennial && sameAsBefore ? { factor: 1, notes: [] } : m.rotationFor(mem.cropId, history);
    rot.notes.forEach((n) => notes.includes(n) || notes.push(n));
    // Année d'implantation d'une culture pérenne : production réduite (≈ 60 % d'une année pleine)
    const establishment = perennial && !sameAsBefore ? 0.6 : 1;
    const pot = m.potential(mem.cropId, resp.irrigated) * rotationYield(rot.factor) * establishment;
    const price = m.price(mem.cropId);
    const ys = scenarioYears.map((y) => {
      const i = resp.harvestYears.indexOf(y);
      const f = i >= 0 ? resp.factor[i] : mean(resp.factor);
      if (i >= 0 && resp.limiting[i]) limitingCount.set(resp.limiting[i]!, (limitingCount.get(resp.limiting[i]!) ?? 0) + 1);
      return pot * f * mem.ry;
    });
    ys.forEach((y, k) => (margins[k] += y * price));
    products.push({ cropId: mem.cropId, label: CROP_BY_ID[mem.cropId].label, yield: band(ys) });
    memberScores.push(Math.round(resp.meanScore * rot.factor));
    if (resp.irrigated) {
      anyIrrigated = true;
      scenarioYears.forEach((y, k) => {
        const i = resp.harvestYears.indexOf(y);
        // Une espèce associée n'occupe qu'une partie de la surface : irrigation au prorata de sa part du LER
        const share = members.length > 1 ? mem.ry / members.reduce((s, x) => s + x.ry, 0) : 1;
        irrigation[k] += (i >= 0 ? resp.irrigationMm[i] : mean(resp.irrigationMm)) * share;
      });
    }
  }

  // Charges : culture pure = charges de l'exploitant ; association = charges des espèces au prorata,
  // moins l'azote économisé, plus le triage du grain (≈ 30 €/ha)
  let cost: number;
  if (option.kind === "crop") {
    cost = (m.a.crops[option.id] ?? CROP_BY_ID[option.id].econ).variableCostPerHa;
  } else {
    const spec = MIX_BY_ID[option.id];
    const econId = associationOf(option.id)?.economicCropId;
    const totalRy = members.reduce((s, x) => s + x.ry, 0) || 1;
    cost = econId
      ? (m.a.crops[econId] ?? CROP_BY_ID[econId].econ).variableCostPerHa
      : members.reduce((s, x) => s + (m.a.crops[x.cropId] ?? CROP_BY_ID[x.cropId].econ).variableCostPerHa * (x.ry / totalRy), 0) -
        spec.nSavingKg * m.a.nitrogenPricePerKg + (members.length > 1 ? 30 : 0);
  }
  // Arrière-effet azote d'un précédent légumineuse sur une culture non fixatrice
  const prevCodes = groupByYear(history)[0]?.codes ?? [];
  const prevFixes = prevCodes.some((c) => CROPS.find((x) => x.rpgCodes.includes(c))?.nFixing);
  const fixesNow = members.some((x) => CROP_BY_ID[x.cropId].nFixing);
  if (prevFixes && !fixesNow) {
    cost -= NITROGEN_CREDIT_KG * m.a.nitrogenPricePerKg;
    notes.push(`Précédent légumineuse : environ ${NITROGEN_CREDIT_KG} kg N/ha d'engrais économisés`);
  }
  const e = m.a.energy;
  const irrigationCost = (mm: number) => mm * 10 * (e.kWhPerM3 * e.pricePerKWh + e.waterFeePerM3);
  const marginByScenario = margins.map((r, k) => r - Math.max(0, cost) - irrigationCost(irrigation[k]));
  const limiting = [...limitingCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    index,
    harvestYear,
    option,
    label: optionLabel(option),
    products,
    margin: band(marginByScenario),
    marginByScenario,
    irrigationMm: anyIrrigated ? band(irrigation) : null,
    lossProbability: marginByScenario.filter((x) => x < 0).length / (marginByScenario.length || 1),
    limiting,
    notes,
    score: option.kind === "mix" ? mixSuitability(memberScores) : memberScores[0] ?? 0,
    blocked,
  };
}

function groupByYear(history: HistoryEntry[]): { year: number; codes: string[] }[] {
  const by = new Map<number, string[]>();
  for (const h of history) by.set(h.year, [...(by.get(h.year) ?? []), h.code]);
  return [...by.entries()].sort((a, b) => b[0] - a[0]).map(([year, codes]) => ({ year, codes }));
}

function pushHistory(history: HistoryEntry[], o: Option, year: number): HistoryEntry[] {
  // L'espèce principale d'abord : c'est elle qui sert de précédent
  return [...codesOf(o).map((code) => ({ year, code })), ...history];
}

export interface PlanResult {
  campaigns: CampaignResult[];
  /** Marge cumulée (€/ha) sur l'horizon, fourchette tirée de 2 000 enchaînements d'années possibles */
  cumulative: Band;
  /** Fourchette de la marge cumulée à la fin de chaque campagne (pour le graphique) */
  cumulativeByYear: Band[];
  lossYearsExpected: number;
}

/** Générateur pseudo-aléatoire reproductible (mulberry32) : même plan, mêmes chiffres. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simule un plan complet ; les années futures sont tirées au hasard parmi les campagnes analogues. */
export function simulatePlan(m: ProjectModel, plan: Option[], firstHarvestYear: number, draws = 2000): PlanResult {
  let history = historyFromProfile(m.input.profile);
  const campaigns: CampaignResult[] = [];
  plan.forEach((o, i) => {
    const year = firstHarvestYear + i;
    campaigns.push(simulateCampaign(m, o, history, year, i, plan[i - 1]));
    history = pushHistory(history, o, year);
  });
  const S = m.scenarioYears.length;
  const rand = rng(42);
  const cumulativeDraws: number[][] = plan.map(() => []);
  let losses = 0;
  for (let d = 0; d < draws; d++) {
    let total = 0;
    for (let i = 0; i < campaigns.length; i++) {
      const v = campaigns[i].marginByScenario[Math.floor(rand() * S)];
      if (v < 0) losses++;
      total += v;
      cumulativeDraws[i].push(total);
    }
  }
  const cumulativeByYear = cumulativeDraws.map(band);
  return {
    campaigns,
    cumulative: cumulativeByYear[cumulativeByYear.length - 1] ?? band([0]),
    cumulativeByYear,
    lossYearsExpected: losses / draws,
  };
}

export interface OptimizeOptions {
  horizon: number;
  firstHarvestYear: number;
  /** 0 = maximiser la marge moyenne ; 1 = maximiser la marge des mauvaises années (P10) */
  prudence: number;
  includeMixes: boolean;
  includeNiche: boolean;
  /** Betterave, pomme de terre : contrat avec une usine et matériel spécifique (arracheuse, stockage) */
  includeIndustrial?: boolean;
  /** Luzerne, prairies : à valoriser par un élevage ou un acheteur de foin */
  includeForage?: boolean;
  /** Campagnes imposées par l'exploitant (index → option) */
  fixed?: Record<number, Option>;
  beamWidth?: number;
}

/** Cultures industrielles : débouché sous contrat d'usine (sucrerie, féculerie) et matériel dédié. */
export const INDUSTRIAL_CROPS = ["betterave", "pomme_de_terre"];

/** Options envisageables sur la parcelle. */
export function candidateOptions(opts: Pick<OptimizeOptions, "includeMixes" | "includeNiche" | "includeIndustrial" | "includeForage">): Option[] {
  const isForage = (id: string) => CROP_BY_ID[id]?.family === "fourrage";
  const crops: Option[] = CROPS.filter((c) => !c.components && c.id !== "jachere_mellifere" && (opts.includeNiche || c.market !== "contrat") && (opts.includeIndustrial || !INDUSTRIAL_CROPS.includes(c.id)) && (opts.includeForage || !isForage(c.id))).map((c) => ({ kind: "crop", id: c.id }));
  const mixes: Option[] = opts.includeMixes
    ? MIX_SPECS.filter((s) => (opts.includeNiche || !s.members.some((x) => x.cropId && CROP_BY_ID[x.cropId].market === "contrat")) && (opts.includeForage || !s.members.some((x) => x.cropId && isForage(x.cropId)))).map((s) => ({ kind: "mix", id: s.id }))
    : [];
  return [...crops, ...mixes];
}

const objective = (c: CampaignResult, prudence: number) => {
  const v = c.margin.mean - prudence * (c.margin.mean - c.margin.p10);
  return c.blocked || !Number.isFinite(v) ? -1e9 : v;
};

/**
 * Meilleur enchaînement de cultures sur l'horizon : recherche en faisceau (beam search), chaque
 * campagne tenant compte de l'historique créé par les précédentes. Critère : marge moyenne,
 * corrigée du risque selon la prudence choisie (part du manque à gagner des mauvaises années).
 */
export function optimizePlan(m: ProjectModel, o: OptimizeOptions): Option[] {
  const candidates = candidateOptions(o);
  const width = o.beamWidth ?? 12;
  type Node = { plan: Option[]; history: HistoryEntry[]; value: number };
  let beam: Node[] = [{ plan: [], history: historyFromProfile(m.input.profile), value: 0 }];
  for (let i = 0; i < o.horizon; i++) {
    const year = o.firstHarvestYear + i;
    const choices = o.fixed?.[i] ? [o.fixed[i]] : candidates;
    const next: Node[] = [];
    for (const node of beam) {
      for (const c of choices) {
        const r = simulateCampaign(m, c, node.history, year, i, node.plan[i - 1]);
        next.push({ plan: [...node.plan, c], history: pushHistory(node.history, c, year), value: node.value + objective(r, o.prudence) });
      }
    }
    next.sort((a, b) => b.value - a.value);
    // Diversité : au plus deux branches qui finissent par la même culture
    const kept: Node[] = [];
    const seen = new Map<string, number>();
    for (const n of next) {
      const k = optionKey(n.plan[n.plan.length - 1]);
      if ((seen.get(k) ?? 0) >= 2) continue;
      seen.set(k, (seen.get(k) ?? 0) + 1);
      kept.push(n);
      if (kept.length >= width) break;
    }
    beam = kept;
  }
  return beam[0]?.plan ?? [];
}

/** Rotation actuelle prolongée : les cultures de l'historique répétées dans le même ordre. */
export function currentRotationPlan(p: ParcelProfile, horizon: number): Option[] {
  const seq = groupByYear(historyFromProfile(p))
    .reverse()
    .map((h) => CROPS.find((c) => c.rpgCodes.includes(h.codes[0])))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c): Option => {
      const mix = c.components ? MIX_SPECS.find((s) => associationOf(s.id)?.economicCropId === c.id) : undefined;
      return mix ? { kind: "mix", id: mix.id } : { kind: "crop", id: c.id };
    });
  if (!seq.length) return [];
  return Array.from({ length: horizon }, (_, i) => seq[i % seq.length]);
}

/** Classement des cultures associées pour la prochaine campagne : aptitude par espèce et marge prévue. */
export function rankMixes(m: ProjectModel, firstHarvestYear: number) {
  const history = historyFromProfile(m.input.profile);
  return MIX_SPECS.map((spec: MixSpec) => {
    const r = simulateCampaign(m, { kind: "mix", id: spec.id }, history, firstHarvestYear, 0);
    const members = spec.members.map((x) => ({ name: x.name, cropId: x.cropId, score: x.cropId ? m.response(x.cropId).meanScore : null }));
    return { spec, assoc: associationOf(spec.id)!, result: r, members };
  }).sort((a, b) => b.result.score - a.result.score || b.result.margin.mean - a.result.margin.mean);
}
