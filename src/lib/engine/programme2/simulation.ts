import { CROP_BY_ID } from "../crops.js";
import { defaultAssumptions, type Assumptions, type ParcelContext } from "../economics.js";
import { DEFAULT_CONSTRAINTS, defaultCropIdsFor, optimize, summarize, type Constraints, type Objective, type PlanSummary } from "../optimizer.js";
import type { Suitability } from "../suitability";

/**
 * Simulation d'assolement pour le copilote : le moteur d'optimisation de la page Simulation,
 * exécuté côté serveur sur des contextes de parcelles envoyés par le navigateur.
 * Le copilote peut ainsi répondre à « et si je mettais du tournesol sur les Grands Champs ? »
 * ou « quel plan si je n'ai que 20 000 m³ d'eau ? » avec les mêmes calculs que l'écran.
 */

/** Contexte allégé transmis par le navigateur (les facteurs détaillés d'adéquation ne servent pas au calcul). */
export interface SimContext extends Omit<ParcelContext, "suitability"> {
  /** Précédent réel de la culture en place (pour évaluer l'assolement actuel) */
  actualPreviousCropId?: string;
  suitability: Record<string, Pick<Suitability, "score" | "yieldFactor" | "blockers">>;
}

export interface SimulationInput {
  contexts: SimContext[];
  assumptions: Assumptions;
  constraints: Constraints;
}

/** Réduit un contexte d'optimisation à ce que le moteur utilise réellement (≈ 2 Ko par parcelle). */
export function compactContext(ctx: ParcelContext, actualPreviousCropId?: string): SimContext {
  return {
    ...ctx,
    actualPreviousCropId,
    suitability: Object.fromEntries(
      Object.entries(ctx.suitability).map(([id, s]) => [id, { score: Math.round(s.score), yieldFactor: +s.yieldFactor.toFixed(3), blockers: s.blockers }]),
    ),
  };
}

const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const str = (v: unknown, max = 120): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
const cropId = (v: unknown): string | undefined => (typeof v === "string" && CROP_BY_ID[v] ? v : undefined);

/** Validation des données envoyées par le navigateur (non fiables) : valeurs bornées, cultures connues. */
export function parseSimulation(raw: unknown): SimulationInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { contextes?: unknown; hypotheses?: unknown; contraintes?: unknown };
  if (!Array.isArray(r.contextes)) return null;
  const contexts: SimContext[] = [];
  for (const c of r.contextes.slice(0, 60)) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const parcelId = str(o.parcelId);
    const name = str(o.name);
    const areaHa = num(o.areaHa, 0.001, 10_000);
    if (!parcelId || !name || areaHa == null || !o.suitability || typeof o.suitability !== "object") continue;
    const suitability: SimContext["suitability"] = {};
    for (const [id, s] of Object.entries(o.suitability as Record<string, unknown>)) {
      if (!CROP_BY_ID[id] || !s || typeof s !== "object") continue;
      const so = s as Record<string, unknown>;
      const score = num(so.score, 0, 100);
      const yieldFactor = num(so.yieldFactor, 0, 2);
      if (score == null || yieldFactor == null) continue;
      const blockers = Array.isArray(so.blockers) ? so.blockers.filter((b): b is string => typeof b === "string").slice(0, 5).map((b) => b.slice(0, 200)) : [];
      suitability[id] = { score, yieldFactor, blockers };
    }
    const measured: Record<string, number> = {};
    if (o.measuredYields && typeof o.measuredYields === "object") {
      for (const [id, y] of Object.entries(o.measuredYields as Record<string, unknown>)) {
        const v = num(y, 0, 200);
        if (CROP_BY_ID[id] && v != null) measured[id] = v;
      }
    }
    contexts.push({
      parcelId,
      name,
      areaHa,
      irrigable: o.irrigable === true,
      previousCropId: cropId(o.previousCropId),
      currentCropId: cropId(o.currentCropId),
      lockedCropId: cropId(o.lockedCropId),
      actualPreviousCropId: cropId(o.actualPreviousCropId),
      suitability,
      measuredYields: measured,
    });
  }
  if (!contexts.length) return null;

  // Hypothèses économiques de l'exploitant, fusionnées sur les références (valeurs bornées)
  const assumptions = defaultAssumptions();
  const h = (r.hypotheses && typeof r.hypotheses === "object" ? r.hypotheses : {}) as Partial<Assumptions>;
  if (h.crops && typeof h.crops === "object") {
    for (const [id, e] of Object.entries(h.crops)) {
      const base = assumptions.crops[id];
      if (!base || !e || typeof e !== "object") continue;
      const yieldT = num(e.yieldTPerHa, 0, 200);
      const irrYield = num(e.irrigatedYieldTPerHa, 0, 200);
      const price = num(e.pricePerT, 0, 20_000);
      const cost = num(e.variableCostPerHa, 0, 20_000);
      const irr = num(e.irrigationMm, 0, 1500);
      assumptions.crops[id] = {
        ...base,
        ...(yieldT != null && { yieldTPerHa: yieldT }),
        ...(irrYield != null && { irrigatedYieldTPerHa: irrYield }),
        ...(price != null && { pricePerT: price }),
        ...(cost != null && { variableCostPerHa: cost }),
        ...(irr != null && { irrigationMm: irr }),
      };
    }
  }
  if (h.energy && typeof h.energy === "object") {
    assumptions.energy = {
      kWhPerM3: num(h.energy.kWhPerM3, 0, 5) ?? assumptions.energy.kWhPerM3,
      pricePerKWh: num(h.energy.pricePerKWh, 0, 5) ?? assumptions.energy.pricePerKWh,
      waterFeePerM3: num(h.energy.waterFeePerM3, 0, 5) ?? assumptions.energy.waterFeePerM3,
    };
  }
  assumptions.nitrogenPricePerKg = num(h.nitrogenPricePerKg, 0, 20) ?? assumptions.nitrogenPricePerKg;

  const k = (r.contraintes && typeof r.contraintes === "object" ? r.contraintes : {}) as Partial<Constraints>;
  const constraints: Constraints = {
    maxCropShare: num(k.maxCropShare, 0.05, 1) ?? DEFAULT_CONSTRAINTS.maxCropShare,
    maxWaterM3: k.maxWaterM3 === null ? null : num(k.maxWaterM3, 0, 1e9) ?? DEFAULT_CONSTRAINTS.maxWaterM3,
    minMarginRatio: num(k.minMarginRatio, 0, 1) ?? DEFAULT_CONSTRAINTS.minMarginRatio,
    minSuitability: num(k.minSuitability, 0, 100) ?? DEFAULT_CONSTRAINTS.minSuitability,
    allowedCropIds: Array.isArray(k.allowedCropIds) ? k.allowedCropIds.filter((id): id is string => !!cropId(id)) : [],
  };
  return { contexts, assumptions, constraints };
}

const round = (x: number) => Math.round(x);

/** Résumé d'un plan pour le modèle de langage (libellés lisibles, montants arrondis). */
function describePlan(p: PlanSummary, contexts: SimContext[]) {
  // Au-delà de 8 parcelles, les notes par parcelle sont omises pour tenir dans la réponse d'outil
  const withNotes = contexts.length <= 8;
  return {
    marge_totale_eur: round(p.marginEUR),
    chiffre_affaires_eur: round(p.revenueEUR),
    charges_eur: round(p.variableCostEUR + p.energyCostEUR),
    eau_irrigation_m3: round(p.waterM3),
    electricite_kwh: round(p.kWh),
    nombre_cultures: p.cropCount,
    indice_diversite: +p.diversityIndex.toFixed(2),
    part_legumineuses_pct: round(p.legumeShare * 100),
    parts_pct: Object.fromEntries(Object.entries(p.cropShares).map(([id, s]) => [CROP_BY_ID[id]?.label ?? id, round(s * 100)])),
    parcelles: p.assignments.map((a, i) => ({
      parcelle: contexts[i].name,
      ha: +contexts[i].areaHa.toFixed(2),
      culture: CROP_BY_ID[a.cropId]?.label ?? a.cropId,
      culture_id: a.cropId,
      irriguee: a.irrigated,
      eau_m3_ha: round(a.eval.waterM3PerHa),
      marge_eur_ha: round(a.eval.marginPerHa),
      ...(withNotes ? { notes: a.eval.notes } : {}),
    })),
    stress_tests: p.stress.map((s) => ({ scenario: s.label, marge_eur: round(s.marginEUR) })),
    pire_cas_eur: round(p.worstCaseMarginEUR),
    alertes: p.warnings,
  };
}

/** Assolement actuel (cultures en place), si toutes les parcelles en ont une. */
function baselinePlan(sim: SimulationInput): PlanSummary | null {
  if (!sim.contexts.every((c) => c.currentCropId)) return null;
  const ctx = sim.contexts.map((c) => ({ ...c, previousCropId: c.actualPreviousCropId, lockedCropId: undefined }));
  return summarize(
    ctx as ParcelContext[],
    ctx.map((c) => ({ cropId: c.currentCropId!, irrigated: c.irrigable && !!sim.assumptions.crops[c.currentCropId!]?.irrigationMm })),
    sim.assumptions,
  );
}

export interface SimulationArgs {
  objectif?: Objective;
  part_max_culture_pct?: number;
  eau_max_m3?: number | null;
  cultures_autorisees?: string[];
  cultures_exclues?: string[];
  /** Cultures imposées : nom ou identifiant de parcelle → culture */
  imposer?: { parcelle: string; culture: string }[];
  /** Multiplicateurs de prix (ex. { ble_tendre: 0.8 } pour −20 %) */
  prix?: Record<string, number>;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/**
 * Lance l'optimisation avec les variantes demandées par l'exploitant et compare à l'assolement actuel.
 * Les contraintes non précisées reprennent celles réglées sur la page Simulation.
 */
export function simulatePlan(sim: SimulationInput, args: SimulationArgs = {}) {
  const objective: Objective = args.objectif && ["marge", "diversite", "resilience"].includes(args.objectif) ? args.objectif : "diversite";
  const c: Constraints = { ...sim.constraints };
  const share = num(args.part_max_culture_pct, 5, 100);
  if (share != null) c.maxCropShare = share / 100;
  if (args.eau_max_m3 === null) c.maxWaterM3 = null;
  else if (num(args.eau_max_m3, 0, 1e9) != null) c.maxWaterM3 = args.eau_max_m3!;
  const ignored: string[] = [];
  if (args.part_max_culture_pct != null && share == null) ignored.push(`part_max_culture_pct ${args.part_max_culture_pct} (attendu en %, entre 5 et 100)`);
  const askedAllowed = Array.isArray(args.cultures_autorisees) ? args.cultures_autorisees : null;
  for (const id of askedAllowed ?? []) if (!cropId(id)) ignored.push(`culture inconnue ${id}`);
  let allowed = askedAllowed ? askedAllowed.filter((id) => !!cropId(id)) : c.allowedCropIds;
  const excluded = new Set(Array.isArray(args.cultures_exclues) ? args.cultures_exclues : []);
  if (excluded.size) allowed = (allowed.length ? allowed : [...new Set(sim.contexts.flatMap((x) => defaultCropIdsFor(x)))]).filter((id) => !excluded.has(id));
  // Une liste vide voudrait dire « toutes les cultures » pour l'optimiseur : on refuse plutôt que d'ignorer la demande
  if ((askedAllowed || excluded.size) && !allowed.length) {
    return {
      objectif: objective, contraintes_appliquees: null, admissible: false,
      message: "Aucune culture restante après les restrictions et exclusions demandées : rien n'a été simulé.",
      remarques: ignored.length ? [`Ignoré (inconnu ou hors bornes) : ${ignored.join(", ")}`] : [],
      plan_propose: null, assolement_actuel: null, ecart_vs_actuel: null, hypotheses: "",
    };
  }
  c.allowedCropIds = allowed;

  const a: Assumptions = { ...sim.assumptions, crops: { ...sim.assumptions.crops } };
  for (const [id, m] of Object.entries(args.prix ?? {})) {
    const k = num(m, 0.2, 3);
    if (a.crops[id] && k != null) a.crops[id] = { ...a.crops[id], pricePerT: a.crops[id].pricePerT * k };
    else ignored.push(`prix ${id}`);
  }

  const contexts = sim.contexts.map((x) => ({ ...x }));
  for (const f of Array.isArray(args.imposer) ? args.imposer : []) {
    const n = norm(String(f?.parcelle ?? ""));
    const target = contexts.find((x) => x.parcelId === f?.parcelle || norm(x.name) === n) ?? contexts.find((x) => n && norm(x.name).includes(n));
    if (target && cropId(f?.culture)) target.lockedCropId = f.culture;
    else ignored.push(`imposer ${f?.culture} sur ${f?.parcelle}`);
  }

  const res = optimize(contexts as ParcelContext[], a, objective, c);
  const base = baselinePlan({ ...sim, assumptions: a });
  const plan = res.plan;
  return {
    objectif: objective,
    contraintes_appliquees: {
      part_max_culture_pct: round((res.effectiveMaxCropShare ?? c.maxCropShare) * 100),
      eau_max_m3: c.maxWaterM3,
      cultures_autorisees: c.allowedCropIds.length ? c.allowedCropIds : "toutes les cultures adaptées",
      adequation_min: c.minSuitability,
    },
    admissible: res.ok,
    message: res.message,
    remarques: [...(res.notes ?? []), ...(ignored.length ? [`Ignoré (inconnu ou hors bornes) : ${ignored.join(", ")}`] : [])],
    plan_propose: plan && describePlan(plan, contexts),
    assolement_actuel: base && describePlan(base, sim.contexts),
    ecart_vs_actuel:
      plan && base
        ? {
            marge_eur: round(plan.marginEUR - base.marginEUR),
            eau_m3: round(plan.waterM3 - base.waterM3),
            pire_cas_eur: round(plan.worstCaseMarginEUR - base.worstCaseMarginEUR),
            nombre_cultures: plan.cropCount - base.cropCount,
          }
        : null,
    hypotheses: "Prix, rendements et charges : références de la plateforme ou valeurs saisies par l'exploitant sur la page Simulation. Ordres de grandeur, pas des prévisions.",
  };
}
