/**
 * Économie d'une association : rendements attendus en culture pure et en mélange, produit brut, charges
 * (semences, engrais, phytos, triage, semis en deux passages) et marge, rapportés à l'hectare et à la
 * parcelle. Les références de prix et de rendement viennent des fiches plantes et d'Agreste.
 */
import { buildTechnicalItinerary } from "./itinerary";
import { PLANTS } from "./matcher";
import { historiqueDeSecours } from "./rotation";
import { scorePlant } from "./suitability";
import type { AssociationRecommendation, ParcelProfile, PlantSpec } from "./types";
import { GRILLE_LAT0, GRILLE_LON0, GRILLE_NUTS2, GRILLE_PAS_DEG, NUTS2_GRILLE } from "./data/grilleNuts2";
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
 * Références par espèce, culture pure, en conventionnel. Révisées le 2026-12-06, détail et liens dans
 * docs/sources-moteur.md. Sur chaque ligne : R = rendement, P = prix, C = charges (semences, engrais, phytos).
 * - R : moyennes nationales, Agreste SAA reprise par Eurostat (apro_cpsh1) ; « SAA 21-25 » = moyenne 2021-2025 ;
 * - P : départ ferme ou organisme stockeur, HT, moyenne indicative 2024-2026 (cotations La Dépêche /
 *   Réussir, référentiels de prix CRIT DRAAF Grand Est 2025 et 2026, observatoire Terres Univia, FranceAgriMer) ;
 * - C : Terres Inovia (colza, campagne 2024-2025), chambre d'agriculture des Landes (tournesol, soja
 *   2025, triticale 2026), Agreste PKGC 2021 pour la dose d'azote du blé (166 kg N) au prix 2025 de l'azote.
 * « NV » = non vérifié : aucune source trouvée, valeur conservée ou prudente, à revalider.
 */
const CROP_ECONOMICS: Record<string, CropEconomicRef> = {
  // R SAA 21-25 69,5 ; P Pleinchamp 2025 (185 départ) ; C engrais : voir ENGRAIS_BLE ; phytos réseau Arvalis 2025 (fongicides 61) ; semences Réussir 2017
  ble_tendre: { baseYieldQha: 69, priceEurPerT: 185, seedCostEurHa: 95, fertCostEurHa: 250, phytoCostEurHa: 150, harvestedForGrain: true },
  // R SAA 21-25 54,0 ; P Réussir 2025-2026 (252-300 rendu Port-La-Nouvelle) ; C NV
  ble_dur: { baseYieldQha: 54, priceEurPerT: 265, seedCostEurHa: 115, fertCostEurHa: 205, phytoCostEurHa: 150, harvestedForGrain: true },
  // orge fourragère. R SAA 21-25 62,4 ; P CRIT Grand Est 2026 (escourgeon 165), Meurthe-et-Moselle 2025 (175) ; C NV
  orge: { baseYieldQha: 62, priceEurPerT: 170, seedCostEurHa: 85, fertCostEurHa: 185, phytoCostEurHa: 135, harvestedForGrain: true },
  // R SAA 21-25 41,8 ; P CRIT Grand Est 2026 (155, plage 135-210) ; C NV
  avoine: { baseYieldQha: 42, priceEurPerT: 165, seedCostEurHa: 75, fertCostEurHa: 130, phytoCostEurHa: 80, harvestedForGrain: true },
  // R SAA 21-25 40,3 ; P NV : seigle meunier « incoté » (Réussir, déc. 2025). Valeur prudente : prix du
  // triticale (CRIT Grand Est 2026), débouché fourrager le plus proche (ancien 195 sans source) ; C NV
  seigle: { baseYieldQha: 40, priceEurPerT: 160, seedCostEurHa: 80, fertCostEurHa: 135, phytoCostEurHa: 75, harvestedForGrain: true },
  // R NV (compté avec le blé tendre dans la SAA) ; P NV : l'ancien 320 €/t était un prix bio (CRIT Grand Est 2026,
  // épeautre bio 275-370). Valeur prudente : prix du blé tendre (Pleinchamp 2025) ; C NV
  epeautre: { baseYieldQha: 46, priceEurPerT: 185, seedCostEurHa: 110, fertCostEurHa: 110, phytoCostEurHa: 60, harvestedForGrain: true },
  // R SAA 21-25 48,7 ; P CRIT Grand Est 2026 (155 ; 140-200) ; C chambre d'agriculture des Landes 2026
  triticale: { baseYieldQha: 48, priceEurPerT: 160, seedCostEurHa: 120, fertCostEurHa: 260, phytoCostEurHa: 65, harvestedForGrain: true },
  // maïs grain non irrigué. R Agreste SAA 2024 et 2025 : 87 et 77 (le moteur raisonne en sec) ; P moyenne
  // 3 ans (FranceAgriMer 2025 : 165 ; Réussir nov. 2026 : 250 rendu Bordeaux) ; C NV
  mais: { baseYieldQha: 82, priceEurPerT: 190, seedCostEurHa: 185, fertCostEurHa: 225, phytoCostEurHa: 135, harvestedForGrain: true },
  // R SAA 21-25 48,2 ; P Réussir / La Dépêche, 172 départ Indre/Cher (17-22 déc. 2025), une seule cotation
  // (ancien 195 sans source) ; C NV
  sorgho: { baseYieldQha: 48, priceEurPerT: 175, seedCostEurHa: 115, fertCostEurHa: 155, phytoCostEurHa: 90, harvestedForGrain: true },
  // R NV (agrégat « autres céréales » SAA 20-24 : 30,4) ; P NV ; C NV
  millet: { baseYieldQha: 34, priceEurPerT: 310, seedCostEurHa: 70, fertCostEurHa: 95, phytoCostEurHa: 50, harvestedForGrain: true },
  // R Eurostat 2025 : 16,2 (une seule année) ; P NV en conventionnel (bio 510-710, CRIT 2026) ; C NV
  sarrasin: { baseYieldQha: 16, priceEurPerT: 580, seedCostEurHa: 75, fertCostEurHa: 50, phytoCostEurHa: 30, harvestedForGrain: true },
  // R SAA 21-25 33,7 ; P moyenne 3 ans (FOB Moselle 480 au 1/12/2025, Réussir) ; C Terres Inovia, guide colza 2026
  colza: { baseYieldQha: 33, priceEurPerT: 480, seedCostEurHa: 65, fertCostEurHa: 300, phytoCostEurHa: 285, harvestedForGrain: true },
  // tournesol linoléique. R SAA 21-25 22,7 ; P Réussir 2025-2026, CRIT 2026 ; C chambre d'agriculture des Landes 2025
  tournesol: { baseYieldQha: 23, priceEurPerT: 500, seedCostEurHa: 126, fertCostEurHa: 110, phytoCostEurHa: 148, harvestedForGrain: true },
  // lin oléagineux. R SAA 20-24 17,1 ; P Réussir juin et sept. 2026 (650-710 départ Centre) ; C NV
  lin: { baseYieldQha: 17, priceEurPerT: 630, seedCostEurHa: 110, fertCostEurHa: 105, phytoCostEurHa: 95, harvestedForGrain: true },
  // R Terres Inovia, guide cameline 2021 : potentiel indicatif 14 q/ha en sec (le moteur raisonne en sec ;
  // ancien 16) ; P prix contrat Saipol 2024 et 2025 (Réussir) ; C NV
  cameline: { baseYieldQha: 14, priceEurPerT: 600, seedCostEurHa: 75, fertCostEurHa: 65, phytoCostEurHa: 45, harvestedForGrain: true },
  // paille + chènevis ramenés à la tonne de paille : recette ≈ 1 400 €/ha pour 8 t de paille (Chanvrière de
  // l'Aube, Réussir, non daté). R paille SAA 21-25 : 63,3 (ancien 75), cohérent avec InterChanvre 2024 :
  // 140 000 t de paille sur 22 600 ha, soit 6,2 t/ha (fiche filière chanvre FranceAgriMer 2026) ; C NV
  chanvre: { baseYieldQha: 63, priceEurPerT: 175, seedCostEurHa: 145, fertCostEurHa: 95, phytoCostEurHa: 20, harvestedForGrain: true },
  // R SAA 21-25 31,8 ; P Terres Univia 2023-24 (239-270), Réussir nov. 2026 ; C total Terres Inovia, guide
  // féverole 2024 (charges du pois « proches » de celles de la féverole, 300-400 €/ha) : 350 retenu (ancien
  // 290). Répartition NV : semences et phytos conservés, engrais (P et K seulement) = reste
  pois: { baseYieldQha: 31, priceEurPerT: 250, seedCostEurHa: 135, fertCostEurHa: 95, phytoCostEurHa: 120, harvestedForGrain: true },
  // R SAA 21-25 25,2 ; P Terres Univia 2023-24 (263), Réussir déc. 2025 (222) ; C total Terres Inovia, guide
  // féverole 2024 (300-400 €/ha) : 350 retenu (ancien 260). Répartition NV : semences et phytos conservés,
  // engrais (P et K) = reste
  feverole: { baseYieldQha: 25, priceEurPerT: 250, seedCostEurHa: 125, fertCostEurHa: 120, phytoCostEurHa: 105, harvestedForGrain: true },
  // R SAA 21-25 25,2 ; P Terres Univia 2023-24 (443-499), Réussir 2026 ; C chambre d'agriculture des Landes 2025 (sec)
  soja: { baseYieldQha: 25, priceEurPerT: 460, seedCostEurHa: 225, fertCostEurHa: 100, phytoCostEurHa: 95, harvestedForGrain: true },
  // R SAA 20-24 21,7 (lupin doux, toutes espèces) ; P NV (320 conservé, dans la grille 300-450 €/t du guide
  // Terres Inovia 2022) ; C Terres Inovia, guide lupin 2022, lupin d'hiver : semences 200, P et K 140,
  // herbicides 110 + fongicides 50 (total 500)
  lupin_blanc: { baseYieldQha: 22, priceEurPerT: 320, seedCostEurHa: 200, fertCostEurHa: 140, phytoCostEurHa: 160, harvestedForGrain: true },
  // R SAA 2024 et 2025 : 17 et 15 ; P Terres Univia 2023-24 (850), Max Havelaar 2025-26 (1 019) ; C Terres
  // Inovia, guide lentille 2023 : semences 150, P et K 174, herbicides 155 + insecticides 19 + fongicides 20
  // (total 518)
  lentille: { baseYieldQha: 14, priceEurPerT: 950, seedCostEurHa: 150, fertCostEurHa: 174, phytoCostEurHa: 194, harvestedForGrain: true },
  // R SAA 2024 et 2025 : 19 et 16 ; P Terres Univia 2023-24 (729), Max Havelaar 2025-26 (769) ; C Terres
  // Inovia, guide pois chiche 2023 (conventionnel) : semences 200, P et K non comptés (raisonnés sur la
  // rotation), herbicides 96 + insecticides 0-56 + fongicides 0-40, soit 144 en moyenne (total 296-392)
  pois_chiche: { baseYieldQha: 17, priceEurPerT: 750, seedCostEurHa: 200, fertCostEurHa: 0, phytoCostEurHa: 144, harvestedForGrain: true },
  // vesce grain. R : pas de statistique Agreste ni de référence Arvalis ou Terres Inovia en grain pur ; repère
  // d'essai : Böhm (Thünen, Trenthorst, bio, semis de printemps, microparcelles 2011-2013), vesce pure 17,2 à
  // 33,8 q/ha selon la variété contre 29,1 pour la féverole du même essai, soit 0,59 à 1,16 fois la féverole
  // (https://orgprints.org/id/document/83714). Bas du rapport × féverole SAA 21-25 (25,2) = 14,9 : 15 q/ha
  // retenus en borne basse, car la vesce verse et ne se cultive en pratique qu'associée (même source). Plus
  // haut rendement de 14 accessions à Novi Sad (Serbie, 2005-2006) : 22 q/ha (Mikić et al., N. Z. J. Agric.
  // Res. 56, 2013, https://agris.fao.org/search/en/records/65dfb10ab766d82b1802d7de). P NV : aucune cotation
  // de vesce grain trouvée (La Dépêche, Réussir) ; 155 conservé, proche des céréales fourragères, le grain
  // étant vendu ou autoconsommé en mélange ; C NV
  vesce: { baseYieldQha: 15, priceEurPerT: 155, seedCostEurHa: 85, fertCostEurHa: 20, phytoCostEurHa: 45, harvestedForGrain: true },
  // Fourrages : q de matière sèche/ha et €/t MS (foin ; 90 €/t si livrée en déshydratation, CRIT 2026).
  // R luzerne déshydratée SAA 2024 et 2025 : 110 et 103 ; P plancher foin 140 €/t MS (chambre d'agriculture
  // Pays de la Loire 2024) ; C NV
  luzerne: { baseYieldQha: 95, priceEurPerT: 150, seedCostEurHa: 120, fertCostEurHa: 40, phytoCostEurHa: 35, harvestedForGrain: true },
  // R prairies artificielles NV ; P chambre d'agriculture Pays de la Loire 2024 ; C NV
  trefle_violet: { baseYieldQha: 85, priceEurPerT: 140, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: true },
  lotier: { baseYieldQha: 78, priceEurPerT: 140, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: true },
  // non récoltés seuls : seules les semences comptent (NV)
  trefle_blanc: { baseYieldQha: 45, priceEurPerT: 135, seedCostEurHa: 65, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  trefle_incarnat: { baseYieldQha: 48, priceEurPerT: 130, seedCostEurHa: 60, fertCostEurHa: 15, phytoCostEurHa: 20, harvestedForGrain: false },
  // R prairies temporaires SAA 2024 et 2025 : 88 et 69 q MS ; P chambre d'agriculture Pays de la Loire 2024 ; C NV
  ray_grass: { baseYieldQha: 80, priceEurPerT: 140, seedCostEurHa: 75, fertCostEurHa: 95, phytoCostEurHa: 30, harvestedForGrain: true },
  dactyle: { baseYieldQha: 80, priceEurPerT: 140, seedCostEurHa: 80, fertCostEurHa: 90, phytoCostEurHa: 25, harvestedForGrain: true },
  // couverts non récoltés : seules les semences comptent (NV)
  phacelie: { baseYieldQha: 35, priceEurPerT: 90, seedCostEurHa: 55, fertCostEurHa: 10, phytoCostEurHa: 10, harvestedForGrain: false },
  moutarde: { baseYieldQha: 36, priceEurPerT: 90, seedCostEurHa: 45, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false },
  moutarde_blanche: { baseYieldQha: 36, priceEurPerT: 90, seedCostEurHa: 45, fertCostEurHa: 15, phytoCostEurHa: 15, harvestedForGrain: false },
};

/**
 * Betterave sucrière, seulement comme culture en place (référence « Actuel ») : elle n'entre dans aucune
 * association. Rendement en q/ha de racines à 16 % de sucre.
 * - R : Agreste, 80 t/ha en 2024 et 89 t/ha en 2025 (provisoire, cité par Terre-net 2025) ; 67,8 t/ha estimé
 *   en 2026 (Terre-net). Valeur prudente : 80 t/ha, celle aussi retenue par l'ARTB pour 2024 (80 t à 16°/ha).
 * - P : CGB, 50 €/t en 2023-2024, 39,5 en 2024-2025, 30 à 35 attendus en 2025-2026 (La France Agricole 2025).
 *   Valeur retenue : 35 €/t, haut de la fourchette 2025-2026.
 * - C : ARTB avec Pluriagri, « Le coût de production betteravier français 2022 et prévision 2023 et 2024 »
 *   (sources CER, Pluriagri, ITB), annexe 5, estimation France 2024 : semences 364, engrais 430, produits
 *   phytosanitaires 432 €/ha (réel 2022 : 312, 429, 324). Hors irrigation (20 €/ha en moyenne, 11 % de la sole).
 *   https://www.artb-france.com/wp-content/uploads/2026/03/Cot_de_production_betteraves_France_2022_et_prvison_2023_et_2024_-_FINAL.pdf
 *   Ce sont des projections, pas des constats ; elles remplacent les valeurs wallonnes 2024 (SPW, fiche
 *   EAW C III b 5 : 369, 357, 468 €/ha), du même ordre.
 */
const BETTERAVE_SUCRIERE: CropEconomicRef = {
  baseYieldQha: 800, priceEurPerT: 35, seedCostEurHa: 364, fertCostEurHa: 430, phytoCostEurHa: 432, harvestedForGrain: true,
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

/** Rôle qui désigne explicitement l'espèce principale : « culture principale », « céréale principale »… */
const ROLE_PRINCIPALE = /\bprincipale?\b/i;

/** Indice de la première espèce dont le rôle la déclare principale, -1 sinon. */
function indicePrincipaleDeclaree(assoc: AssociationRecommendation): number {
  return assoc.species.findIndex((s) => ROLE_PRINCIPALE.test(s.role ?? ""));
}

/**
 * Lentille associée : c'est une culture de lentille, la céréale (ou la cameline) n'est qu'un tuteur semé
 * à 15-20 % de sa dose (Viguier et al. 2018). La lentille est alors l'espèce principale. Ce n'est plus le
 * cas si les données déclarent l'autre espèce « culture principale » : le mélange est alors conduit pour
 * elle, aux doses habituelles d'une céréale associée.
 */
function estLentilleTuteuree(assoc: AssociationRecommendation): boolean {
  if (assoc.species.length !== 2) return false;
  const iLentille = assoc.species.findIndex((s) => s.id === "lentille");
  if (iLentille < 0) return false;
  const declaree = indicePrincipaleDeclaree(assoc);
  return declaree < 0 || declaree === iLentille;
}

/**
 * Indice de l'espèce principale : celle dont la culture seule sert de comparaison (Comparatif, Décision,
 * PDF, assistant). Règle, dans l'ordre :
 * 1. le rôle déclaré dans associations.json (« culture principale ») ;
 * 2. sinon l'espèce semée à la plus forte part de sa dose pure (partsSemees) : la lentille associée à un
 *    tuteur (pleine dose contre 20 %, Viguier et al. 2018), la céréale associée à une légumineuse (60 %
 *    contre 45 %), le colza associé à ses compagnes gélives ;
 * 3. à égalité, la céréale, puis la première espèce citée.
 */
export function principalIndex(assoc: AssociationRecommendation): number {
  const declaree = indicePrincipaleDeclaree(assoc);
  if (declaree >= 0) return declaree;
  const parts = partsSemees(assoc);
  if (parts.length === 0) return 0;
  const max = Math.max(...parts);
  const candidats = parts.flatMap((p, i) => (p === max ? [i] : []));
  const cereale = candidats.find((i) => PLANT_BY_ID.get(assoc.species[i].id)?.category === "cereale");
  return cereale ?? candidats[0] ?? 0;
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
 * Facteurs régionaux : rendement régional / rendement national. Les céréales à paille et les cultures d'hiver
 * suivent le ratio du blé tendre. Le bilan hydrique de la parcelle s'applique ensuite par rapport au même
 * climat sur un sol de réserve type (RU_TYPE_MM_PAR_M), pour ne pas compter deux fois la sécheresse déjà
 * incluse dans les moyennes de la zone.
 */
interface ZoneAgreste {
  label: string;
  /** céréales à paille et cultures d'hiver : ratio du blé tendre */
  hiver: number;
  /** soja, tournesol, sorgho : ratio tournesol + soja pondéré par les surfaces */
  ete: number;
  mais: number;
  colza: number;
  bleDur: number;
}

type FacteursZone = Omit<ZoneAgreste, "label">;

/**
 * Ratios rendement régional / national par ancienne région (NUTS 2), moyenne 2021-2025 pondérée par les
 * surfaces (production totale / surface totale). Source : statistique agricole annuelle Agreste transmise à
 * Eurostat, tableau apro_cpnhr (blé tendre C1110, blé dur C1120, maïs grain C1500, colza I1110, tournesol
 * I1120, soja I1130). Rendements nationaux de référence : blé tendre 70,5 q/ha, blé dur 54,5, maïs 90,8,
 * colza 33,7, tournesol 22,6, soja 25,0. Quand une culture couvre moins de 5 000 ha par an dans la région,
 * son ratio n'est pas significatif : on prend celui du blé (blé dur, colza) ou 1 (maïs). Le ratio « été »
 * (tournesol + soja) s'applique aussi au chanvre, au sorgho et aux autres cultures d'été : il n'est retenu
 * qu'au-delà de 20 000 ha de tournesol + soja par an, sinon 1.
 */
const FACTEURS_NUTS2: Record<string, { region: string; f: FacteursZone }> = {
  FR10: { region: "Île-de-France", f: { hiver: 1.12, ete: 1, mais: 1.1, colza: 1.09, bleDur: 1.12 } },
  FRB0: { region: "Centre-Val de Loire", f: { hiver: 0.97, ete: 1.01, mais: 1.05, colza: 0.97, bleDur: 1.17 } },
  FRC1: { region: "Bourgogne-Franche-Comté (Bourgogne)", f: { hiver: 0.86, ete: 1.04, mais: 0.97, colza: 0.95, bleDur: 0.86 } },
  FRC2: { region: "Bourgogne-Franche-Comté (Franche-Comté)", f: { hiver: 0.9, ete: 1, mais: 0.97, colza: 1.01, bleDur: 0.9 } },
  FRD1: { region: "Normandie (Basse-Normandie)", f: { hiver: 1.08, ete: 1, mais: 0.98, colza: 1.08, bleDur: 1.08 } },
  FRD2: { region: "Normandie (Haute-Normandie)", f: { hiver: 1.2, ete: 1, mais: 0.96, colza: 1.11, bleDur: 1.2 } },
  FRE1: { region: "Hauts-de-France (Nord-Pas-de-Calais)", f: { hiver: 1.25, ete: 1, mais: 1.1, colza: 1.19, bleDur: 1.25 } },
  FRE2: { region: "Hauts-de-France (Picardie)", f: { hiver: 1.18, ete: 1, mais: 1.02, colza: 1.13, bleDur: 1.18 } },
  FRF1: { region: "Grand Est (Alsace)", f: { hiver: 1.05, ete: 1, mais: 1.29, colza: 1.08, bleDur: 1.05 } },
  FRF2: { region: "Grand Est (Champagne-Ardenne)", f: { hiver: 1.08, ete: 1.16, mais: 0.99, colza: 1.04, bleDur: 1.08 } },
  FRF3: { region: "Grand Est (Lorraine)", f: { hiver: 0.9, ete: 1.04, mais: 0.89, colza: 0.93, bleDur: 0.9 } },
  FRG0: { region: "Pays de la Loire", f: { hiver: 0.96, ete: 1.06, mais: 0.92, colza: 0.91, bleDur: 1.22 } },
  FRH0: { region: "Bretagne", f: { hiver: 1.03, ete: 1, mais: 1.0, colza: 1.03, bleDur: 1.03 } },
  FRI1: { region: "Nouvelle-Aquitaine (Aquitaine)", f: { hiver: 0.79, ete: 1.0, mais: 0.99, colza: 0.78, bleDur: 0.79 } },
  FRI2: { region: "Nouvelle-Aquitaine (Limousin)", f: { hiver: 0.69, ete: 0.8, mais: 0.74, colza: 0.69, bleDur: 0.69 } },
  FRI3: { region: "Nouvelle-Aquitaine (Poitou-Charentes)", f: { hiver: 0.87, ete: 0.98, mais: 0.87, colza: 0.94, bleDur: 1.04 } },
  FRJ1: { region: "Occitanie (Languedoc-Roussillon)", f: { hiver: 0.6, ete: 0.83, mais: 1, colza: 0.6, bleDur: 0.73 } },
  FRJ2: { region: "Occitanie (Midi-Pyrénées)", f: { hiver: 0.71, ete: 0.9, mais: 0.94, colza: 0.83, bleDur: 0.91 } },
  FRK1: { region: "Auvergne-Rhône-Alpes (Auvergne)", f: { hiver: 0.79, ete: 1, mais: 0.96, colza: 0.83, bleDur: 0.79 } },
  FRK2: { region: "Auvergne-Rhône-Alpes (Rhône-Alpes)", f: { hiver: 0.85, ete: 1.06, mais: 1.04, colza: 0.98, bleDur: 1.07 } },
  FRL0: { region: "Provence-Alpes-Côte d'Azur", f: { hiver: 0.49, ete: 1, mais: 1, colza: 0.49, bleDur: 0.74 } },
  // blé : moins de 1 000 ha en Corse, ratio peu robuste
  FRM0: { region: "Corse", f: { hiver: 0.78, ete: 1, mais: 1, colza: 0.78, bleDur: 0.78 } },
};

/** Département (2 caractères du code commune INSEE) → ancienne région NUTS 2. */
const NUTS2_PAR_DEPARTEMENT: Record<string, string> = Object.fromEntries(
  Object.entries({
    FR10: "75 77 78 91 92 93 94 95",
    FRB0: "18 28 36 37 41 45",
    FRC1: "21 58 71 89",
    FRC2: "25 39 70 90",
    FRD1: "14 50 61",
    FRD2: "27 76",
    FRE1: "59 62",
    FRE2: "02 60 80",
    FRF1: "67 68",
    FRF2: "08 10 51 52",
    FRF3: "54 55 57 88",
    FRG0: "44 49 53 72 85",
    FRH0: "22 29 35 56",
    FRI1: "24 33 40 47 64",
    FRI2: "19 23 87",
    FRI3: "16 17 79 86",
    FRJ1: "11 30 34 48 66",
    FRJ2: "09 12 31 32 46 65 81 82",
    FRK1: "03 15 43 63",
    FRK2: "01 07 26 38 42 69 73 74",
    FRL0: "04 05 06 13 83 84",
    FRM0: "2A 2B",
  }).flatMap(([nuts, deps]) => deps.split(" ").map((d) => [d, nuts])),
);

/** Case de la grille (lettre de région) ou undefined hors grille / case vide. */
function caseGrille(ligne: number, colonne: number): string | undefined {
  const rle = GRILLE_NUTS2[ligne];
  if (rle === undefined || colonne < 0) return undefined;
  let position = 0;
  for (const m of rle.matchAll(/(\d*)(\D)/g)) {
    position += m[1] ? Number(m[1]) : 1;
    if (colonne < position) return m[2] === "." ? undefined : m[2];
  }
  return undefined;
}

/**
 * Région NUTS 2 d'un point par la grille : case du point, sinon région la plus fréquente dans l'anneau de
 * cases voisin le plus proche (jusqu'à 0,5°, pour les parcelles du littoral). Hors de la métropole : null.
 */
function nuts2ParCoordonnees(lat: number, lon: number): string | null {
  const ligne = Math.floor((lat - GRILLE_LAT0) / GRILLE_PAS_DEG);
  const colonne = Math.floor((lon - GRILLE_LON0) / GRILLE_PAS_DEG);
  for (let rayon = 0; rayon <= 5; rayon++) {
    const compte = new Map<string, number>();
    for (let dl = -rayon; dl <= rayon; dl++) {
      for (let dc = -rayon; dc <= rayon; dc++) {
        if (Math.max(Math.abs(dl), Math.abs(dc)) !== rayon) continue;
        const lettre = caseGrille(ligne + dl, colonne + dc);
        if (lettre) compte.set(lettre, (compte.get(lettre) ?? 0) + 1);
      }
    }
    if (compte.size > 0) {
      const lettre = [...compte.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      return NUTS2_GRILLE[lettre.charCodeAt(0) - 65] ?? null;
    }
  }
  return null;
}

/**
 * Région NUTS 2 de la parcelle : par le code commune INSEE quand le profil le porte (exact), sinon par les
 * coordonnées (grille). Outre-mer et points hors de France : null.
 */
export function regionNuts2Parcelle(profile: ParcelProfile): string | null {
  const insee = profile.parcel.commune_insee?.trim().toUpperCase();
  if (insee && insee.length === 5) {
    const nuts = NUTS2_PAR_DEPARTEMENT[insee.slice(0, 2)];
    if (nuts) return nuts;
    if (insee.startsWith("97") || insee.startsWith("98")) return null;
  }
  return nuts2ParCoordonnees(profile.parcel.lat, profile.parcel.lon);
}

/**
 * Zone économique de la parcelle. Au-dessus de 500 m, la zone de montagne prime (rendements proches de
 * l'Auvergne et du Limousin). Sans région connue : moyenne nationale.
 */
function zoneAgreste(profile: ParcelProfile): ZoneAgreste {
  const alt = profile.relief_and_environment.altitude_m ?? 120;
  // approximation par l'Auvergne et le Limousin ; maïs 0,93
  if (alt >= 500) return { label: "Agreste · Zone de montagne (> 500 m)", hiver: 0.78, ete: 1, mais: 0.93, colza: 0.78, bleDur: 0.78 };
  const nuts = regionNuts2Parcelle(profile);
  const zone = nuts ? FACTEURS_NUTS2[nuts] : undefined;
  if (!zone) return { label: "Agreste · Moyenne nationale", hiver: 1, ete: 1, mais: 1, colza: 1, bleDur: 1 };
  return { label: `Agreste · ${zone.region}`, ...zone.f };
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

/** Rétention retenue quand le bilan hydrique ne peut pas être calculé (espèce sans données d'eau). */
export const RETENTION_TYPE_PCT = 80;

/**
 * Réserve utile « type » (mm par mètre de sol) servant de référence au facteur eau du rendement. Réglage
 * sans source publiée : c'est la valeur par défaut du bilan hydrique (waterBalance.ts) quand la RU manque,
 * proche d'un limon moyen.
 */
export const RU_TYPE_MM_PAR_M = 150;

function profilRuType(profile: ParcelProfile): ParcelProfile {
  return {
    ...profile,
    soil: {
      ...profile.soil,
      drainage: { ...profile.soil.drainage, available_water_capacity_mm: RU_TYPE_MM_PAR_M },
    },
  };
}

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
  /**
   * Baisse d'azote minéral (%) derrière nSavingRatePct (qui est en euros sur tout le poste engrais) :
   * nSavingRatePct ≈ nitrogenReductionPct × part azote du poste (83 %). null pour le colza associé (baisse
   * fixe de 30 kg N/ha) et sans légumineuse.
   */
  nitrogenReductionPct: number | null;
  /** Part de l'azote dans le poste engrais de référence (%), le reste étant le phosphore et la potasse */
  fertilizerNitrogenSharePct: number;
  /** Référence « Actuel » retenue : culture en place au RPG si elle est chiffrable, sinon principale seule */
  reference: ReferenceEconomique | null;
  /** Libellé de cette référence, à afficher à côté de la marge actuelle */
  referenceLabel: string;
  /** Culture déclarée au RPG, chiffrée (null si absente ou sans référence économique) */
  currentCropReference: ReferenceEconomique | null;
  /** Ancienne référence : espèce principale de l'association cultivée seule (null pour un couvert) */
  principalAloneReference: ReferenceEconomique | null;
  /**
   * Culture déclarée au RPG mais sans référence économique (pomme de terre, légumes, prairie…), par exemple
   * « Pomme de terre de consommation (RPG 2024) » : la comparaison se fait alors à la principale seule et
   * l'écran doit le dire. null si la culture en place est chiffrée ou inconnue.
   */
  currentCropUnpricedLabel: string | null;
}

/** Rendement de l'espèce cultivée seule sur la parcelle (q/ha ou q MS/ha), et rétention FAO-33 retenue. */
function rendementPur(
  spec: PlantSpec | undefined,
  ref: CropEconomicRef,
  profile: ParcelProfile,
  zone: ZoneAgreste,
  individualScore: number,
  options: { irrigated?: boolean },
  specEau: PlantSpec | undefined = spec,
): { pureYieldQha: number; waterRetentionPct: number } {
  const wb = specEau ? computeWaterBalance(profile, specEau) : null;
  const retention = options.irrigated
    ? 100
    : Math.max(40, Math.min(100, wb?.yield_retention_pct ?? RETENTION_TYPE_PCT));
  // La moyenne Agreste de la zone inclut déjà le climat moyen de la zone, donc son stress hydrique. Seul
  // l'écart dû au sol compte : même climat, même culture, avec un sol de réserve type (RU_TYPE_MM_PAR_M).
  // Pas de bonus au-delà de 1 : le facteur régional porte déjà l'avantage des meilleures régions.
  const wbType = specEau && wb ? computeWaterBalance(profilRuType(profile), specEau) : null;
  const facteurEau =
    options.irrigated || !wb || !wbType
      ? 1
      : Math.min(1, wb.yield_retention_pct / Math.max(1, wbType.yield_retention_pct));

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

/**
 * Codes cultures RPG (nomenclature PAC, voir src/lib/data/rpgCodes.ts) chiffrables comme culture en place.
 * Exclus faute de référence comparable : maïs ensilage (MIE), lin fibres (LIF), prairies, légumes.
 * BTN (« Betterave non fourragère / Bette », libellé officiel, la fourragère étant BVF : liste etalab
 * https://github.com/etalab/api-rpg/blob/master/codes/CULTURE.csv) couvre aussi la betterave potagère et la
 * bette. Il est supposé être de la betterave sucrière, cas des grandes cultures du nord de la France
 * (hypothèse affichée dans le libellé).
 */
const RPG_VERS_REFERENCE: Record<string, { id: string; nom: string }> = {
  BTH: { id: "ble_tendre", nom: "Blé tendre" },
  BTP: { id: "ble_tendre", nom: "Blé tendre" },
  BDH: { id: "ble_dur", nom: "Blé dur" },
  BDP: { id: "ble_dur", nom: "Blé dur" },
  ORH: { id: "orge", nom: "Orge" },
  ORP: { id: "orge", nom: "Orge" },
  AVH: { id: "avoine", nom: "Avoine" },
  AVP: { id: "avoine", nom: "Avoine" },
  SGH: { id: "seigle", nom: "Seigle" },
  SGP: { id: "seigle", nom: "Seigle" },
  TTH: { id: "triticale", nom: "Triticale" },
  TTP: { id: "triticale", nom: "Triticale" },
  EPE: { id: "epeautre", nom: "Épeautre" },
  MIS: { id: "mais", nom: "Maïs grain" },
  SOG: { id: "sorgho", nom: "Sorgho" },
  SRS: { id: "sarrasin", nom: "Sarrasin" },
  CZH: { id: "colza", nom: "Colza" },
  CZP: { id: "colza", nom: "Colza" },
  TRN: { id: "tournesol", nom: "Tournesol" },
  SOJ: { id: "soja", nom: "Soja" },
  LIH: { id: "lin", nom: "Lin oléagineux" },
  LIP: { id: "lin", nom: "Lin oléagineux" },
  CML: { id: "cameline", nom: "Cameline" },
  CHV: { id: "chanvre", nom: "Chanvre" },
  PHI: { id: "pois", nom: "Pois" },
  PPR: { id: "pois", nom: "Pois" },
  FVL: { id: "feverole", nom: "Féverole" },
  LEC: { id: "lentille", nom: "Lentille" },
  PCH: { id: "pois_chiche", nom: "Pois chiche" },
  LDH: { id: "lupin_blanc", nom: "Lupin" },
  LDP: { id: "lupin_blanc", nom: "Lupin" },
  BTN: { id: "betterave_sucriere", nom: "Betterave sucrière (supposée)" },
};

/** Référence économique servant d'« Actuel » dans le Comparatif. */
export interface ReferenceEconomique extends CultureSeuleMoteur {
  /** culture déclarée au RPG, ou espèce principale de l'association cultivée seule */
  kind: "culture_en_place" | "principale_seule";
  /** Libellé à afficher, par exemple « Betterave sucrière (supposée) en place (RPG 2024) » ou « Orge en culture pure » */
  referenceLabel: string;
  /** Code culture RPG lu sur la parcelle (culture en place seulement) */
  rpgCode: string | null;
  /** Vrai si le rendement n'a pas pu être ajusté à la parcelle (eau, sol) : moyenne nationale brute */
  rendementNonAjuste: boolean;
}

/**
 * Culture déclarée au RPG sur la parcelle (dernière année connue), chiffrée avec les mêmes références et le
 * même calcul de rendement que les espèces des associations. null si la parcelle n'a pas de déclaration ou
 * si la culture n'a pas de référence économique.
 */
export function estimateCurrentCropEconomics(
  profile: ParcelProfile,
  options: { irrigated?: boolean } = {},
): ReferenceEconomique | null {
  // Historique de secours (autre parcelle) : aucune culture en place connue ici
  if (historiqueDeSecours(profile)) return null;
  const prev = profile.history?.previous_crop;
  const code = prev?.code_cultu?.trim().toUpperCase() ?? "";
  const cible = RPG_VERS_REFERENCE[code];
  if (!cible) return null;
  const ref = cible.id === "betterave_sucriere" ? BETTERAVE_SUCRIERE : CROP_ECONOMICS[cible.id];
  if (!ref || !estStrictementPositif(ref.baseYieldQha) || !estStrictementPositif(ref.priceEurPerT)) return null;
  const spec = PLANT_BY_ID.get(cible.id);
  // Betterave sucrière : pas de fiche plante ni de ratio régional publié ici, moyenne nationale brute
  const pureYieldQha = spec
    ? rendementPur(spec, ref, profile, zoneAgreste(profile), 0, options).pureYieldQha
    : ref.baseYieldQha;
  const produitEurHa = Math.round((pureYieldQha / 10) * ref.priceEurPerT);
  const chargesEurHa = ref.seedCostEurHa + ref.fertCostEurHa + ref.phytoCostEurHa;
  const annee = prev?.year ? ` (RPG ${prev.year})` : " (RPG)";
  return {
    speciesId: cible.id,
    pureYieldQha,
    priceEurPerT: ref.priceEurPerT,
    produitEurHa,
    seedsEurHa: ref.seedCostEurHa,
    fertilizerEurHa: ref.fertCostEurHa,
    phytoEurHa: ref.phytoCostEurHa,
    chargesEurHa,
    margeBruteEurHa: produitEurHa - chargesEurHa,
    kind: "culture_en_place",
    referenceLabel: `${cible.nom} en place${annee}`,
    rpgCode: code,
    rendementNonAjuste: !spec,
  };
}

/**
 * Culture déclarée au RPG sur la parcelle mais non chiffrable (pas de référence économique, par exemple
 * PTC, pomme de terre de consommation) : son libellé et l'année. null si elle est chiffrée ou inconnue.
 */
export function currentCropUnpricedLabel(
  profile: ParcelProfile,
  options: { irrigated?: boolean } = {},
): string | null {
  if (historiqueDeSecours(profile)) return null;
  const prev = profile.history?.previous_crop;
  const code = prev?.code_cultu?.trim().toUpperCase() ?? "";
  if (!code || estimateCurrentCropEconomics(profile, options)) return null;
  const nom = prev?.label?.trim() || `culture ${code}`;
  return `${nom} (RPG${prev?.year ? ` ${prev.year}` : ""})`;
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

/**
 * Décomposition du poste engrais du blé tendre (250 €/ha) :
 * - azote : 166 kg N/ha (Agreste, enquête pratiques culturales 2021, blé tendre, dose minérale moyenne France
 *   toutes situations ; 171 sans fumure organique) × 1,25 €/kg N = 207,5 €/ha. Le prix est celui de 2025, année
 *   des prix de vente : ammonitrate 33,5 à 405-435 €/t départ usine (fin février et fin mars 2025, Réussir
 *   8/4/2025), soit 1,21-1,30 €/kg N ; solution azotée (30 % N) à 336-341 €/t, soit 1,12-1,14 €/kg N. Les
 *   cotations 2026 sont plus hautes : ammonitrate 520-555 €/t en août-septembre 2026 (Réussir 6/11/2026) et
 *   567,5 €/t franco au 3/12/2026 (Pleinchamp, Argus), soit 1,55-1,70 €/kg N ;
 * - phosphore, potasse et soufre : le reste, 42,5 €/ha (NV ; la même enquête donne 18 u P2O5, 10 u K2O et
 *   30 u SO3 par hectare en moyenne, sans prix).
 * La part azote vaut donc 83 % du poste. Elle est appliquée à toutes les céréales faute de dose publiée par
 * culture (hypothèse).
 */
const DOSE_AZOTE_BLE_KG_HA = 166;
const PRIX_AZOTE_EUR_KG = 1.25;
const ENGRAIS_BLE_EUR_HA = 250;
export const PART_AZOTE_POSTE_ENGRAIS = (DOSE_AZOTE_BLE_KG_HA * PRIX_AZOTE_EUR_KG) / ENGRAIS_BLE_EUR_HA;
/**
 * Baisse d'azote maximale d'une céréale associée à une légumineuse : « jusqu'à 38 % » pour le blé associé
 * dans les fermes DEPHY (Yan, Munier-Jolain, Martin, Carozzi, Eur. J. Agron. 152, 127036, 2024, résumé).
 * Le résumé ne chiffre pas l'orge : 38 % est étendu aux autres céréales (hypothèse). Bedoussac et Justes
 * (Plant Soil 330, 2010) et Pelzer et al. (Eur. J. Agron. 40, 2012) montrent que l'avantage de l'association
 * est le plus net à bas niveau d'azote, sans donner de taux de réduction utilisable ici.
 */
export const AZOTE_BAISSE_MAX = 0.38;
/** Baisse maximale du poste engrais en euros : 38 % de la part azote (83 %), soit ≈ 31,5 % */
const ENGRAIS_BAISSE_MAX_EUR = AZOTE_BAISSE_MAX * PART_AZOTE_POSTE_ENGRAIS;
/** Colza associé : dose d'azote de printemps réduite de 30 kg N/ha (Terres Inovia, essais 2011-2014) */
const COLZA_ASSOCIE_N_EVITE_KG = 30;
/**
 * Baisse maximale des phytos d'une céréale associée : 45 %, milieu de la fourchette −40 à −50 % observée
 * pour le blé et l'orge associés dans les fermes DEPHY (Yan, Munier-Jolain, Martin, Carozzi, Eur. J. Agron.
 * 152, 127036, 2024 ; −72 % pour le pois associé, non significatif pour le colza). L'ancien plafond de 50 %
 * prenait le haut de la fourchette.
 */
export const PHYTOS_BAISSE_MAX = 0.45;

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
  /** Espèce principale : sa date de récolte fixe la fin du cycle des compagnes récoltées avec elle */
  principalSpec: PlantSpec | undefined;
}

/**
 * Espèce vue par le bilan hydrique. Une compagne récoltée en grain avec la principale reste au champ jusqu'à
 * la moisson commune : si ses mois de récolte (souvent des dates de fauche fourragère, vesce [5, 6]) finissent
 * avant le premier mois de récolte de la principale, son cycle est prolongé jusqu'à ce mois. Sans cela, la
 * vesce d'un méteil grain s'arrêtait en mai et échappait au déficit de juin et juillet (rétention 100 %).
 */
export function specPourBilanHydrique(spec: PlantSpec | undefined, principal: PlantSpec | undefined): PlantSpec | undefined {
  if (!spec || !principal || spec.id === principal.id) return spec;
  if (!spec.harvest_months.length || !principal.harvest_months.length) return spec;
  const moissonCommune = Math.min(...principal.harvest_months);
  if (Math.max(...spec.harvest_months) >= moissonCommune) return spec;
  return { ...spec, harvest_months: [moissonCommune] };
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
  const specEau = harvested ? specPourBilanHydrique(spec, d.principalSpec) : spec;
  const { pureYieldQha, waterRetentionPct } = rendementPur(spec, ref, d.profile, d.zone, s.individual_score, d.options, specEau);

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
): { nSavingRate: number; pSavingRate: number; nReductionRate: number | null } {
  const primaryId = assoc.species[iPrincipal]?.id ?? "";
  const fixatrices = assoc.species.filter((sp, i) => i !== iPrincipal && PLANT_BY_ID.get(sp.id)?.nitrogen_fixer);
  const familles = new Set(assoc.species.map((s) => PLANT_BY_ID.get(s.id)?.botanical_family));
  const colzaAssocie = primaryId === "colza";

  // Engrais : rien sans légumineuse associée. Colza associé : −30 kg N/ha (Terres Inovia), soit ≈ 38 €/ha
  // au prix 2025 de l'azote. Céréale associée : au plus −38 % d'azote (fermes DEPHY, Yan et al. 2024),
  // appliqué à la seule part azote du poste (le phosphore et la potasse restent), soit au plus −31 % en euros.
  let nSavingRate = 0;
  let nReductionRate: number | null = null;
  if (fixatrices.length > 0 && !couvert && primaryRef.fertCostEurHa > 0) {
    if (colzaAssocie) {
      nSavingRate = Math.min(ENGRAIS_BAISSE_MAX_EUR, COLZA_ASSOCIE_N_EVITE_KG * PRIX_AZOTE_EUR_KG / primaryRef.fertCostEurHa);
    } else {
      nReductionRate = (assoc.synergy_breakdown.nitrogen_facilitation / 100) * AZOTE_BAISSE_MAX;
      nSavingRate = Math.min(ENGRAIS_BAISSE_MAX_EUR, nReductionRate * PART_AZOTE_POSTE_ENGRAIS);
    }
  }
  // Phytos : céréales associées −40 à −50 % (fermes DEPHY, Yan et al. 2024), plafond pris au milieu de la
  // fourchette (45 %) ; colza associé non significatif selon DEPHY, 10 % retenus (économie d'herbicide de 15 à
  // 50 €/ha, Terres Inovia) ; rien pour un mélange d'une seule famille.
  let pSavingRate = 0;
  if (familles.size > 1 && !couvert) {
    pSavingRate = colzaAssocie
      ? 0.1
      : Math.min(PHYTOS_BAISSE_MAX, (assoc.synergy_breakdown.pest_protection / 100) * PHYTOS_BAISSE_MAX);
  }
  return { nSavingRate, pSavingRate, nReductionRate };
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

  // Prairie et maraîchage : récoltes échelonnées, pas de moisson commune
  const principalSpec = prairie || maraichage ? undefined : PLANT_BY_ID.get(assoc.species[iPrincipal]?.id ?? "");
  const breakdownInputs: BreakdownInputs = {
    profile, zone, options, refs, rawWeights, lerMid, lentilleTuteuree, principalSpec, ...harvest,
  };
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

  // Références « Actuel » : la culture en place si elle est chiffrable, sinon la principale seule
  const seule = couvert || !harvestedFlags[iPrincipal] ? null : estimatePureCropEconomics(assoc, profile, iPrincipal, options);
  const principalAloneReference: ReferenceEconomique | null = seule
    ? {
        ...seule,
        kind: "principale_seule",
        referenceLabel: `${assoc.species[iPrincipal].common_name} en culture pure`,
        rpgCode: null,
        rendementNonAjuste: false,
      }
    : null;
  const currentCropReference = estimateCurrentCropEconomics(profile, options);
  const reference = currentCropReference ?? principalAloneReference;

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
    nitrogenReductionPct: rates.nReductionRate === null ? null : Math.round(rates.nReductionRate * 100),
    fertilizerNitrogenSharePct: Math.round(PART_AZOTE_POSTE_ENGRAIS * 100),
    reference,
    referenceLabel: reference?.referenceLabel ?? "Aucune référence chiffrable",
    currentCropReference,
    principalAloneReference,
    currentCropUnpricedLabel: currentCropReference ? null : currentCropUnpricedLabel(profile, options),
  };
}
