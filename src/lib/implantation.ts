/**
 * Implantation d'une association sur la parcelle : pour chaque espèce, surface, dose, quantité de
 * semences à commander et profondeur de semis. Repère aussi les couverts d'interculture.
 */
import { buildTechnicalItinerary, PLANTS, type PlantSpec } from "../../Recommendation";
import type { FeatureCollection } from "geojson";
import type { AssociationRecommendation } from "../../Recommendation";
import { planSpec, type PlanSpec, type UnifiedRecommendation } from "./plan3d";
import { stripAreas } from "./strips";
import { plantsPerHa, SOWING } from "./sowing";
import { nombreFr } from "./format";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

export const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
export const monthsLabel = (m: number[]) => (m.length ? m.map((x) => MONTHS[x - 1]).join(", ") : "n.d.");

export interface ImplantationRow {
  id: string;
  name: string;
  color: string;
  surfaceHa: number;
  /** Dose sur la surface semée : « 17 kg/ha » ou « 25 000 plants/ha » */
  dose: string;
  /** Quantité à commander pour la parcelle */
  quantite: string;
  /** Quantité numérique en kg (null pour des plants) */
  kg: number | null;
  depthCm: number | null;
  /** Profondeur affichée : fourchette de l'itinéraire technique, sinon valeur repère */
  profondeur: string;
  semis: number[];
  recolte: number[];
}

export interface Implantation {
  rows: ImplantationRow[];
  totalKg: number;
  fenetreSemis: number[];
  fenetreRecolte: number[];
  etapes: string[];
  /** Couvert d'interculture ou jachère (détruit, pas récolté) */
  couvert: boolean;
}

/**
 * Couvert non récolté (interculture, jachère fleurie ou mellifère). Un « couvert productif » fauché
 * ou pâturé (ray-grass + trèfle) n'en est pas un : il se récolte comme fourrage.
 */
export function estCouvert(assoc: AssociationRecommendation): boolean {
  return /interculture|jachère|mellif/i.test(`${assoc.layout_suggestion} ${assoc.name}`);
}

/** Milieu d'une fourchette « 60–70 % » ou « 1,5–2,5 cm » ; null si illisible. */
export function milieuFourchette(txt: string): number | null {
  const nums = (txt.match(/\d+(?:,\d+)?/g) ?? []).map((x) => Number(x.replace(",", ".")));
  if (!nums.length) return null;
  return nums.length > 1 ? (nums[0] + nums[1]) / 2 : nums[0];
}

const fmt = (n: number, d = 0) => nombreFr(n, d, "n.d.");
/** Arrondi lisible d'une dose : au 5 kg au-delà de 100, au kg au-delà de 10, sinon au dixième. */
function roundKg(x: number): number {
  if (x >= 100) return Math.round(x / 5) * 5;
  if (x >= 10) return Math.round(x);
  return Math.round(x * 10) / 10;
}
/**
 * Part de la dose pure d'une espèce dans un mélange : celle de l'itinéraire quand elle est connue,
 * sinon une part égale entre les espèces. Une culture seule ou en bandes garde la dose pure.
 */
function facteurDose(mixed: boolean, n: number, pctItin: number | null): number {
  if (!mixed || n <= 1) return 1;
  return pctItin == null ? 1 / n : pctItin / 100;
}

const libelleProfondeur = (depthCm: number | null) => (depthCm == null ? "n.d." : `${fmt(depthCm, 1)} cm`);
const roundPlants = (x: number) => (x >= 10000 ? Math.round(x / 500) * 500 : Math.round(x / 10) * 10);

/** Mois communs au plus grand nombre d'espèces (tous si possible). */
function intersect(lists: number[][]): number[] {
  const nonEmpty = lists.filter((l) => l.length);
  if (!nonEmpty.length) return [];
  const count = new Map<number, number>();
  for (const l of nonEmpty) for (const m of new Set(l)) count.set(m, (count.get(m) ?? 0) + 1);
  const best = Math.max(...count.values());
  return [...count.entries()]
    .filter(([, c]) => c === best)
    .map(([m]) => m)
    .sort((x, y) => x - y);
}

// Densité de semis d'une espèce selon l'itinéraire technique
type DensiteItin = ReturnType<typeof buildTechnicalItinerary>["seedingDensities"][number];

/** Dose par hectare et quantité à commander, en kg de semences ou en nombre de plants. */
function doseEtQuantite(
  ref: (typeof SOWING)[string] | undefined,
  factor: number,
  surfaceHa: number,
  it: DensiteItin | undefined,
  pctItin: number | null,
): { dose: string; quantite: string; kg: number | null } {
  if (ref?.mode === "kg") {
    // Dose sourcée de l'itinéraire (grains/m² × PMG de référence) quand elle existe : la fiche et la
    // carte « Itinéraire technique » affichent alors le même chiffre. Sinon, dose pure × part du mélange.
    const kgItin = it?.kgPerHa && pctItin != null ? milieuFourchette(it.kgPerHa.replace(/\(PMG[^)]*\)/, "")) : null;
    const d = kgItin ?? ref.doseKgHa * factor;
    const kg = roundKg(d * surfaceHa);
    const partPure = it && pctItin != null ? ` (${it.pureDosePct} de la dose pure)` : "";
    return { dose: `${fmt(roundKg(d), 1)} kg/ha${partPure}`, quantite: `${fmt(kg, 1)} kg`, kg };
  }
  if (ref?.mode === "plants") {
    const per = plantsPerHa(ref.rowCm, ref.plantCm) * factor;
    return {
      dose: `${fmt(roundPlants(per))} plants/ha (${ref.rowCm} × ${ref.plantCm} cm)`,
      quantite: `${fmt(roundPlants(per * surfaceHa))} plants`,
      kg: null,
    };
  }
  return { dose: "n.d.", quantite: "n.d.", kg: null };
}

/** Étape de semis selon le mode : mélange (un ou deux passages), bandes séparées, ou espèce seule. */
function etapeSemis(mixed: boolean, sown: ImplantationRow[], parcelHa: number): string | null {
  if (mixed && sown.length > 1) {
    const depths = sown.map((r) => r.depthCm as number);
    const min = Math.min(...depths);
    const max = Math.max(...depths);
    if (max - min <= 1.5) {
      return `Mélanger les semences dans la trémie et semer en un passage au semoir à céréales à ${fmt((min + max) / 2, 1)} cm de profondeur (${fmt(
        sown.reduce((s, r) => s + (r.kg ?? 0), 0) / (parcelHa || 1),
        0,
      )} kg/ha de mélange au total).`;
    }
    const deep = sown.filter((r) => (r.depthCm as number) > min + 1.5).map((r) => `${r.name} (${fmt(r.depthCm as number, 1)} cm)`);
    const shallow = sown.filter((r) => (r.depthCm as number) <= min + 1.5).map((r) => `${r.name} (${fmt(r.depthCm as number, 1)} cm)`);
    return `Semer en deux passages, ou avec un semoir à double trémie : d'abord ${deep.join(", ")}, puis ${shallow.join(", ")} en surface.`;
  }
  if (!mixed) {
    return "Semer chaque bande séparément à la dose pure de son espèce ; caler la largeur des bandes sur un multiple de la largeur du semoir et du pulvérisateur.";
  }
  if (sown.length === 1) return `Semer au semoir à ${fmt(sown[0].depthCm as number, 1)} cm de profondeur.`;
  return null;
}

/** Étapes de fin de cycle : destruction et déclaration d'un couvert, ou récolte de la culture. */
function etapesFinDeCycle(couvert: boolean, mixed: boolean, n: number): string[] {
  if (couvert) {
    return [
      "Laisser fleurir pour les pollinisateurs, puis détruire mécaniquement (broyage, roulage par gel ou déchaumage) au moins 4 à 6 semaines avant la culture suivante.",
      n >= 5
        ? "En jachère mellifère (telepac : code JAC, précision 002), si les espèces figurent sur la liste nationale : couvert présent et non récolté ni pâturé du 15 avril au 15 octobre, sans produit phytosanitaire."
        : `En interculture, la culture principale garde son code telepac. Pour le déclarer en jachère mellifère (code JAC, précision 002), il faut au moins 5 espèces de la liste nationale : ce mélange en a ${n}.`,
    ];
  }
  if (mixed && n > 1) {
    return ["Récolter en une fois à la moissonneuse quand l'espèce la plus tardive est mûre, puis séparer les graines au trieur (grilles et alvéolaires)."];
  }
  if (!mixed) return ["Récolter chaque bande à sa maturité."];
  return [];
}

/**
 * Fiche d'implantation concrète pour la parcelle : quantités de semences ou de plants par espèce,
 * profondeur, fenêtre de semis et étapes de travail.
 * - Mélange : chaque espèce au pourcentage de sa dose pure donné par l'itinéraire technique.
 * - Bandes : chaque espèce à sa dose pure sur la surface de ses bandes.
 */
export function implantation(
  choice: UnifiedRecommendation,
  spec: PlanSpec,
  mixed: boolean,
  areas: Record<string, number>,
  parcelHa: number,
): Implantation {
  const n = spec.members.length;
  // Doses et profondeurs du mélange : celles de l'itinéraire technique (module Recommendation)
  const itin =
    choice.kind === "mixte" && mixed && n > 1
      ? new Map(buildTechnicalItinerary(choice.item, null).seedingDensities.map((d) => [d.speciesId, d]))
      : null;
  const rows: ImplantationRow[] = spec.members.map((m) => {
    const plant = PLANT_BY_ID.get(m.id);
    const ref = SOWING[m.id];
    const it = itin?.get(m.id);
    const surfaceHa = mixed ? parcelHa : (areas[m.name] ?? 0);
    const pctItin = it ? milieuFourchette(it.pureDosePct) : null;
    const factor = facteurDose(mixed, n, pctItin);
    const depthItin = it ? milieuFourchette(it.sowingDepthCm) : null;
    const depthCm = depthItin ?? ref?.depthCm ?? null;
    const { dose, quantite, kg } = doseEtQuantite(ref, factor, surfaceHa, it, pctItin);
    return {
      id: m.id,
      name: m.name,
      color: m.color,
      surfaceHa,
      dose,
      quantite,
      kg,
      depthCm,
      profondeur: it ? it.sowingDepthCm : libelleProfondeur(depthCm),
      semis: plant?.sowing_months ?? [],
      recolte: plant?.harvest_months ?? [],
    };
  });

  const cal = choice.kind === "mixte" ? choice.item.calendar : null;
  // Le calendrier de l'association est l'union des mois des espèces : on préfère les mois communs.
  const communSemis = intersect(rows.map((r) => r.semis));
  const communRecolte = intersect(rows.map((r) => r.recolte));
  const fenetreSemis = communSemis.length ? communSemis : (cal?.sowing_months ?? []);
  const fenetreRecolte = communRecolte.length ? communRecolte : (cal?.harvest_months ?? []);

  const couvert = choice.kind === "mixte" ? estCouvert(choice.item) : /interculture|jachère|mellif/i.test(spec.label);
  const sown = rows.filter((r) => r.kg != null && r.depthCm != null);
  const planted = rows.filter((r) => r.kg == null && r.depthCm != null);
  const smallSeeds = sown.some((r) => (r.depthCm ?? 0) <= 1.5);
  const fixers = spec.members.filter((m) => PLANT_BY_ID.get(m.id)?.nitrogen_fixer);

  const etapes: string[] = [];
  etapes.push(
    smallSeeds
      ? "Préparer un lit de semences fin et rappuyé : les petites graines (trèfle, phacélie…) lèvent mal en terre motteuse."
      : "Préparer le sol : déchaumage puis reprise superficielle, sans lisser l'horizon de semis.",
  );

  const semis = etapeSemis(mixed, sown, parcelHa);
  if (semis) etapes.push(semis);
  for (const r of planted) {
    etapes.push(`Planter ${r.name} : ${r.dose}, soit ${r.quantite} pour ${fmt(r.surfaceHa, 2)} ha.`);
  }
  const horsFenetre = rows.filter((r) => r.semis.length && fenetreSemis.length && !r.semis.some((m) => fenetreSemis.includes(m)));
  // Conseil pour une espèce semée hors de la fenêtre commune
  const conseilHorsFenetre = couvert
    ? "en couvert, le semer avec les autres sur la fenêtre commune ; il fera un cycle court"
    : "le semer à part à sa période";
  for (const r of horsFenetre) {
    etapes.push(
      `${r.name} se sème d'habitude en ${monthsLabel(r.semis)}, hors de la fenêtre commune (${monthsLabel(fenetreSemis)}) : ${conseilHorsFenetre}.`,
    );
  }
  if (smallSeeds) etapes.push("Rouler juste après le semis pour assurer le contact terre-graine.");
  if (fixers.length) {
    etapes.push(
      `${fixers.map((m) => m.name).join(" et ")} fixe${fixers.length > 1 ? "nt" : ""} l'azote : réduire ou supprimer l'apport d'azote minéral sur la parcelle.`,
    );
  }
  etapes.push(...etapesFinDeCycle(couvert, mixed, n));

  return {
    rows,
    totalKg: rows.reduce((s, r) => s + (r.kg ?? 0), 0),
    fenetreSemis,
    fenetreRecolte,
    etapes,
    couvert,
  };
}

/** Surface de chaque bande : celle du plan dessiné s'il existe, sinon partage égal de la parcelle. */
function surfacesBandes(spec: PlanSpec, parcelHa: number, plan?: FeatureCollection | null): Record<string, number> {
  if (plan?.features.length) return stripAreas(plan as Parameters<typeof stripAreas>[0]);
  return Object.fromEntries(spec.members.map((m) => [m.name, parcelHa / spec.members.length]));
}

/**
 * Fiche de semis d'une association pour la parcelle : surfaces réelles des bandes du plan quand il existe,
 * sinon partage égal. Même calcul pour la Synthèse et le rapport PDF.
 */
export function ficheAssociation(assoc: AssociationRecommendation, parcelHa: number, plan?: FeatureCollection | null): Implantation {
  const choice: UnifiedRecommendation = { kind: "mixte", score: assoc.score, item: assoc };
  const spec = planSpec(choice);
  const mixed = spec.members.every((m) => m.defaultWidthM === 0);
  const areas = mixed ? {} : surfacesBandes(spec, parcelHa, plan);
  return implantation(choice, spec, mixed, areas, parcelHa);
}
