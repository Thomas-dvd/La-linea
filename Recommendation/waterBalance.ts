/**
 * Bilan hydrique mensuel d'une culture sur la parcelle (méthode FAO-56) : besoins en eau, pluie
 * efficace, déficit et perte de rendement attendue sans irrigation.
 */
import type { ParcelProfile, PlantSpec, WaterBalanceSummary } from "./types";

const MONTHS_FR = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/**
 * FAO-56 (Allen et al., 1998, Tableau 12) : coefficients culturaux Kc (ini, mid, end).
 * Source vérifiée : https://www.fao.org/4/x0490e/x0490e0b.htm (Tableau 12).
 * Valeurs relues contre le tableau pour blé d'hiver, orge, avoine, maïs grain, sorgho, millet, tournesol,
 * colza, lin, soja, pois sec, féverole sèche, pois chiche, lentille, haricot sec, luzerne (moyenne),
 * pomme de terre, betterave, tomate, courgette, concombre, melon, aubergine, poivron, carotte, oignon,
 * ail, chou, laitue, radis, épinard, fraise. Quand le tableau donne une plage, la valeur est dans la plage
 * (blé Kc end 0,25-0,4 ; maïs 0,60-0,35 ; sorgho Kc mid 1,00-1,10 ; tournesol et colza 1,0-1,15). Kc ini du
 * blé d'hiver : 0,7, valeur du tableau pour sol non gelé (le cas général en France) ; 0,4 est réservé aux
 * sols gelés.
 * Hypothèses (espèces absentes du Tableau 12, valeur reprise d'une espèce voisine) : épeautre, seigle,
 * sarrasin, quinoa, cameline, chanvre, lupin, trèfles, sainfoin, lotier, vesce, dactyle, poireau, courge.
 * Hypothèse aussi pour le ray-grass : le tableau donne 0,95 / 1,05 / 1,00 pour le ray-grass fauché (foin) ;
 * la valeur retenue ici (0,4 / 1,0 / 0,85) vise un couvert semé, non vérifiée.
 */
const FAO56_KC: Record<string, { ini: number; mid: number; end: number }> = {
  ble_tendre: { ini: 0.7, mid: 1.15, end: 0.3 },
  ble_dur: { ini: 0.7, mid: 1.15, end: 0.3 },
  epeautre: { ini: 0.7, mid: 1.15, end: 0.3 },
  orge: { ini: 0.3, mid: 1.15, end: 0.25 },
  avoine: { ini: 0.3, mid: 1.15, end: 0.25 },
  seigle: { ini: 0.35, mid: 1.1, end: 0.3 },
  mais: { ini: 0.3, mid: 1.2, end: 0.35 },
  sorgho: { ini: 0.3, mid: 1.05, end: 0.55 },
  millet: { ini: 0.3, mid: 1.0, end: 0.3 },
  sarrasin: { ini: 0.35, mid: 1.05, end: 0.3 },
  quinoa: { ini: 0.35, mid: 1.0, end: 0.35 },
  tournesol: { ini: 0.35, mid: 1.1, end: 0.35 },
  colza: { ini: 0.35, mid: 1.1, end: 0.35 },
  cameline: { ini: 0.35, mid: 1.05, end: 0.3 },
  lin: { ini: 0.35, mid: 1.1, end: 0.25 },
  chanvre: { ini: 0.35, mid: 1.1, end: 0.25 },
  soja: { ini: 0.4, mid: 1.15, end: 0.5 },
  pois: { ini: 0.5, mid: 1.15, end: 0.3 },
  feverole: { ini: 0.5, mid: 1.15, end: 0.3 },
  pois_chiche: { ini: 0.4, mid: 1.0, end: 0.35 },
  lentille: { ini: 0.4, mid: 1.1, end: 0.3 },
  lupin_blanc: { ini: 0.45, mid: 1.1, end: 0.35 },
  haricot: { ini: 0.4, mid: 1.15, end: 0.35 },
  luzerne: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_blanc: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_violet: { ini: 0.4, mid: 0.95, end: 0.9 },
  trefle_incarnat: { ini: 0.4, mid: 1.0, end: 0.5 },
  sainfoin: { ini: 0.4, mid: 0.9, end: 0.85 },
  lotier: { ini: 0.4, mid: 0.9, end: 0.85 },
  vesce: { ini: 0.45, mid: 1.05, end: 0.4 },
  ray_grass: { ini: 0.4, mid: 1.0, end: 0.85 },
  dactyle: { ini: 0.4, mid: 0.95, end: 0.85 },
  pomme_de_terre: { ini: 0.5, mid: 1.15, end: 0.75 },
  betterave: { ini: 0.35, mid: 1.2, end: 0.7 },
  tomate: { ini: 0.6, mid: 1.15, end: 0.8 },
  courge: { ini: 0.5, mid: 1.0, end: 0.8 },
  courgette: { ini: 0.5, mid: 0.95, end: 0.75 },
  concombre: { ini: 0.6, mid: 1.0, end: 0.75 },
  melon: { ini: 0.5, mid: 1.05, end: 0.75 },
  aubergine: { ini: 0.6, mid: 1.05, end: 0.9 },
  poivron: { ini: 0.6, mid: 1.05, end: 0.9 },
  carotte: { ini: 0.7, mid: 1.05, end: 0.95 },
  oignon: { ini: 0.7, mid: 1.05, end: 0.75 },
  poireau: { ini: 0.7, mid: 1.0, end: 0.95 },
  ail: { ini: 0.7, mid: 1.0, end: 0.7 },
  chou: { ini: 0.7, mid: 1.05, end: 0.95 },
  laitue: { ini: 0.7, mid: 1.0, end: 0.95 },
  radis: { ini: 0.7, mid: 0.9, end: 0.85 },
  epinard: { ini: 0.7, mid: 1.0, end: 0.95 },
  fraise: { ini: 0.4, mid: 0.85, end: 0.75 },
};

/**
 * Sensibilité saisonnière Ky au déficit d'eau, FAO-33 (Doorenbos et Kassam, 1979, « Yield response to
 * water », FAO Irrigation and Drainage Paper 33). Valeurs relues dans leur reproduction par FAO-66
 * (Steduto, Hsiao, Fereres et Raes, 2012, « Crop yield response to water », FAO Irrigation and Drainage
 * Paper 66), chapitre 2, Tableau 1 « Seasonal Ky values from FAO Irrigation and Drainage Paper No. 33 » :
 * https://www.fao.org/4/i2800e/i2800e02.pdf
 * (le numéro de tableau dans FAO-33 lui-même n'a pas pu être vérifié, l'original n'étant pas en ligne).
 * Valeurs du tableau, sauf mention « analogie » : l'espèce n'y figure pas et reprend la valeur de
 * l'espèce tabulée la plus proche. Les espèces absentes et sans analogue passent par `defaultKy`.
 */
const FAO33_KY: Record<string, number> = {
  // Le tableau distingue le blé d'hiver du blé de printemps (1,15) ; en France le blé est d'hiver.
  // Blé d'hiver : 1,00 dans le Tableau 2 de FAO-66 (colonne FAO-33, même PDF) et dans le Tableau 1 de
  // https://www.fao.org/4/y3655e/y3655e04.htm (FAO Water Report 22, d'après FAO-33) ; le Tableau 1 de
  // FAO-66 imprime 1,05. On garde 1,0 (deux sources sur trois), écart sans effet notable.
  ble_tendre: 1.0,
  ble_dur: 1.0,
  // Analogie : céréales à paille d'hiver absentes du tableau (seul le blé y figure), valeur du blé d'hiver
  epeautre: 1.0,
  orge: 1.0,
  avoine: 1.0,
  seigle: 1.0,
  mais: 1.25,
  sorgho: 0.9,
  // Analogie : céréale d'été en C4, valeur du sorgho
  millet: 0.9,
  tournesol: 0.95,
  soja: 0.85,
  pois: 1.15,
  // Analogie : légumineuse à graines de saison fraîche, valeur du pois
  feverole: 1.15,
  haricot: 1.15,
  luzerne: 1.1,
  pomme_de_terre: 1.1,
  betterave: 1.0,
  tomate: 1.05,
  oignon: 1.1,
  chou: 0.95,
  poivron: 1.1,
};

function defaultKc(plant: PlantSpec): { ini: number; mid: number; end: number } {
  if (plant.category === "couvert") return { ini: 0.4, mid: 0.95, end: 0.6 };
  if (plant.category === "aromatique") return { ini: 0.5, mid: 0.9, end: 0.75 };
  if (plant.category.startsWith("legume")) return { ini: 0.65, mid: 1.0, end: 0.85 };
  return { ini: 0.4, mid: 1.1, end: 0.35 };
}

/**
 * Ky des espèces absentes du tableau FAO-33 (voir `FAO33_KY`), selon leur tolérance à la sécheresse.
 * Hypothèse : on reprend des valeurs du même tableau pour les grandes cultures (0,85 soja, 1,0 blé d'hiver
 * et betterave, 1,15 pois et haricot) ; le classement par tolérance n'est pas tiré de FAO-33.
 */
function defaultKy(plant: PlantSpec): number {
  if (plant.drought_tolerance === "elevee") return 0.85;
  if (plant.drought_tolerance === "moderee") return 1.0;
  return 1.15;
}

/**
 * Profondeur d'enracinement par classe (m), pour les espèces absentes de `FAO56_ZR_P`.
 * Hypothèse : les trois classes ne sont pas des valeurs de FAO-56 ; elles restent dans les plages Zr du
 * Tableau 22 (https://www.fao.org/4/x0490e/x0490e0e.htm). Toute autre valeur est traitée comme « profonde ».
 */
const ROOT_DEPTH_M: Record<string, number> = { superficielle: 0.45, moyenne: 0.85, profonde: 1.15 };

/**
 * FAO-56 (Allen et al., 1998), chapitre 8, Tableau 22 : profondeur d'enracinement maximale Zr (m) et fraction
 * p de la RU consommable sans stress (à ETc ≈ 5 mm/j). Source relue : https://www.fao.org/4/x0490e/x0490e0e.htm
 * Zr : borne HAUTE de la plage du tableau, car sa note 1 réserve les petites valeurs au pilotage de
 * l'irrigation et les grandes à la modélisation du stress hydrique ou des cultures en sec (notre cas).
 * Plages du tableau : blé d'hiver 1,5-1,8 ; orge 1,0-1,5 ; maïs grain 1,0-1,7 ; sorgho grain 1,0-2,0 ;
 * betterave 0,7-1,2 ; pomme de terre 0,4-0,6 ; tournesol 0,8-1,5 ; pois sec 0,6-1,0 ; lentille 0,6-0,8 ;
 * soja 0,6-1,3 ; colza 1,0-1,5 ; féverole sèche 0,5-0,7.
 * L'ancienne version donnait 0,85 m à la betterave et 1,15 m au maïs, au blé et au tournesol (RU sous-estimée
 * de 30 à 50 % en sol profond), et 0,85 m à la pomme de terre, 1,15 m à la féverole (au-delà du tableau).
 */
const FAO56_ZR_P: Record<string, { zr: number; p: number }> = {
  ble_tendre: { zr: 1.8, p: 0.55 },
  ble_dur: { zr: 1.8, p: 0.55 },
  orge: { zr: 1.5, p: 0.55 },
  mais: { zr: 1.7, p: 0.55 },
  sorgho: { zr: 2.0, p: 0.55 },
  betterave: { zr: 1.2, p: 0.55 },
  pomme_de_terre: { zr: 0.6, p: 0.35 },
  tournesol: { zr: 1.5, p: 0.45 },
  pois: { zr: 1.0, p: 0.4 },
  lentille: { zr: 0.8, p: 0.5 },
  soja: { zr: 1.3, p: 0.5 },
  colza: { zr: 1.5, p: 0.6 },
  feverole: { zr: 0.7, p: 0.45 },
};

/**
 * Fraction p par défaut. FAO-56, texte du Tableau 22 : « A value of 0.50 for p is commonly used for many
 * crops » (https://www.fao.org/4/x0490e/x0490e0e.htm).
 */
const FAO56_P = 0.5;

/**
 * FAO-56, Tableau 11 : durées des phases (jours : initiale, développement, mi-saison, arrière-saison).
 * Source relue : https://www.fao.org/4/x0490e/x0490e0b.htm. Ligne retenue par espèce (semis de printemps,
 * climat tempéré ou frais quand le tableau le propose) :
 * maïs grain « Idaho, USA », semis d'avril (30/40/50/50 = 170 j) ; betterave « Idaho, USA », avril
 * (50/40/50/40 = 180 j) ; pomme de terre « Europe », avril (30/35/50/30 = 145 j) ; tournesol « Medit.;
 * California », avril-mai (25/35/45/25 = 130 j) ; pois « Idaho, USA », avril (35/25/30/20 = 110 j) ;
 * lentille « Europe », avril (20/30/60/40 = 150 j) ; soja « Central USA », mai (20/35/60/25 = 140 j, le
 * tableau donnant 30 ou 35 j de développement).
 * Hypothèse (choix des lignes et date de départ non tirés de FAO-56) : le cycle part du 15 du premier mois de
 * semis de la fiche plante ; s'il finit avant le premier mois de récolte de la fiche, les quatre phases sont
 * allongées dans la même proportion jusqu'au 1er de ce mois (cycle plus lent en climat frais).
 * Les espèces absentes (et les cultures d'hiver) gardent un cycle du premier mois de semis au mois de récolte,
 * découpé en parts fixes (voir `kcAt`).
 */
const FAO56_STAGES: Record<string, [number, number, number, number]> = {
  mais: [30, 40, 50, 50],
  betterave: [50, 40, 50, 40],
  pomme_de_terre: [30, 35, 50, 30],
  tournesol: [25, 35, 45, 25],
  pois: [35, 25, 30, 20],
  lentille: [20, 30, 60, 40],
  soja: [20, 35, 60, 25],
};

/**
 * Pluie efficace mensuelle (mm), formule empirique « USDA SCS » de FAO CROPWAT (Smith, 1992) :
 * P × (125 − 0,2 P) / 125 si P ≤ 250 mm, sinon 125 + 0,1 P. Formule relue dans
 * https://servicio.mapa.gob.es/siarweb/documentos/masInfo/Precipitación-Efectiva.pdf (« USDA SCS (P) »).
 */
export function effectiveRain(p: number): number {
  if (p <= 0) return 0;
  return p <= 250 ? (p * (125 - 0.2 * p)) / 125 : 125 + 0.1 * p;
}

/**
 * Courbe de Kc en quatre phases de FAO-56 sur la fraction de cycle [0, 1].
 * Hypothèse : parts des phases (15 %, 25 %, 35 %, 25 %) communes aux espèces sans durées FAO-56 (Tableau 11)
 * dans `FAO56_STAGES`.
 */
export function kcAt(frac: number, kc: { ini: number; mid: number; end: number }): number {
  if (frac <= 0.15) return kc.ini;
  if (frac <= 0.4) return kc.ini + ((frac - 0.15) / 0.25) * (kc.mid - kc.ini);
  if (frac <= 0.75) return kc.mid;
  return kc.mid + ((frac - 0.75) / 0.25) * (kc.end - kc.mid);
}

/**
 * Kc du jour `d` (0 = semis) d'un cycle aux phases `stages` (jours), FAO-56 éq. 66 : paliers Kc ini et Kc mid,
 * interpolation linéaire pendant le développement et l'arrière-saison.
 */
export function kcDay(d: number, stages: readonly number[], kc: { ini: number; mid: number; end: number }): number {
  const [li, ld, lm, ll] = stages;
  if (d < li) return kc.ini;
  if (d < li + ld) return kc.ini + ((d - li) / ld) * (kc.mid - kc.ini);
  if (d < li + ld + lm) return kc.mid;
  return kc.mid + (Math.min(ll, d - li - ld - lm) / ll) * (kc.end - kc.mid);
}

/**
 * Utilise `monthly_et0_mm` réel (Open-Meteo) si fourni, sinon répartit l'ETP annuelle au prorata
 * température × durée du jour. Hypothèse : approximation inspirée de Thornthwaite, pas sa formule exacte.
 */
function getMonthlyEt0(profile: ParcelProfile): number[] | null {
  const given = (profile.climate.evapotranspiration as { monthly_et0_mm?: number[] }).monthly_et0_mm;
  if (given && given.length === 12 && given.every((v) => v != null && Number.isFinite(v))) {
    return given;
  }
  const annual = profile.climate.evapotranspiration.annual_etp_mm;
  const temps = profile.climate.temperatures.monthly_mean_c;
  if (annual == null || temps.length !== 12) return null;
  const lat = (profile.parcel.lat * Math.PI) / 180;
  const midDoy = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  const dayLen = (doy: number) => {
    const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
    return (24 / Math.PI) * Math.acos(clamp(-Math.tan(lat) * Math.tan(decl), -1, 1));
  };
  const weights = temps.map((t, i) => Math.max(0.5, t ?? 0.5) * dayLen(midDoy[i]));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  return weights.map((w) => (annual * w) / sum);
}

function getCycleMonths(plant: PlantSpec): number[] {
  if (!plant.sowing_months.length || !plant.harvest_months.length) return [3, 4, 5, 6, 7, 8];
  let start = Math.min(...plant.sowing_months);
  let end = Math.max(...plant.harvest_months);
  if (plant.season === "hiver") {
    // Culture d'hiver : le cycle commence au semis d'automne (ex. orge [10, 3] → octobre,
    // le mois 3 correspondant à la variante de printemps), jamais au semis de printemps.
    const autumnSowing = plant.sowing_months.filter((m) => m >= 8);
    start = autumnSowing.length ? Math.max(...autumnSowing) : Math.max(...plant.sowing_months);
    // Fin de cycle = PREMIER mois de récolte (blé [7, 8] → juillet) : la fourchette de récolte
    // couvre les régions précoces et tardives, et prendre le dernier mois ajoutait un mois
    // de déficit estival après maturité (Kc FAO-56 décalé d'un mois, rétention sous-estimée).
    const springHarvest = plant.harvest_months.filter((m) => m >= 5 && m <= 8);
    end = springHarvest.length ? Math.min(...springHarvest) : Math.min(...plant.harvest_months);
  }
  const out: number[] = [];
  let m = start - 1;
  for (let i = 0; i < 12; i++) {
    out.push(m);
    if (m === end - 1) break;
    m = (m + 1) % 12;
  }
  return out;
}

/** Jours par mois (année non bissextile), pour répartir ETP et pluie au pas journalier. */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FIRST_DOY = DAYS_IN_MONTH.map((_, i) => DAYS_IN_MONTH.slice(0, i).reduce((a, b) => a + b, 0));
const monthOfDoy = (doy: number) => {
  const d = ((doy % 365) + 365) % 365;
  let m = 11;
  while (FIRST_DOY[m] > d) m--;
  return m;
};

/** Calendrier journalier du cycle : mois (0-11) et Kc de chaque jour, du semis à la récolte. */
function cycleDays(plant: PlantSpec, kc: { ini: number; mid: number; end: number }): { m: number; kc: number }[] {
  const stages = FAO56_STAGES[plant.id];
  if (stages && plant.season !== "hiver" && plant.sowing_months.length && plant.harvest_months.length) {
    const sow = Math.min(...plant.sowing_months) - 1;
    const start = FIRST_DOY[sow] + 14;
    const total = stages.reduce((a, b) => a + b, 0);
    let firstHarvest = FIRST_DOY[Math.min(...plant.harvest_months) - 1];
    if (firstHarvest <= start) firstHarvest += 365;
    const scale = Math.max(1, (firstHarvest - start) / total);
    const st = stages.map((l) => l * scale);
    const n = Math.round(total * scale);
    return Array.from({ length: n }, (_, d) => ({ m: monthOfDoy(start + d), kc: kcDay(d, st, kc) }));
  }
  const months = getCycleMonths(plant);
  return months.flatMap((m, i) => {
    const k = kcAt((i + 0.5) / months.length, kc);
    return Array.from({ length: DAYS_IN_MONTH[m] }, () => ({ m, kc: k }));
  });
}

/**
 * Calcule le bilan hydrique FAO-56 / FAO-33 pour une plante sur le profil de parcelle.
 *
 * Méthode FAO-56 (Allen et al., 1998, chapitre 8, éq. 84 à 86) : bilan du réservoir racinaire au pas
 * journalier, pluie efficace et ETP mensuelles réparties sur les jours du mois.
 * - RU du sol (TAW) = RU par mètre × profondeur d'enracinement Zr ; RFU (RAW) = p × TAW, avec Zr et p du
 *   Tableau 22 (`FAO56_ZR_P`) et p corrigé chaque jour selon l'ETc.
 * - Cycle du semis à la récolte au pas journalier, Kc selon les durées de phases du Tableau 11
 *   (`FAO56_STAGES`) quand elles sont connues.
 * - Hypothèse : sol supposé à la capacité au champ au semis (épuisement initial nul, comme FAO-56 le
 *   permet après de fortes pluies), après les pluies d'automne et d'hiver.
 * - Tant que l'épuisement Dr reste sous la RFU, ETa = ETc. Au-delà, Ks = (TAW − Dr) / (TAW − RAW) et
 *   ETa = Ks × ETc (éq. 84) : la plante puise encore dans la RU, de moins en moins vite.
 * - Un excédent de pluie recharge le sol ; au-delà de la capacité au champ, il draine.
 * Le déficit hydrique est compté une seule fois : ETc − ETa sur le cycle, réserve du sol déjà déduite.
 * L'ancienne version additionnait les déficits mensuels sans recharge du sol d'un mois à l'autre, puis ne
 * retirait que la RFU : l'eau entre RFU et RU et les pluies qui suivent un mois sec étaient ignorées.
 *
 * Réponse du rendement FAO-33 (Doorenbos et Kassam, 1979) : 1 − Ya/Ym = Ky × (1 − ETa/ETm), équation 1
 * du chapitre 2 de FAO-66 (https://www.fao.org/4/i2800e/i2800e02.pdf).
 *
 * Retourne `null` si les pluies mensuelles ou l'ETP ne sont pas renseignées.
 */
export function computeWaterBalance(profile: ParcelProfile, plant: PlantSpec): WaterBalanceSummary | null {
  const rain = profile.climate.precipitation.monthly_mm;
  const et0 = getMonthlyEt0(profile);
  if (!et0 || !rain || rain.length !== 12) return null;

  const kc = FAO56_KC[plant.id] ?? defaultKc(plant);
  const ky = FAO33_KY[plant.id] ?? defaultKy(plant);
  const days = cycleDays(plant, kc);

  // La RU du profil est estimée en mm par mètre de sol sur le premier mètre (Soildata/soil.ts) : on la
  // rapporte à la profondeur d'enracinement (FAO-56, éq. 82). Hypothèse : au-delà de 1 m, le sol est supposé
  // aussi profond et de même RU que le premier mètre, sauf profondeur utile connue (alors Zr est plafonnée).
  // Remontées capillaires ignorées : FAO-56 (chapitre 8) les tient pour nulles quand la nappe est à plus
  // d'environ 1 m sous la zone racinaire, cas des limons profonds sans nappe proche.
  const awcPerM = profile.soil.drainage.available_water_capacity_mm ?? 150;
  const fao = FAO56_ZR_P[plant.id];
  let rootDepthM = fao?.zr ?? ROOT_DEPTH_M[plant.root_depth] ?? ROOT_DEPTH_M.profonde;
  const usefulCm = profile.soil.depth_and_stoniness?.useful_depth_cm;
  if (usefulCm != null && usefulCm > 0) rootDepthM = Math.min(rootDepthM, usefulCm / 100);
  const taw = awcPerM * rootDepthM;
  const pTable = fao?.p ?? FAO56_P;

  const etcByMonth = new Array<number>(12).fill(0);
  const etaByMonth = new Array<number>(12).fill(0);
  const seenMonth = new Array<boolean>(12).fill(false);
  let effectiveRainMm = 0;
  let depletion = 0;
  let maxDepletion = 0;

  for (const { m, kc: k } of days) {
    const nd = DAYS_IN_MONTH[m];
    const etcDay = (k * et0[m]) / nd;
    const effDay = effectiveRain(rain[m] ?? 0) / nd;
    // FAO-56, texte du Tableau 22 : p = p(tableau) + 0,04 (5 − ETc), borné entre 0,1 et 0,8
    const raw = clamp(pTable + 0.04 * (5 - etcDay), 0.1, 0.8) * taw;
    const ks = depletion <= raw ? 1 : taw > raw ? clamp((taw - depletion) / (taw - raw)) : 0;
    const eta = ks * etcDay;
    depletion = clamp(depletion - effDay + eta, 0, taw);
    if (depletion > maxDepletion) maxDepletion = depletion;
    etcByMonth[m] += etcDay;
    etaByMonth[m] += eta;
    effectiveRainMm += effDay;
    seenMonth[m] = true;
  }

  const etcMm = etcByMonth.reduce((x, y) => x + y, 0);
  const etaMm = etaByMonth.reduce((x, y) => x + y, 0);
  let peakMonth: string | null = null;
  let peakDeficit = 0;
  for (let m = 0; m < 12; m++) {
    const def = etcByMonth[m] - etaByMonth[m];
    if (seenMonth[m] && def > peakDeficit) {
      peakDeficit = def;
      peakMonth = MONTHS_FR[m];
    }
  }

  // Déficit hydrique net (ETm − ETa) sur le cycle
  const deficitMm = Math.max(0, etcMm - etaMm);
  const deficitRatio = etcMm > 0 ? deficitMm / etcMm : 0;
  const yieldRetentionPct = Math.round(clamp(1 - ky * deficitRatio) * 100);

  return {
    etc_mm: Math.round(etcMm),
    effective_rain_mm: Math.round(effectiveRainMm),
    // Eau prélevée dans la réserve du sol au plus fort de l'épuisement
    soil_reserve_mm: Math.round(maxDepletion),
    // Déficit hydrique FAO-56 (ETm − ETa) : ce qu'il faudrait apporter pour éviter tout stress
    irrigation_needed_mm: Math.round(deficitMm),
    yield_retention_pct: yieldRetentionPct,
    peak_month: peakDeficit >= 0.5 ? peakMonth : null,
  };
}
