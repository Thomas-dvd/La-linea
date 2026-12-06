/**
 * Économie d'une association : rendements attendus en culture pure et en mélange, produit brut, charges
 * (semences, engrais, phytos, triage, semis en deux passages) et marge, rapportés à l'hectare et à la
 * parcelle. Les références de prix et de rendement viennent des fiches plantes et d'Agreste.
 */
import { buildTechnicalItinerary } from "./itinerary";
import { PLANTS } from "./matcher";
import { scorePlant } from "./suitability";
import type { AssociationRecommendation, ParcelProfile, PlantSpec } from "./types";
import { computeWaterBalance } from "./waterBalance";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

export interface CropEconomicRef {
  /** Rendement potentiel national Agreste (q/ha en grain, ou q MS/ha en fourrage) */
  baseYieldQha: number;
  /** Cours de référence FranceAgriMer / Euronext / ITAB (€/t) */
  priceEurPerT: number;
  /** Charges semences en culture pure (€/ha) */
  seedCostEurHa: number;
  /** Charges engrais de référence en culture pure (€/ha) */
  fertCostEurHa: number;
  /** Charges phytosanitaires de référence en culture pure (€/ha) */
  phytoCostEurHa: number;
  /** Récoltée en grain/biomasse marchande (faux pour couvert pur/compagne gélive) */
  harvestedForGrain: boolean;
}

/**
 * Références par espèce, culture pure, en conventionnel. Révisées le 2026-12-06, sources dans
 * docs/sources-moteur.md :
 * - rendements : moyennes nationales 2021-2025, Agreste SAA reprise par Eurostat (apro_cpsh1) ;
 * - prix : départ ferme ou organisme stockeur, HT, moyenne indicative 2024-2026 (cotations La Dépêche /
 *   Réussir, référentiels de prix CRIT DRAAF Grand Est 2025 et 2026, observatoire Terres Univia) ;
 * - charges : Terres Inovia (colza, campagne 2024-2025), chambre d'agriculture des Landes (tournesol, soja
 *   2025, triticale 2026), Agreste PKGC 2021 pour la dose d'azote du blé (166 kg N) au prix 2025 de l'azote.
 * Une valeur sans source trouvée est laissée telle quelle et signalée « non vérifiée ».
 */
const CROP_ECONOMICS: Record<string, CropEconomicRef> = {
  ble_tendre: { baseYieldQha: 69, priceEurPerT: 185, seedCostEurHa: 95, fertCostEurHa: 250, phytoCostEurHa: 150, harvestedForGrain: true },
  // charges non vérifiées
  ble_dur: { baseYieldQha: 54, priceEurPerT: 265, seedCostEurHa: 115, fertCostEurHa: 205, phytoCostEurHa: 150, harvestedForGrain: true },
  // orge fourragère ; charges non vérifiées
  orge: { baseYieldQha: 62, priceEurPerT: 170, seedCostEurHa: 85, fertCostEurHa: 185, phytoCostEurHa: 135, harvestedForGrain: true },
  avoine: { baseYieldQha: 42, priceEurPerT: 165, seedCostEurHa: 75, fertCostEurHa: 130, phytoCostEurHa: 80, harvestedForGrain: true },
  // prix conventionnel non trouvé (seigle meunier non coté)
  seigle: { baseYieldQha: 40, priceEurPerT: 195, seedCostEurHa: 80, fertCostEurHa: 135, phytoCostEurHa: 75, harvestedForGrain: true },
  // rendement non publié à part (compté avec le blé tendre) ; 320 €/t est un niveau de prix bio
  epeautre: { baseYieldQha: 46, priceEurPerT: 320, seedCostEurHa: 110, fertCostEurHa: 110, phytoCostEurHa: 60, harvestedForGrain: true },
  triticale: { baseYieldQha: 48, priceEurPerT: 160, seedCostEurHa: 120, fertCostEurHa: 260, phytoCostEurHa: 65, harvestedForGrain: true },
  // maïs grain non irrigué, Agreste SAA 2024 et 2025 : 87 et 77 q/ha (le moteur raisonne en sec)
  mais: { baseYieldQha: 82, priceEurPerT: 190, seedCostEurHa: 185, fertCostEurHa: 225, phytoCostEurHa: 135, harvestedForGrain: true },
  // prix non trouvé
  sorgho: { baseYieldQha: 48, priceEurPerT: 195, seedCostEurHa: 115, fertCostEurHa: 155, phytoCostEurHa: 90, harvestedForGrain: true },
  // rendement et prix non trouvés
  millet: { baseYieldQha: 34, priceEurPerT: 310, seedCostEurHa: 70, fertCostEurHa: 95, phytoCostEurHa: 50, harvestedForGrain: true },
  sarrasin: { baseYieldQha: 16, priceEurPerT: 580, seedCostEurHa: 75, fertCostEurHa: 50, phytoCostEurHa: 30, harvestedForGrain: true },
  colza: { baseYieldQha: 33, priceEurPerT: 480, seedCostEurHa: 65, fertCostEurHa: 300, phytoCostEurHa: 285, harvestedForGrain: true },
  // tournesol linoléique
  tournesol: { baseYieldQha: 23, priceEurPerT: 500, seedCostEurHa: 126, fertCostEurHa: 110, phytoCostEurHa: 148, harvestedForGrain: true },
  lin: { baseYieldQha: 17, priceEurPerT: 630, seedCostEurHa: 110, fertCostEurHa: 105, phytoCostEurHa: 95, harvestedForGrain: true },
  cameline: { baseYieldQha: 16, priceEurPerT: 600, seedCostEurHa: 75, fertCostEurHa: 65, phytoCostEurHa: 45, harvestedForGrain: true },
  // paille + chènevis ramenés à la tonne de paille (recette ≈ 1 400 €/ha, Chanvrière de l'Aube)
  chanvre: { baseYieldQha: 75, priceEurPerT: 175, seedCostEurHa: 145, fertCostEurHa: 95, phytoCostEurHa: 20, harvestedForGrain: true },
  pois: { baseYieldQha: 31, priceEurPerT: 250, seedCostEurHa: 135, fertCostEurHa: 35, phytoCostEurHa: 120, harvestedForGrain: true },
  feverole: { baseYieldQha: 25, priceEurPerT: 250, seedCostEurHa: 125, fertCostEurHa: 30, phytoCostEurHa: 105, harvestedForGrain: true },
  soja: { baseYieldQha: 25, priceEurPerT: 460, seedCostEurHa: 225, fertCostEurHa: 100, phytoCostEurHa: 95, harvestedForGrain: true },
  // prix non trouvé
  lupin_blanc: { baseYieldQha: 22, priceEurPerT: 320, seedCostEurHa: 120, fertCostEurHa: 30, phytoCostEurHa: 85, harvestedForGrain: true },
  lentille: { baseYieldQha: 14, priceEurPerT: 950, seedCostEurHa: 145, fertCostEurHa: 25, phytoCostEurHa: 70, harvestedForGrain: true },
  pois_chiche: { baseYieldQha: 17, priceEurPerT: 750, seedCostEurHa: 135, fertCostEurHa: 25, phytoCostEurHa: 75, harvestedForGrain: true },
  // rendement et prix non trouvés en grain
  vesce: { baseYieldQha: 42, priceEurPerT: 155, seedCostEurHa: 85, fertCostEurHa: 20, phytoCostEurHa: 45, harvestedForGrain: true },
  // fourrages : q de matière sèche/ha et €/t MS (foin ; 90 €/t si livrée en déshydratation)
  luzerne: { baseYieldQha: 95, priceEurPerT: 150, seedCostEurHa: 120, fertCostEurHa: 40, phytoCostEurHa: 35, harvestedForGrain: true },
  trefle_violet: { baseYieldQha: 85, priceEurPerT: 140, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: true },
  lotier: { baseYieldQha: 78, priceEurPerT: 140, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: true },
  trefle_blanc: { baseYieldQha: 45, priceEurPerT: 135, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  trefle_incarnat: { baseYieldQha: 48, priceEurPerT: 130, seedCostEurHa: 60, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  ray_grass: { baseYieldQha: 80, priceEurPerT: 140, seedCostEurHa: 75, fertCostEurHa: 95, phytoCostEurHa: 30, harvestedForGrain: true },
  dactyle: { baseYieldQha: 80, priceEurPerT: 140, seedCostEurHa: 80, fertCostEurHa: 90, phytoCostEurHa: 25, harvestedForGrain: true },
  phacelie: { baseYieldQha: 35, priceEurPerT: 90, seedCostEurHa: 55, fertCostEurHa: 10, phytoCostEurHa: 10, harvestedForGrain: false },
  moutarde: { baseYieldQha: 36, priceEurPerT: 90, seedCostEurHa: 45, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false },
  moutarde_blanche: { baseYieldQha: 36, priceEurPerT: 90, seedCostEurHa: 45, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false },
};

/** Fourrages : dans une prairie, toutes les espèces fauchées sont récoltées, trèfle blanc compris. */
const FOURRAGES = new Set(["luzerne", "ray_grass", "dactyle", "trefle_violet", "lotier", "trefle_blanc", "sainfoin"]);
const PRAIRIE_TEMPORAIRE: CropEconomicRef = {
  // prairies temporaires, Agreste SAA 2024-2025 : 88 et 69 q MS/ha ; foin 140 €/t MS (chambre d'agriculture Pays de la Loire 2024)
  baseYieldQha: 78, priceEurPerT: 140, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: true,
};

function fallbackCropRef(spec: PlantSpec | undefined): CropEconomicRef {
  if (!spec) {
    return { baseYieldQha: 40, priceEurPerT: 220, seedCostEurHa: 95, fertCostEurHa: 110, phytoCostEurHa: 80, harvestedForGrain: true };
  }
  switch (spec.category) {
    case "cereale":
      return { baseYieldQha: 62, priceEurPerT: 205, seedCostEurHa: 90, fertCostEurHa: 175, phytoCostEurHa: 120, harvestedForGrain: true };
    case "legumineuse":
    case "proteagineux":
      return { baseYieldQha: 32, priceEurPerT: 300, seedCostEurHa: 125, fertCostEurHa: 30, phytoCostEurHa: 95, harvestedForGrain: true };
    case "oleagineux":
      return { baseYieldQha: 28, priceEurPerT: 450, seedCostEurHa: 120, fertCostEurHa: 150, phytoCostEurHa: 125, harvestedForGrain: true };
    case "couvert":
      return { baseYieldQha: 40, priceEurPerT: 110, seedCostEurHa: 55, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false };
    case "aromatique":
      // Plantes de service (capucine, œillet d'Inde, bourrache, basilic) : semées pour protéger, pas vendues.
      // Coût de semis des compagnes : 40 à 60 €/ha (Terres Inovia, colza associé).
      return { baseYieldQha: 0, priceEurPerT: 0, seedCostEurHa: 50, fertCostEurHa: 0, phytoCostEurHa: 0, harvestedForGrain: false };
    case "fourrage":
    case "prairie":
      return PRAIRIE_TEMPORAIRE;
    default:
      return LEGUME_INCONNU;
  }
}

/** Légume sans référence : pas de chiffrage, plutôt qu'un chiffre inventé. */
const LEGUME_INCONNU: CropEconomicRef = {
  baseYieldQha: 0, priceEurPerT: 0, seedCostEurHa: 0, fertCostEurHa: 0, phytoCostEurHa: 0, harvestedForGrain: false,
};

function cropRef(id: string, spec: PlantSpec | undefined, prairie = false): CropEconomicRef {
  const ref = CROP_ECONOMICS[id] ?? LEGUMES[id] ?? fallbackCropRef(spec);
  // dans une prairie, le trèfle blanc est fauché avec le reste
  if (prairie && FOURRAGES.has(id) && !ref.harvestedForGrain) return { ...PRAIRIE_TEMPORAIRE, seedCostEurHa: ref.seedCostEurHa };
  return ref;
}

/**
 * Légumes de plein champ : chambre d'agriculture de Dordogne et DRAAF Nouvelle-Aquitaine, fiches
 * technico-économiques (2018), prix demi-gros (le plus proche du prix producteur), charges hors
 * main-d'œuvre. Courge : charges de la chambre d'agriculture PACA (2018), la fiche Dordogne reprenant par
 * erreur les plants de la courgette. Laitue et chou sont vendus à la pièce : prix ramené à la tonne avec le
 * rendement Agreste SAA (23 et 16,5 t/ha). Semences ou plants dans « semences » ; protection, paillage et
 * irrigation dans « phytos ». Rendements en q/ha (1 t = 10 q). Les légumes absents de cette table ne sont
 * pas chiffrés (tomate, aubergine, poivron, fraise, ail, panais, oignon, radis, mâche, haricot vert) :
 * aucune référence plein champ fiable trouvée.
 */
const LEGUMES: Record<string, CropEconomicRef> = {
  carotte: { baseYieldQha: 240, priceEurPerT: 800, seedCostEurHa: 1450, fertCostEurHa: 700, phytoCostEurHa: 330, harvestedForGrain: true },
  courgette: { baseYieldQha: 240, priceEurPerT: 1000, seedCostEurHa: 11400, fertCostEurHa: 800, phytoCostEurHa: 930, harvestedForGrain: true },
  poireau: { baseYieldQha: 250, priceEurPerT: 1000, seedCostEurHa: 4000, fertCostEurHa: 700, phytoCostEurHa: 2220, harvestedForGrain: true },
  courge: { baseYieldQha: 350, priceEurPerT: 900, seedCostEurHa: 202, fertCostEurHa: 1740, phytoCostEurHa: 1185, harvestedForGrain: true },
  betterave: { baseYieldQha: 200, priceEurPerT: 1000, seedCostEurHa: 530, fertCostEurHa: 300, phytoCostEurHa: 530, harvestedForGrain: true },
  // 120 000 pièces × 0,41 € = 49 200 €/ha, sur 23 t/ha
  laitue: { baseYieldQha: 230, priceEurPerT: 2139, seedCostEurHa: 5500, fertCostEurHa: 350, phytoCostEurHa: 550, harvestedForGrain: true },
  // 31 500 pièces × 0,70 € = 22 050 €/ha, sur 16,5 t/ha
  chou: { baseYieldQha: 165, priceEurPerT: 1336, seedCostEurHa: 700, fertCostEurHa: 500, phytoCostEurHa: 330, harvestedForGrain: true },
};

/**
 * Vrai si chaque espèce vendue de l'association a une référence économique. Une association maraîchère
 * avec un légume sans référence n'est pas chiffrée, plutôt que de l'être avec un chiffre inventé.
 */
export function estChiffrable(assoc: AssociationRecommendation): boolean {
  if (!estAssociationMaraichere(assoc)) return true;
  // en maraîchage, chaque espèce vendue doit avoir sa propre référence (le haricot n'en a pas en frais)
  return assoc.species.every((s) => {
    const spec = PLANT_BY_ID.get(s.id);
    if (spec?.category === "aromatique") return true;
    return LEGUMES[s.id] != null || CROP_ECONOMICS[s.id] != null;
  });
}

/** Vrai si toutes les espèces de l'association sont des légumes ou des plantes de service. */
export function estAssociationMaraichere(assoc: AssociationRecommendation): boolean {
  return assoc.species.some((s) => PLANT_BY_ID.get(s.id)?.category.startsWith("legume_"));
}

/** Vrai si l'association est un couvert d'interculture, non récolté. */
export function estCouvertInterculture(assoc: AssociationRecommendation): boolean {
  if ((assoc as { kind?: string }).kind === "interculture") return true;
  return /interculture|jachère|mellif/i.test(`${assoc.name} ${assoc.layout_suggestion ?? ""}`);
}

/** Vrai pour une prairie : la culture principale est une fourragère fauchée. */
function estPrairie(assoc: AssociationRecommendation): boolean {
  return FOURRAGES.has(assoc.species[0]?.id ?? "");
}

/**
 * Lentille associée : c'est une culture de lentille, la céréale (ou la cameline) n'est qu'un tuteur semé
 * à 15-20 % de sa dose (Viguier et al. 2018). La lentille est alors l'espèce principale.
 */
function estLentilleTuteuree(assoc: AssociationRecommendation): boolean {
  return assoc.species.length === 2 && assoc.species.some((s) => s.id === "lentille");
}

/** Indice de l'espèce principale : celle dont la culture seule sert de comparaison. */
export function principalIndex(assoc: AssociationRecommendation): number {
  if (estLentilleTuteuree(assoc)) return assoc.species.findIndex((s) => s.id === "lentille");
  return 0;
}

/**
 * Part semée de chaque espèce, en fraction de sa dose pure. Sert à la fois au coût des semences et à la
 * répartition de la récolte.
 */
export function partsSemees(assoc: AssociationRecommendation): number[] {
  const lentille = estLentilleTuteuree(assoc);
  const avecCompagnesGelives = assoc.species.slice(1).some((s) => s.role.toLowerCase().includes("gélive"));
  const maraichage = estAssociationMaraichere(assoc);
  return assoc.species.map((s, idx) => {
    const spec = PLANT_BY_ID.get(s.id);
    const roleLower = s.role.toLowerCase();
    // lentille à pleine dose, tuteur à 20 % (Viguier et al. 2018)
    if (lentille) return s.id === "lentille" ? 1 : 0.2;
    // maraîchage : chaque légume occupe sa part de la surface (un « couvre-sol » comme la courgette est
    // une culture vendue) ; les plantes de service ne prennent qu'une petite place
    if (maraichage) return spec?.category === "aromatique" ? 0.15 : 0.5;
    // colza associé : le colza reste semé à pleine dose, les compagnes gélives s'ajoutent (Terres Inovia)
    if (idx === 0 && avecCompagnesGelives) return 1;
    if (roleLower.includes("gélive") || roleLower.includes("couvre-sol") || spec?.category === "couvert") {
      return estPrairie(assoc) ? 0.5 : 0.25;
    }
    if (spec?.category === "cereale" || spec?.category === "oleagineux") return 0.6;
    if (spec?.nitrogen_fixer) return 0.45;
    return 0.5;
  });
}

/**
 * Facteurs régionaux : rendement régional / rendement national, Agreste SAA 2020-2024. Les céréales à paille
 * et les cultures d'hiver suivent le ratio du blé ; maïs, soja, tournesol et sorgho varient beaucoup moins
 * entre régions. Le bilan hydrique de la parcelle s'applique ensuite par rapport à une année « type »
 * (RETENTION_TYPE_PCT), pour ne pas compter deux fois la sécheresse déjà incluse dans les moyennes.
 */
interface ZoneAgreste {
  label: string;
  /** céréales à paille et cultures d'hiver : ratio du blé tendre */
  hiver: number;
  /** soja, tournesol, sorgho (1 quand le ratio régional n'est pas connu) */
  ete: number;
  mais: number;
  colza: number;
  bleDur: number;
}

/**
 * Ratios rendement régional / national, Agreste SAA 2020-2024 (Eurostat apro_cpshr). Quand le ratio d'une
 * culture n'est pas publié pour la zone, on prend celui du blé (hiver) ou 1 (été), et le dit.
 */
function zoneAgreste(profile: ParcelProfile): ZoneAgreste {
  const lat = profile.parcel.lat;
  const lon = profile.parcel.lon;
  const alt = profile.relief_and_environment.altitude_m ?? 120;
  // approximation par l'Auvergne et le Limousin ; maïs 0,93
  if (alt >= 500) return { label: "Agreste · Zone de montagne (> 500 m)", hiver: 0.78, ete: 1, mais: 0.93, colza: 0.78, bleDur: 0.78 };
  if ((lat < 44.5 && lon >= 3.2) || (lat < 43.5 && lon >= 2.6)) {
    // Languedoc-Roussillon et PACA : blé 0,55, blé dur 0,73, tournesol 0,79, maïs 0,69
    return { label: "Agreste · Arc méditerranéen", hiver: 0.55, ete: 0.79, mais: 0.69, colza: 0.55, bleDur: 0.73 };
  }
  if (lat >= 48.0 && lon >= 0.5 && lon <= 4.5) {
    // blé 1,17, colza 1,08, maïs 0,99 ; blé dur : Champagne 0,79 mais Centre non publié, on garde 1
    return { label: "Agreste · Bassin parisien & Hauts-de-France", hiver: 1.17, ete: 1, mais: 0.99, colza: 1.08, bleDur: 1 };
  }
  if (lat >= 47.4 && lat <= 49.1 && lon >= 7.0) {
    // blé 1,07, maïs 1,27
    return { label: "Agreste · Alsace", hiver: 1.07, ete: 1, mais: 1.27, colza: 1.07, bleDur: 1.07 };
  }
  if (lat >= 47.0 && lon < 0.5) {
    // blé 1,01, maïs 0,98, colza 0,98, blé dur 0,81
    return { label: "Agreste · Grand Ouest & Bretagne", hiver: 1.0, ete: 1, mais: 0.98, colza: 0.98, bleDur: 0.81 };
  }
  if (lat < 45.8 && lon < 3.2) {
    // céréales à paille 0,76, maïs 0,98, tournesol 0,94, soja 0,97, colza 0,88, blé dur 0,94
    return { label: "Agreste · Sud-Ouest & Aquitaine", hiver: 0.76, ete: 0.95, mais: 0.98, colza: 0.88, bleDur: 0.94 };
  }
  // blé 0,91, maïs 1,05, colza 0,97
  return { label: "Agreste · Centre, Centre-Est & Grand Est", hiver: 0.92, ete: 1, mais: 1.05, colza: 0.97, bleDur: 0.92 };
}

/** Facteur régional Agreste de la zone (céréales à paille), et libellé de la zone. */
export function agresteRegionalFactor(profile: ParcelProfile): {
  factor: number;
  zoneLabel: string;
} {
  const z = zoneAgreste(profile);
  return { factor: z.hiver, zoneLabel: z.label };
}

function facteurEspece(z: ZoneAgreste, spec: PlantSpec | undefined): number {
  if (spec?.id === "ble_dur") return z.bleDur;
  if (spec?.id === "mais") return z.mais;
  if (spec?.id === "colza") return z.colza;
  // légumes et fourrages : pas de ratio régional publié comparable
  if (spec && (spec.category.startsWith("legume_") || spec.category === "couvert")) return 1;
  if (spec?.season === "ete") return z.ete;
  return z.hiver;
}

/**
 * Rétention FAO-33 d'une année type : les moyennes Agreste incluent déjà le stress hydrique moyen. Le
 * rendement de la parcelle vaut donc moyenne × (rétention de la parcelle / rétention type), sans dépasser 1.
 */
export const RETENTION_TYPE_PCT = 80;

export interface SpeciesEconomicBreakdown {
  speciesId: string;
  commonName: string;
  role: string;
  harvested: boolean;
  sharePct: number;
  pureYieldQha: number;
  mixYieldQha: number;
  waterRetentionPct: number;
  priceEurPerT: number;
  revenueEurHa: number;
}

export interface AssociationEconomics {
  associationId: string;
  associationName: string;
  agresteZone: string;
  agresteFactor: number;
  lerMid: number;
  speciesBreakdown: SpeciesEconomicBreakdown[];
  totalYieldQha: number;
  grossRevenueEurHa: number;
  costs: {
    seedsEurHa: number;
    fertilizerEurHa: number;
    phytoEurHa: number;
    sortingEurHa: number;
    /** Passage de semis supplémentaire (0 si les espèces se sèment ensemble) */
    mechanizationEurHa: number;
    totalOperationalEurHa: number;
  };
  grossMarginEurHa: number;
  grossMarginTotalEur: number;
  nSavingRatePct: number;
  pSavingRatePct: number;
  /** Coût de référence culture pure principale (pour situer les économies) */
  pureBaselineCosts: {
    fertilizerEurHa: number;
    phytoEurHa: number;
  };
}

/** Rendement de l'espèce cultivée seule sur la parcelle (q/ha ou q MS/ha), et rétention FAO-33 retenue. */
function rendementPur(
  spec: PlantSpec | undefined,
  ref: CropEconomicRef,
  profile: ParcelProfile,
  zone: ZoneAgreste,
  individualScore: number,
  options: { irrigated?: boolean },
): { pureYieldQha: number; waterRetentionPct: number } {
  const wb = spec ? computeWaterBalance(profile, spec) : null;
  const retention = options.irrigated
    ? 100
    : Math.max(40, Math.min(100, wb?.yield_retention_pct ?? RETENTION_TYPE_PCT));
  // Écart à l'année type : 1 quand la parcelle est dans la moyenne. Pas de bonus au-delà : le facteur
  // régional porte déjà l'avantage des meilleures régions (sinon un colza de Beauce dépasse 46 q/ha).
  const facteurEau = Math.min(1, retention / RETENTION_TYPE_PCT);

  const plantEval = spec ? scorePlant(spec, profile, { irrigated: options.irrigated }) : null;
  // Facteur sol + relief (hors eau, déjà prise par FAO-33) borné entre 0,60 et 1,05
  const nonWaterScore = plantEval
    ? (plantEval.subscores.soil * 0.6 + plantEval.subscores.relief * 0.4) / 100
    : individualScore / 100;
  const soilReliefFactor = Math.max(0.6, Math.min(1.05, 0.55 + nonWaterScore * 0.5));

  const pureYieldQha =
    Math.round(ref.baseYieldQha * facteurEspece(zone, spec) * facteurEau * soilReliefFactor * 10) / 10;
  return { pureYieldQha, waterRetentionPct: Math.round(retention) };
}

/** Une espèce cultivée seule sur la parcelle : produit et charges opérationnelles à pleine dose. */
export interface CultureSeuleMoteur {
  speciesId: string;
  pureYieldQha: number;
  priceEurPerT: number;
  produitEurHa: number;
  seedsEurHa: number;
  fertilizerEurHa: number;
  phytoEurHa: number;
  chargesEurHa: number;
  margeBruteEurHa: number;
}

/**
 * Vrai seulement pour un nombre strictement positif : NaN, undefined et valeurs négatives ou nulles
 * sont rejetés (équivalent de `x > 0`, écrit en fonction pour garder la règle lisible).
 */
function estStrictementPositif(x: number | undefined): boolean {
  return x !== undefined && x > 0;
}

/**
 * Culture pure de l'espèce principale (ou d'une autre espèce de l'association), chiffrée avec exactement les
 * mêmes références que le mélange : rendement, prix, semences pleine dose, engrais et phytos pleins, sans tri.
 * null si l'espèce n'est pas récoltée ou n'a pas de référence.
 */
export function estimatePureCropEconomics(
  assoc: AssociationRecommendation,
  profile: ParcelProfile,
  idx = principalIndex(assoc),
  options: { irrigated?: boolean } = {},
): CultureSeuleMoteur | null {
  const s = assoc.species[idx];
  if (!s) return null;
  const spec = PLANT_BY_ID.get(s.id);
  const ref = cropRef(s.id, spec, estPrairie(assoc));
  if (!ref.harvestedForGrain || !estStrictementPositif(ref.baseYieldQha) || !estStrictementPositif(ref.priceEurPerT)) return null;
  const { pureYieldQha } = rendementPur(spec, ref, profile, zoneAgreste(profile), s.individual_score, options);
  const produitEurHa = Math.round((pureYieldQha / 10) * ref.priceEurPerT);
  const chargesEurHa = ref.seedCostEurHa + ref.fertCostEurHa + ref.phytoCostEurHa;
  return {
    speciesId: s.id,
    pureYieldQha,
    priceEurPerT: ref.priceEurPerT,
    produitEurHa,
    seedsEurHa: ref.seedCostEurHa,
    fertilizerEurHa: ref.fertCostEurHa,
    phytoEurHa: ref.phytoCostEurHa,
    chargesEurHa,
    margeBruteEurHa: produitEurHa - chargesEurHa,
  };
}

/** Lentille associée à un tuteur : 66 % de son rendement seul (Viguier et al. 2018). */
const LENTILLE_ASSOCIEE_RELATIF = 0.66;

/** Lentille + tuteur : la lentille garde 66 % de son rendement seul, le tuteur prend le reste du LER. */
function relatifLentilleTuteuree(speciesId: string, lerMid: number): number {
  if (speciesId === "lentille") return LENTILLE_ASSOCIEE_RELATIF;
  return Math.max(0, lerMid - LENTILLE_ASSOCIEE_RELATIF);
}

/** Coût d'un passage de semis supplémentaire (45 à 60 €/ha, références de travaux par tiers). */
const PASSAGE_SEMIS_EUR_HA = 50;
/** Triage (€/t récoltée) : 20 €/t au nettoyeur-séparateur, 40 €/t s'il faut un trieur alvéolaire. */
const TRIAGE_EUR_T = 20;
const TRIAGE_ALVEOLAIRE_EUR_T = 40;

type CropRefValue = ReturnType<typeof cropRef>;

/** Données de l'association partagées par le calcul du détail par espèce. */
interface BreakdownInputs {
  profile: ParcelProfile;
  zone: ReturnType<typeof zoneAgreste>;
  options: { irrigated?: boolean };
  refs: CropRefValue[];
  rawWeights: number[];
  harvestedFlags: boolean[];
  harvestedWeightSum: number;
  totalWeightSum: number;
  lerMid: number;
  lerRecolte: number;
  lentilleTuteuree: boolean;
}

/** Détail économique d'une espèce de l'association : rendement pur, rendement en mélange, produit. */
function speciesBreakdownFor(
  s: AssociationRecommendation["species"][number],
  idx: number,
  d: BreakdownInputs,
): SpeciesEconomicBreakdown {
  const spec = PLANT_BY_ID.get(s.id);
  const ref = d.refs[idx];
  const harvested = d.harvestedFlags[idx];
  const { pureYieldQha, waterRetentionPct } = rendementPur(spec, ref, d.profile, d.zone, s.individual_score, d.options);

  const share = harvested && d.harvestedWeightSum > 0 ? d.rawWeights[idx] / d.harvestedWeightSum : 0;
  // Rendement relatif (part du rendement seul). Lentille tuteurée : 0,66 mesuré (1,06 contre 1,61 t/ha,
  // Viguier et al. 2018) ; le tuteur prend le reste du LER.
  const relatif = d.lentilleTuteuree ? relatifLentilleTuteuree(s.id, d.lerMid) : share * d.lerRecolte;
  const mixYieldQha = harvested ? Math.round(pureYieldQha * relatif * 10) / 10 : 0;
  const revenueEurHa = Math.round((mixYieldQha / 10) * ref.priceEurPerT);

  return {
    speciesId: s.id,
    commonName: s.common_name,
    role: s.role,
    harvested,
    sharePct: Math.round((d.rawWeights[idx] / d.totalWeightSum) * 100),
    pureYieldQha,
    mixYieldQha,
    waterRetentionPct,
    priceEurPerT: ref.priceEurPerT,
    revenueEurHa,
  };
}

/**
 * Taux d'économie d'engrais (N) et de phytos (P) permis par l'association, par rapport à
 * l'espèce principale en culture pure.
 */
function savingRates(
  assoc: AssociationRecommendation,
  iPrincipal: number,
  primaryRef: CropRefValue,
  couvert: boolean,
): { nSavingRate: number; pSavingRate: number } {
  const primaryId = assoc.species[iPrincipal]?.id ?? "";
  const fixatrices = assoc.species.filter((sp, i) => i !== iPrincipal && PLANT_BY_ID.get(sp.id)?.nitrogen_fixer);
  const familles = new Set(assoc.species.map((s) => PLANT_BY_ID.get(s.id)?.botanical_family));
  const colzaAssocie = primaryId === "colza";

  // Engrais : rien sans légumineuse associée. Colza associé : −30 kg N/ha (Terres Inovia), soit ≈ 38 €/ha
  // à 1,25 €/kg N. Céréale associée : jusqu'à −38 % d'azote (fermes DEPHY, Yan et al. 2024), appliqué à la
  // part azote du poste (≈ 82 %, le phosphore et la potasse restent), soit au plus −31 % du poste.
  let nSavingRate = 0;
  if (fixatrices.length > 0 && !couvert && primaryRef.fertCostEurHa > 0) {
    nSavingRate = colzaAssocie
      ? Math.min(0.31, 38 / primaryRef.fertCostEurHa)
      : Math.min(0.31, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.31);
  }
  // Phytos : −40 à −50 % en céréales associées (fermes DEPHY) ; colza associé non significatif hors
  // herbicides (15 à 50 €/ha, Terres Inovia) ; rien pour un mélange d'une seule famille.
  let pSavingRate = 0;
  if (familles.size > 1 && !couvert) {
    pSavingRate = colzaAssocie
      ? 0.1
      : Math.min(0.5, (assoc.synergy_breakdown.pest_protection / 100) * 0.5);
  }
  return { nSavingRate, pSavingRate };
}

/**
 * Coût de triage (€/ha) : seulement s'il y a au moins deux grains à séparer (pas en maraîchage
 * ni en prairie), au tarif du trieur alvéolaire si l'itinéraire l'exige.
 */
function sortingCost(
  assoc: AssociationRecommendation,
  itinerary: ReturnType<typeof buildTechnicalItinerary>,
  harvestedFlags: boolean[],
  prairie: boolean,
  totalYieldQha: number,
): number {
  const nbRecoltees = harvestedFlags.filter(Boolean).length;
  const methode = itinerary.sortingAndSeparation.method.toLowerCase();
  const needsSorting =
    nbRecoltees >= 2 && !prairie && !estAssociationMaraichere(assoc) && !methode.includes("aucun");
  const triageEurT = methode.includes("alvéolaire") ? TRIAGE_ALVEOLAIRE_EUR_T : TRIAGE_EUR_T;
  return needsSorting ? Math.round((totalYieldQha / 10) * triageEurT) : 0;
}

/** Données nécessaires au chiffrage des intrants (semences, engrais, phytos) de l'association. */
interface InputCostInputs {
  refs: CropRefValue[];
  rawWeights: number[];
  totalWeightSum: number;
  primaryRef: CropRefValue;
  maraichage: boolean;
  couvert: boolean;
  nSavingRate: number;
  pSavingRate: number;
}

/**
 * Charges d'intrants (€/ha) : semences selon la dose semée de chaque espèce, engrais et phytos
 * de référence diminués des économies permises par l'association ; rien pour un couvert.
 */
function inputCosts(d: InputCostInputs): { seedsEurHa: number; fertilizerEurHa: number; phytoEurHa: number } {
  const { refs, rawWeights, totalWeightSum, primaryRef, maraichage, couvert } = d;
  const partSurface = (i: number) => rawWeights[i] / totalWeightSum;

  const seedsEurHa = Math.round(
    refs.reduce((acc, ref, idx) => {
      // maraîchage : plants et semences au prorata de la surface ; grandes cultures : fraction de dose
      const doseRatio = maraichage ? partSurface(idx) : Math.max(0.15, Math.min(1, rawWeights[idx]));
      return acc + ref.seedCostEurHa * doseRatio;
    }, 0),
  );

  // Maraîchage : chaque légume reçoit sa fumure et sa protection sur la part de surface qu'il occupe.
  // Grandes cultures : la fumure et la protection sont celles de l'espèce principale.
  const fertBase = maraichage
    ? refs.reduce((acc, r, i) => acc + r.fertCostEurHa * partSurface(i), 0)
    : primaryRef.fertCostEurHa;
  const phytoBase = maraichage
    ? refs.reduce((acc, r, i) => acc + r.phytoCostEurHa * partSurface(i), 0)
    : primaryRef.phytoCostEurHa;
  const fertilizerEurHa = couvert ? 0 : Math.round(fertBase * (1 - d.nSavingRate));
  const phytoEurHa = couvert ? 0 : Math.round(phytoBase * (1 - d.pSavingRate));
  return { seedsEurHa, fertilizerEurHa, phytoEurHa };
}

/** Espèces récoltées et parts semées : base de la répartition du LER entre les espèces. */
interface HarvestShares {
  harvestedFlags: boolean[];
  harvestedWeightSum: number;
  totalWeightSum: number;
  lerRecolte: number;
}

/**
 * Repère les espèces récoltées (ni couvert d'interculture, ni compagne gélive, ni plante de service)
 * et calcule le LER récolté, réduit à la part semée de ces espèces.
 */
function harvestShares(
  assoc: AssociationRecommendation,
  refs: CropRefValue[],
  rawWeights: number[],
  couvert: boolean,
  lerMid: number,
): HarvestShares {
  // Espèces récoltées : ni couvert d'interculture, ni compagne gélive, ni plante de service
  const harvestedFlags = assoc.species.map((s, i) => {
    const isFrostKilled = s.role.toLowerCase().includes("gélive");
    return !couvert && !isFrostKilled && refs[i].harvestedForGrain && refs[i].baseYieldQha > 0;
  });

  const harvestedWeightSum = rawWeights.reduce((acc, w, i) => acc + (harvestedFlags[i] ? w : 0), 0);
  const totalWeightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;
  // Le LER publié inclut la biomasse des compagnes : les espèces récoltées n'en gardent que leur part semée
  const harvestedFrac = harvestedWeightSum / totalWeightSum;
  const lerRecolte = 1 + (lerMid - 1) * harvestedFrac;
  return { harvestedFlags, harvestedWeightSum, totalWeightSum, lerRecolte };
}

/**
 * Croise le bilan hydrique FAO-33, les rendements régionaux Agreste et les prix de référence pour estimer le
 * rendement (q/ha) et la marge brute (€/ha) de l'association sur cette parcelle.
 *
 * Marge brute au sens des chambres d'agriculture : produit − charges opérationnelles (semences, engrais,
 * phytos, triage, passage de semis supplémentaire). La mécanisation de base n'y entre pas.
 */
export function estimateAssociationEconomics(
  assoc: AssociationRecommendation,
  profile: ParcelProfile,
  surfaceHa: number,
  options: { irrigated?: boolean } = {},
): AssociationEconomics {
  const zone = zoneAgreste(profile);
  const lerMid = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;
  const itinerary = buildTechnicalItinerary(assoc, profile);
  const couvert = estCouvertInterculture(assoc);
  const prairie = estPrairie(assoc);
  const iPrincipal = principalIndex(assoc);
  const lentilleTuteuree = estLentilleTuteuree(assoc);
  const maraichage = estAssociationMaraichere(assoc);

  const rawWeights = partsSemees(assoc);
  const refs = assoc.species.map((s) => cropRef(s.id, PLANT_BY_ID.get(s.id), prairie));

  const harvest = harvestShares(assoc, refs, rawWeights, couvert, lerMid);
  const { harvestedFlags, totalWeightSum } = harvest;

  const breakdownInputs: BreakdownInputs = { profile, zone, options, refs, rawWeights, lerMid, lentilleTuteuree, ...harvest };
  const speciesBreakdown: SpeciesEconomicBreakdown[] = assoc.species.map((s, idx) =>
    speciesBreakdownFor(s, idx, breakdownInputs),
  );

  const totalYieldQha =
    Math.round(speciesBreakdown.reduce((acc, b) => acc + b.mixYieldQha, 0) * 10) / 10;
  const grossRevenueEurHa = speciesBreakdown.reduce((acc, b) => acc + b.revenueEurHa, 0);

  // Charges de référence : l'espèce principale en culture pure
  const primaryId = assoc.species[iPrincipal]?.id ?? "";
  const primarySpec = PLANT_BY_ID.get(primaryId);
  const primaryRef = refs[iPrincipal] ?? fallbackCropRef(primarySpec);

  const rates = savingRates(assoc, iPrincipal, primaryRef, couvert);

  const costInputs: InputCostInputs = { refs, rawWeights, totalWeightSum, primaryRef, maraichage, couvert, ...rates };
  const { seedsEurHa, fertilizerEurHa, phytoEurHa } = inputCosts(costInputs);

  const sortingEurHa = sortingCost(assoc, itinerary, harvestedFlags, prairie, totalYieldQha);

  // Passage de semis supplémentaire quand les espèces ne se sèment pas ensemble
  const mechanizationEurHa = itinerary.sowingStrategy.toLowerCase().includes("double") ? PASSAGE_SEMIS_EUR_HA : 0;

  const totalOperationalEurHa =
    seedsEurHa + fertilizerEurHa + phytoEurHa + sortingEurHa + mechanizationEurHa;
  const grossMarginEurHa = grossRevenueEurHa - totalOperationalEurHa;
  const grossMarginTotalEur = Math.round(grossMarginEurHa * (Number.isFinite(surfaceHa) ? surfaceHa : 0));

  return {
    associationId: assoc.id,
    associationName: assoc.name,
    agresteZone: zone.label,
    agresteFactor: zone.hiver,
    lerMid,
    speciesBreakdown,
    totalYieldQha,
    grossRevenueEurHa,
    costs: {
      seedsEurHa,
      fertilizerEurHa,
      phytoEurHa,
      sortingEurHa,
      mechanizationEurHa,
      totalOperationalEurHa,
    },
    grossMarginEurHa,
    grossMarginTotalEur,
    nSavingRatePct: Math.round(rates.nSavingRate * 100),
    pSavingRatePct: Math.round(rates.pSavingRate * 100),
    pureBaselineCosts: {
      fertilizerEurHa: primaryRef.fertCostEurHa,
      phytoEurHa: primaryRef.phytoCostEurHa,
    },
  };
}
