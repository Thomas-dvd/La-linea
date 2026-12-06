/**
 * Repères de semis par espèce, en culture pure.
 *
 * Valeurs techniques courantes des guides de culture (Arvalis, Terres Inovia, ITAB, GNIS),
 * à ajuster avec le semencier selon le poids de mille grains, la date et l'état du sol.
 * - « kg » : dose de semis en kg/ha et profondeur en cm ;
 * - « plants » : plantation (ou semis en poquets) avec écartement entre rangs et sur le rang, en cm.
 */
export type SowingRef =
  | { mode: "kg"; doseKgHa: number; depthCm: number }
  | { mode: "plants"; rowCm: number; plantCm: number; depthCm: number };

const kg = (doseKgHa: number, depthCm: number): SowingRef => ({ mode: "kg", doseKgHa, depthCm });
const plants = (rowCm: number, plantCm: number, depthCm = 2): SowingRef => ({ mode: "plants", rowCm, plantCm, depthCm });

export const SOWING: Record<string, SowingRef> = {
  // Céréales et pseudo-céréales
  ble_tendre: kg(160, 3),
  ble_dur: kg(180, 3),
  orge: kg(150, 3),
  avoine: kg(120, 3),
  seigle: kg(110, 2.5),
  epeautre: kg(180, 3),
  mais: kg(25, 5),
  sarrasin: kg(50, 2.5),
  sorgho: kg(12, 3),
  millet: kg(15, 2),
  quinoa: kg(8, 1.5),
  // Légumineuses à graines
  feverole: kg(130, 6), // 20 à 25 grains/m² en limon, PMG 525 g : 105 à 130 kg/ha (Terres Inovia)
  pois: kg(200, 4),
  lentille: kg(100, 3),
  soja: kg(110, 3.5),
  pois_chiche: kg(150, 4),
  lupin_blanc: kg(180, 3),
  haricot: kg(100, 3),
  // Oléagineux et fibres
  colza: kg(2.5, 2),
  tournesol: kg(5, 4),
  lin: kg(30, 2), // lin oléagineux : 350 à 450 graines/m² (Terres Inovia), PMG ~7 g
  chanvre: kg(50, 2),
  cameline: kg(6, 1),
  // Fourragères et couverts
  luzerne: kg(22, 1),
  trefle_blanc: kg(6, 1),
  trefle_incarnat: kg(20, 1),
  trefle_violet: kg(15, 1),
  vesce: kg(60, 3),
  sainfoin: kg(50, 2),
  lotier: kg(12, 1),
  phacelie: kg(10, 1),
  moutarde_blanche: kg(10, 1),
  ray_grass: kg(25, 1),
  dactyle: kg(20, 1),
  // Légumes semés
  carotte: kg(3, 1),
  radis: kg(20, 1.5),
  epinard: kg(25, 2),
  mache: kg(8, 1),
  navet: kg(3, 1.5),
  panais: kg(4, 1.5),
  betterave: kg(8, 2.5),
  persil: kg(6, 1),
  coriandre: kg(15, 1.5),
  // Légumes et aromatiques plantés
  pomme_de_terre: plants(75, 35, 10),
  tomate: plants(100, 50),
  courge: plants(150, 100, 3),
  courgette: plants(100, 80, 3),
  concombre: plants(100, 50, 2),
  melon: plants(150, 80, 2),
  aubergine: plants(80, 50),
  poivron: plants(70, 40),
  chou: plants(60, 50),
  laitue: plants(30, 30),
  poireau: plants(40, 12, 10),
  celeri: plants(40, 35),
  fenouil: plants(40, 25),
  fraise: plants(80, 30),
  ail: plants(30, 10, 3),
  oignon: plants(30, 8, 2),
  basilic: plants(30, 25),
  ciboulette: plants(30, 20),
  oeillet_d_inde: plants(40, 30),
  capucine: plants(50, 40, 2),
  bourrache: plants(50, 40, 2),
};

/** Nombre de plants par hectare pour un écartement donné. */
export const plantsPerHa = (rowCm: number, plantCm: number) => 1e8 / (rowCm * plantCm);
