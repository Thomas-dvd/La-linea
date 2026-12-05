import { CROP_BY_ID, CROPS } from "./crops.js";
import { evaluateOption, NO_SHOCK, type Assumptions, type OptionEval, type ParcelContext, type Shocks } from "./economics.js";

export type Objective = "marge" | "diversite" | "resilience";

export interface Constraints {
  /** Part maximale d'une même culture dans la surface (0–1) */
  maxCropShare: number;
  /** Volume d'eau d'irrigation disponible sur l'exploitation (m³), null = pas de limite */
  maxWaterM3: number | null;
  /** Mode diversité : marge minimale exigée en fraction de la marge maximale atteignable */
  minMarginRatio: number;
  /** Score d'adéquation minimal pour proposer une culture */
  minSuitability: number;
  /**
   * Cultures que l'exploitant accepte de cultiver (débouchés, matériel). Vide = cultures par défaut :
   * toutes sauf les filières de niche sous contrat, sauf si la parcelle en porte déjà une.
   */
  allowedCropIds: string[];
}

/** Cultures proposées quand l'exploitant n'a rien restreint : celles à collecte généralisée. */
export const DEFAULT_CROP_IDS: string[] = CROPS.filter((c) => !c.market).map((c) => c.id);

/** Cultures envisagées pour une parcelle quand la liste autorisée est vide. */
export function defaultCropIdsFor(ctx: { suitability: Record<string, unknown>; currentCropId?: string; previousCropId?: string }): string[] {
  return Object.keys(ctx.suitability).filter((id) => !CROP_BY_ID[id]?.market || id === ctx.currentCropId || id === ctx.previousCropId);
}

export const DEFAULT_CONSTRAINTS: Constraints = {
  maxCropShare: 0.4,
  maxWaterM3: null,
  minMarginRatio: 0.9,
  minSuitability: 55,
  allowedCropIds: [],
};

export interface StressScenario {
  id: string;
  label: string;
  shocks: Shocks;
}

/** Scénarios de stress-test standard — coefficients explicites, pas des probabilités. */
export function standardStressScenarios(): StressScenario[] {
  const cereals = ["ble_tendre", "ble_dur", "orge_hiver", "orge_printemps", "triticale", "mais_grain", "sorgho", "avoine", "seigle", "epeautre", "sarrasin"];
  const oilProt = ["colza", "tournesol", "soja", "pois", "feverole", "pois_chiche", "lentille", "chanvre", "lin", "lupin"];
  return [
    { id: "base", label: "Année de référence", shocks: NO_SHOCK },
    { id: "secheresse", label: "Sécheresse sévère (type 2022)", shocks: { ...NO_SHOCK, drought: 0.7 } },
    { id: "prix_cereales", label: "Prix des céréales −25 %", shocks: { ...NO_SHOCK, priceMultiplierByCrop: Object.fromEntries(cereals.map((c) => [c, 0.75])) } },
    { id: "prix_oleo", label: "Prix oléo-protéagineux −25 %", shocks: { ...NO_SHOCK, priceMultiplierByCrop: Object.fromEntries(oilProt.map((c) => [c, 0.75])) } },
    { id: "energie", label: "Électricité ×2", shocks: { ...NO_SHOCK, energyPriceMultiplier: 2 } },
  ];
}

export interface Assignment {
  parcelId: string;
  cropId: string;
  irrigated: boolean;
  eval: OptionEval;
  marginEUR: number;
}

export interface PlanSummary {
  assignments: Assignment[];
  areaHa: number;
  revenueEUR: number;
  variableCostEUR: number;
  energyCostEUR: number;
  marginEUR: number;
  waterM3: number;
  kWh: number;
  cropShares: Record<string, number>;
  /** Indice de Simpson 1 − Σ p² (diversité des cultures, pas une mesure de biodiversité) */
  diversityIndex: number;
  cropCount: number;
  legumeShare: number;
  stress: { id: string; label: string; marginEUR: number }[];
  worstCaseMarginEUR: number;
  warnings: string[];
}

interface Option { cropId: string; irrigated: boolean; base: OptionEval }

export function parcelOptions(ctx: ParcelContext, a: Assumptions, c: Constraints): Option[] {
  const ids = ctx.lockedCropId ? [ctx.lockedCropId] : c.allowedCropIds.length ? c.allowedCropIds : defaultCropIdsFor(ctx);
  const out: Option[] = [];
  for (const id of ids) {
    if (!CROP_BY_ID[id]) continue;
    const suit = ctx.suitability[id];
    if (!ctx.lockedCropId && suit && suit.score < c.minSuitability) continue;
    const variants = ctx.irrigable && (a.crops[id]?.irrigationMm ?? 0) > 0 ? [false, true] : [false];
    for (const irr of variants) {
      const ev = evaluateOption(ctx, id, irr, a);
      if (ev.blocked && !ctx.lockedCropId) continue;
      out.push({ cropId: id, irrigated: irr, base: ev });
    }
  }
  return out.sort((x, y) => y.base.marginPerHa - x.base.marginPerHa || x.cropId.localeCompare(y.cropId));
}

/** Résume un plan (choix par parcelle) avec stress-tests. */
export function summarize(
  contexts: ParcelContext[],
  choice: { cropId: string; irrigated: boolean }[],
  a: Assumptions,
  scenarios: StressScenario[] = standardStressScenarios(),
  constraints?: Constraints,
): PlanSummary {
  const assignments: Assignment[] = contexts.map((ctx, i) => {
    const ev = evaluateOption(ctx, choice[i].cropId, choice[i].irrigated, a);
    return { parcelId: ctx.parcelId, cropId: choice[i].cropId, irrigated: choice[i].irrigated, eval: ev, marginEUR: ev.marginPerHa * ctx.areaHa };
  });
  const area = contexts.reduce((s, c) => s + c.areaHa, 0);
  const shares: Record<string, number> = {};
  assignments.forEach((as, i) => (shares[as.cropId] = (shares[as.cropId] ?? 0) + contexts[i].areaHa / (area || 1)));
  const diversity = 1 - Object.values(shares).reduce((s, p) => s + p * p, 0);
  const legumeShare = Object.entries(shares).reduce((s, [id, p]) => s + (CROP_BY_ID[id]?.nFixing ? p : 0), 0);
  const sum = (f: (as: Assignment, i: number) => number) => assignments.reduce((s, as, i) => s + f(as, i), 0);
  const stress = scenarios.map((sc) => ({
    id: sc.id,
    label: sc.label,
    marginEUR: contexts.reduce((s, ctx, i) => s + evaluateOption(ctx, choice[i].cropId, choice[i].irrigated, a, sc.shocks).marginPerHa * ctx.areaHa, 0),
  }));
  const warnings: string[] = [];
  assignments.forEach((as, i) => {
    if (as.eval.blocked) warnings.push(`${contexts[i].name} : ${as.eval.blocked}`);
  });
  const waterM3 = sum((as, i) => as.eval.waterM3PerHa * contexts[i].areaHa);
  if (constraints) {
    for (const [id, p] of Object.entries(shares)) {
      if (p > constraints.maxCropShare + 1e-6) warnings.push(`${CROP_BY_ID[id]?.label ?? id} occupe ${(p * 100).toFixed(0)} % (> ${(constraints.maxCropShare * 100).toFixed(0)} % autorisés)`);
    }
    if (constraints.maxWaterM3 != null && waterM3 > constraints.maxWaterM3 + 1) warnings.push(`Eau d'irrigation ${Math.round(waterM3)} m³ > volume disponible ${constraints.maxWaterM3} m³`);
  }
  return {
    assignments,
    areaHa: area,
    revenueEUR: sum((as, i) => as.eval.revenuePerHa * contexts[i].areaHa),
    variableCostEUR: sum((as, i) => as.eval.variableCostPerHa * contexts[i].areaHa),
    energyCostEUR: sum((as, i) => as.eval.energyCostPerHa * contexts[i].areaHa),
    marginEUR: sum((as) => as.marginEUR),
    waterM3,
    kWh: sum((as, i) => as.eval.kWhPerHa * contexts[i].areaHa),
    cropShares: shares,
    diversityIndex: diversity,
    cropCount: Object.keys(shares).length,
    legumeShare,
    stress,
    worstCaseMarginEUR: Math.min(...stress.map((s) => s.marginEUR)),
    warnings,
  };
}

export interface OptimizeResult {
  ok: boolean;
  plan: PlanSummary | null;
  message: string;
  iterations: number;
  /** Part maximale réellement appliquée (relevée si le découpage en parcelles empêche la valeur demandée) */
  effectiveMaxCropShare?: number;
  /** Explication à afficher quand une contrainte a été ajustée automatiquement */
  notes?: string[];
}

/**
 * Part maximale atteignable : une culture occupe une parcelle entière, donc aucune culture ne peut descendre
 * sous la part de la plus grande parcelle (100 % avec une seule parcelle).
 */
export function minAchievableShare(contexts: ParcelContext[]): number {
  const area = contexts.reduce((s, x) => s + x.areaHa, 0);
  return area > 0 ? Math.max(...contexts.map((x) => x.areaHa / area)) : 1;
}

/**
 * Optimisation sous contraintes — recherche locale déterministe (heuristique).
 * Départ glouton (meilleure marge/ha), puis améliorations parcelle par parcelle jusqu'à stabilité.
 * Contraintes dures traitées par pénalité ; un plan qui les viole encore est signalé comme non admissible.
 */
export function optimize(
  contexts: ParcelContext[],
  a: Assumptions,
  objective: Objective,
  c: Constraints = DEFAULT_CONSTRAINTS,
  scenarios: StressScenario[] = standardStressScenarios(),
): OptimizeResult {
  if (!contexts.length) return { ok: false, plan: null, message: "Aucune parcelle sélectionnée.", iterations: 0 };
  // Contrainte de part maximale ramenée au minimum atteignable avec ce découpage en parcelles
  const notes: string[] = [];
  const floorShare = minAchievableShare(contexts);
  if (c.maxCropShare < floorShare - 1e-9) {
    notes.push(
      contexts.length === 1
        ? "Une seule parcelle : elle porte forcément une seule culture (100 %). Pour diversifier, découpez-la en plusieurs parcelles."
        : `La plus grande parcelle représente ${Math.round(floorShare * 100)} % de la surface : la part maximale par culture a été portée de ${Math.round(c.maxCropShare * 100)} % à ${Math.round(floorShare * 100)} %. Découpez les grandes parcelles pour aller plus bas.`,
    );
    c = { ...c, maxCropShare: floorShare };
  }
  const options = contexts.map((ctx) => parcelOptions(ctx, a, c));
  const empty = contexts.filter((_, i) => options[i].length === 0);
  if (empty.length) {
    return { ok: false, plan: null, message: `Aucune culture admissible pour : ${empty.map((e) => e.name).join(", ")}. Élargissez la liste des cultures ou baissez le seuil d'adéquation.`, iterations: 0 };
  }
  const area = contexts.reduce((s, x) => s + x.areaHa, 0);
  // Marges par scénario précalculées : [parcelle][option][scénario]
  const margins = contexts.map((ctx, i) =>
    options[i].map((o) => scenarios.map((sc) => evaluateOption(ctx, o.cropId, o.irrigated, a, sc.shocks).marginPerHa * ctx.areaHa)),
  );
  const water = contexts.map((ctx, i) => options[i].map((o) => o.base.waterM3PerHa * ctx.areaHa));

  const evalPlan = (pick: number[]) => {
    const totals = scenarios.map((_, s) => pick.reduce((acc, oi, pi) => acc + margins[pi][oi][s], 0));
    const shares = new Map<string, number>();
    pick.forEach((oi, pi) => {
      const id = options[pi][oi].cropId;
      shares.set(id, (shares.get(id) ?? 0) + contexts[pi].areaHa / area);
    });
    let penalty = 0;
    for (const p of shares.values()) if (p > c.maxCropShare + 1e-9) penalty += (p - c.maxCropShare) * 1e7;
    const w = pick.reduce((acc, oi, pi) => acc + water[pi][oi], 0);
    if (c.maxWaterM3 != null && w > c.maxWaterM3) penalty += (w - c.maxWaterM3) * 1e3;
    const simpson = 1 - [...shares.values()].reduce((s, p) => s + p * p, 0);
    return { base: totals[0], worst: Math.min(...totals), simpson, penalty };
  };

  const run = (score: (e: ReturnType<typeof evalPlan>) => number) => {
    let pick = options.map(() => 0);
    let best = score(evalPlan(pick));
    let iterations = 0;
    for (let sweep = 0; sweep < 60; sweep++) {
      let improved = false;
      for (let pi = 0; pi < contexts.length; pi++) {
        for (let oi = 0; oi < options[pi].length; oi++) {
          if (oi === pick[pi]) continue;
          const cand = pick.slice();
          cand[pi] = oi;
          const s = score(evalPlan(cand));
          iterations++;
          if (s > best + 1e-6) {
            best = s;
            pick = cand;
            improved = true;
          }
        }
      }
      // Échanges de cultures entre deux parcelles (aide à respecter les quotas de surface)
      if (!improved) {
        for (let p1 = 0; p1 < contexts.length && !improved; p1++) {
          for (let p2 = p1 + 1; p2 < contexts.length && !improved; p2++) {
            const o1 = options[p1].findIndex((o) => o.cropId === options[p2][pick[p2]].cropId);
            const o2 = options[p2].findIndex((o) => o.cropId === options[p1][pick[p1]].cropId);
            if (o1 < 0 || o2 < 0) continue;
            const cand = pick.slice();
            cand[p1] = o1;
            cand[p2] = o2;
            const s = score(evalPlan(cand));
            iterations++;
            if (s > best + 1e-6) {
              best = s;
              pick = cand;
              improved = true;
            }
          }
        }
      }
      if (!improved) break;
    }
    return { pick, iterations, e: evalPlan(pick) };
  };

  const marginRun = run((e) => e.base - e.penalty);
  let result = marginRun;
  if (objective === "resilience") {
    result = run((e) => e.worst + 0.15 * e.base - e.penalty);
  } else if (objective === "diversite") {
    // Plancher de marge : base − |base| × (1 − ratio), juste aussi quand la marge est négative
    const floor = marginRun.e.base - Math.abs(marginRun.e.base) * (1 - c.minMarginRatio);
    result = run((e) => e.simpson * 1e6 - e.penalty - Math.max(0, floor - e.base) * 50);
  }
  const choice = result.pick.map((oi, pi) => ({ cropId: options[pi][oi].cropId, irrigated: options[pi][oi].irrigated }));
  const plan = summarize(contexts, choice, a, scenarios, c);
  const feasible = result.e.penalty === 0;
  const floorOk = objective !== "diversite" || plan.marginEUR >= marginRun.e.base - Math.abs(marginRun.e.base) * (1 - c.minMarginRatio) - 1;
  return {
    ok: feasible && floorOk,
    plan,
    effectiveMaxCropShare: c.maxCropShare,
    notes,
    iterations: marginRun.iterations + (result === marginRun ? 0 : result.iterations),
    message: !feasible
      ? "Aucun plan ne respecte toutes les contraintes : le meilleur compromis est affiché avec ses dépassements."
      : !floorOk
        ? "Le plancher de marge n'a pas pu être tenu avec la diversité demandée."
        : "Plan optimisé (recherche locale déterministe — heuristique, résultats reproductibles).",
  };
}
