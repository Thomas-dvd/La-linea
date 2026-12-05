/**
 * Références FAO utilisées par le Programme 2.
 *
 * 1. FAO EcoCrop — exigences écologiques des cultures (plages absolues et optimales).
 *    Base EcoCrop de la FAO (ecocrop.fao.org), export publié par OpenCLIM :
 *    https://github.com/OpenCLIM/ecocrop (EcoCrop_DB.csv). Valeurs reprises telles quelles :
 *      temp  = [TMIN, TOPMN, TOPMX, TMAX]  °C, moyenne de la période de croissance
 *      rain  = [RMIN, ROPMN, ROPMX, RMAX]  mm de pluie annuelle
 *      ph    = [PHMIN, PHOPMN, PHOPMX, PHMAX]
 *      killTemp = KTMP (°C létal), texture/drainage = catégories optimales et absolues (TEXT/TEXTR, DRA/DRAR)
 *    Le chanvre industriel n'a pas de fiche fiable (seule « ssp. indica » existe) et le triticale n'en a pas :
 *    ces cultures restent évaluées par le modèle d'adéquation existant (suitability.ts).
 *
 * 2. FAO-56 (Allen et al., 1998, « Crop evapotranspiration », Irrigation and Drainage Paper 56),
 *    tableau 12 : coefficients culturaux Kc ini / mid / end (climat sub-humide).
 *    https://www.fao.org/4/x0490e/x0490e0b.htm
 *
 * 3. FAO-33 (Doorenbos & Kassam, 1979, « Yield response to water ») : coefficient Ky saisonnier,
 *    perte relative de rendement par unité de déficit d'évapotranspiration.
 *
 * 4. Calendriers culturaux : fenêtres de semis et de récolte usuelles en France métropolitaine
 *    (ordres de grandeur Arvalis / Terres Inovia), à ajuster localement.
 */

export interface EcoCropEntry {
  sci: string;
  temp: [number, number, number, number];
  rain: [number, number, number, number];
  ph: [number, number, number, number];
  killTemp: number | null;
  texture: string[];
  textureAbs: string[];
  drainage: string[];
  drainageAbs: string[];
  cycleDays: [number | null, number | null];
}

export const ECOCROP: Record<string, EcoCropEntry> = {
  ble_tendre: { sci: "Triticum aestivum", temp: [5, 15, 23, 27], rain: [300, 750, 900, 1600], ph: [5.5, 6, 7, 8.5], killTemp: 0, texture: ["medium", "organic"], textureAbs: ["heavy", "medium"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [90, 250] },
  ble_dur: { sci: "Triticum durum", temp: [6, 17, 25, 30], rain: [400, 500, 700, 800], ph: [5.5, 6, 7, 8.5], killTemp: null, texture: ["heavy", "medium"], textureAbs: ["heavy", "medium"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [120, 180] },
  orge_hiver: { sci: "Hordeum vulgare", temp: [2, 15, 20, 40], rain: [200, 500, 1000, 2000], ph: [6, 6.5, 7.5, 8], killTemp: 0, texture: ["medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [90, 240] },
  orge_printemps: { sci: "Hordeum vulgare", temp: [2, 15, 20, 40], rain: [200, 500, 1000, 2000], ph: [6, 6.5, 7.5, 8], killTemp: 0, texture: ["medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [90, 240] },
  mais_grain: { sci: "Zea mays", temp: [10, 18, 33, 47], rain: [400, 600, 1200, 1800], ph: [4.5, 5, 7, 8.5], killTemp: null, texture: [], textureAbs: [], drainage: [], drainageAbs: [], cycleDays: [65, 365] },
  sorgho: { sci: "Sorghum bicolor", temp: [8, 22, 35, 40], rain: [300, 400, 600, 700], ph: [5, 5.5, 7.5, 8], killTemp: null, texture: ["heavy", "medium"], textureAbs: ["wide"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [90, 300] },
  tournesol: { sci: "Helianthus annuus", temp: [5, 17, 34, 45], rain: [300, 600, 1000, 1600], ph: [5.5, 6, 7.5, 8], killTemp: 0, texture: ["medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [70, 200] },
  colza: { sci: "Brassica napus", temp: [5, 15, 25, 41], rain: [400, 500, 1000, 2800], ph: [5.5, 6.5, 7.6, 8], killTemp: -6, texture: ["medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [85, 340] },
  soja: { sci: "Glycine max", temp: [10, 20, 33, 38], rain: [450, 600, 1500, 1800], ph: [4.5, 5.5, 6.5, 8.4], killTemp: null, texture: ["medium", "organic"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["poorly", "well", "excessive"], cycleDays: [75, 180] },
  pois: { sci: "Pisum sativum", temp: [4, 10, 24, 30], rain: [350, 800, 1200, 2500], ph: [4.5, 5.5, 7, 8.3], killTemp: 0, texture: ["heavy", "medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [60, 140] },
  feverole: { sci: "Vicia faba", temp: [5, 18, 28, 32], rain: [250, 650, 1000, 2600], ph: [4.5, 6, 7, 8.6], killTemp: null, texture: ["medium", "organic"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [100, 150] },
  pois_chiche: { sci: "Cicer arietinum", temp: [7, 15, 29, 35], rain: [300, 600, 1000, 1800], ph: [4.7, 6, 8.5, 9.5], killTemp: 0, texture: ["heavy", "medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [90, 180] },
  lentille: { sci: "Lens culinaris", temp: [5, 15, 29, 32], rain: [250, 600, 1000, 2500], ph: [4.5, 5.5, 7.5, 8.2], killTemp: null, texture: ["heavy", "medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [70, 240] },
  luzerne: { sci: "Medicago sativa", temp: [5, 21, 27, 45], rain: [350, 600, 1200, 2700], ph: [4.3, 6.5, 7.5, 8.7], killTemp: 0, texture: ["medium", "light"], textureAbs: ["medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [100, 210] },
  betterave: { sci: "Beta vulgaris", temp: [4, 15, 25, 35], rain: [500, 600, 800, 1000], ph: [5.5, 6, 7, 7.5], killTemp: 0, texture: ["heavy", "medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [160, 240] },
  pomme_de_terre: { sci: "Solanum tuberosum", temp: [7, 15, 25, 30], rain: [250, 500, 800, 2000], ph: [4.2, 5, 6.2, 8.5], killTemp: 0, texture: ["medium", "organic"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [90, 160] },
  vigne: { sci: "Vitis vinifera", temp: [10, 18, 30, 38], rain: [400, 700, 850, 1200], ph: [4.5, 5.5, 7.5, 8.5], killTemp: -3, texture: ["medium", "organic"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [160, 270] },
  // Espèces du catalogue de Thomas (Recommendation/data/plants.json), mêmes fiches FAO EcoCrop
  avoine: { sci: "Avena sativa", temp: [5, 16, 20, 30], rain: [250, 600, 1000, 1500], ph: [4.5, 5, 6, 7.5], killTemp: -1, texture: ["light", "medium", "heavy"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["poorly", "well", "excessive"], cycleDays: [110, 270] },
  seigle: { sci: "Secale cereale", temp: [1, 9, 22, 31], rain: [400, 600, 1000, 2000], ph: [4.5, 5.5, 6, 8.2], killTemp: -1, texture: ["light", "medium", "heavy"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [110, 270] },
  epeautre: { sci: "Triticum spelta", temp: [2, 9, 22, 24], rain: [300, 700, 1000, 1600], ph: [5, 6.5, 8, 8.5], killTemp: null, texture: ["light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [120, 180] },
  lin: { sci: "Linum usitatissimum", temp: [5, 16, 24, 30], rain: [250, 500, 800, 1300], ph: [5.5, 6, 6.5, 7], killTemp: -1, texture: ["medium", "heavy"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [80, 180] },
  sarrasin: { sci: "Fagopyrum esculentum", temp: [7, 17, 27, 40], rain: [400, 700, 1000, 1300], ph: [4.4, 5, 6.5, 7.5], killTemp: null, texture: ["medium", "light"], textureAbs: ["medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [55, 85] },
  lupin: { sci: "Lupinus albus", temp: [6, 18, 24, 32], rain: [360, 400, 1000, 1800], ph: [4.8, 5.5, 6.5, 7.3], killTemp: -3, texture: ["light", "medium"], textureAbs: ["medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [90, 180] },
  prairie_temporaire: { sci: "Lolium perenne (ray-grass anglais, espèce de base des prairies temporaires)", temp: [2, 10, 24, 35], rain: [500, 700, 1750, 2300], ph: [4.5, 5, 7, 8.4], killTemp: 0, texture: ["medium", "heavy"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["poorly", "well", "excessive"], cycleDays: [90, 270] },
  cc_moutarde: { sci: "Sinapis alba", temp: [5, 10, 25, 30], rain: [500, 700, 1100, 1300], ph: [5.5, 6.5, 7.5, 8.5], killTemp: null, texture: ["medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well", "excessive"], cycleDays: [110, 180] },
  cc_avoine: { sci: "Avena sativa", temp: [5, 16, 20, 30], rain: [250, 600, 1000, 1500], ph: [4.5, 5, 6, 7.5], killTemp: -1, texture: ["heavy", "medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [110, 270] },
  cc_seigle: { sci: "Secale cereale", temp: [3, 15, 20, 31], rain: [400, 600, 1000, 2000], ph: [4.5, 5.5, 6, 8.2], killTemp: -1, texture: ["heavy", "medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["poorly", "well", "excessive"], cycleDays: [110, 270] },
  cc_trefle: { sci: "Trifolium incarnatum", temp: [4, 13, 22, 28], rain: [300, 700, 1000, 1500], ph: [4.8, 6, 7, 8.3], killTemp: null, texture: ["heavy", "medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [100, 170] },
  cc_radis: { sci: "Raphanus sativus", temp: [10, 12, 26, 37], rain: [800, 1000, 1500, 2800], ph: [4.3, 6, 7, 8.3], killTemp: null, texture: ["medium", "light"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [50, 80] },
  cc_raygrass: { sci: "Lolium multiflorum", temp: [2, 14, 30, 38], rain: [200, 500, 900, 1800], ph: [4.5, 5, 7.5, 8.2], killTemp: 0, texture: ["medium"], textureAbs: ["heavy", "medium", "light"], drainage: ["well"], drainageAbs: ["poorly", "well"], cycleDays: [90, 270] },
  cc_sarrasin: { sci: "Fagopyrum esculentum", temp: [7, 17, 27, 40], rain: [400, 700, 1000, 1300], ph: [4.4, 5, 6.5, 7.5], killTemp: null, texture: ["medium", "light"], textureAbs: ["medium", "light"], drainage: ["well"], drainageAbs: ["well"], cycleDays: [55, 85] },

};

/** FAO-56, tableau 12 : Kc initial, mi-saison, fin de cycle. */
export const FAO56_KC: Record<string, { ini: number; mid: number; end: number; ref: string }> = {
  ble_tendre: { ini: 0.4, mid: 1.15, end: 0.3, ref: "Winter wheat" },
  ble_dur: { ini: 0.4, mid: 1.15, end: 0.3, ref: "Winter wheat" },
  orge_hiver: { ini: 0.3, mid: 1.15, end: 0.25, ref: "Barley" },
  orge_printemps: { ini: 0.3, mid: 1.15, end: 0.25, ref: "Barley" },
  triticale: { ini: 0.4, mid: 1.15, end: 0.3, ref: "Winter wheat (approché)" },
  mais_grain: { ini: 0.3, mid: 1.2, end: 0.35, ref: "Maize, field (grain)" },
  sorgho: { ini: 0.3, mid: 1.05, end: 0.55, ref: "Sorghum, grain" },
  tournesol: { ini: 0.35, mid: 1.1, end: 0.35, ref: "Sunflower" },
  colza: { ini: 0.35, mid: 1.1, end: 0.35, ref: "Rapeseed, canola" },
  soja: { ini: 0.4, mid: 1.15, end: 0.5, ref: "Soybeans" },
  pois: { ini: 0.5, mid: 1.15, end: 0.3, ref: "Peas, dry/seed" },
  feverole: { ini: 0.5, mid: 1.15, end: 0.3, ref: "Fababean, dry/seed" },
  pois_chiche: { ini: 0.4, mid: 1.0, end: 0.35, ref: "Chick pea" },
  lentille: { ini: 0.4, mid: 1.1, end: 0.3, ref: "Lentil" },
  luzerne: { ini: 0.4, mid: 0.95, end: 0.9, ref: "Alfalfa hay, averaged cutting effects" },
  betterave: { ini: 0.35, mid: 1.2, end: 0.7, ref: "Sugar beet" },
  pomme_de_terre: { ini: 0.5, mid: 1.15, end: 0.75, ref: "Potato" },
  chanvre: { ini: 0.35, mid: 1.1, end: 0.25, ref: "Flax (approché)" },
  vigne: { ini: 0.3, mid: 0.7, end: 0.45, ref: "Grapes, wine" },
  avoine: { ini: 0.3, mid: 1.15, end: 0.25, ref: "Oats" },
  seigle: { ini: 0.4, mid: 1.15, end: 0.3, ref: "Winter wheat (approché)" },
  epeautre: { ini: 0.4, mid: 1.15, end: 0.3, ref: "Winter wheat (approché)" },
  lin: { ini: 0.35, mid: 1.1, end: 0.25, ref: "Flax" },
  sarrasin: { ini: 0.3, mid: 1.0, end: 0.3, ref: "Millet (approché)" },
  lupin: { ini: 0.4, mid: 1.15, end: 0.35, ref: "Beans, dry (approché)" },
  prairie_temporaire: { ini: 0.95, mid: 1.05, end: 1.0, ref: "Rye grass hay, averaged cutting effects" },
};

/** FAO-33, tableau 24 : Ky saisonnier (Ya/Ym = 1 − Ky·(1 − ETa/ETc)). Légumineuses à graines : valeur des pois. */
export const FAO33_KY: Record<string, number> = {
  ble_tendre: 1.05, ble_dur: 1.05, orge_hiver: 1.05, orge_printemps: 1.15, triticale: 1.05,
  mais_grain: 1.25, sorgho: 0.9, tournesol: 0.95, soja: 0.85, pois: 1.15, feverole: 1.15,
  pois_chiche: 1.15, lentille: 1.15, luzerne: 1.1, betterave: 1.0, pomme_de_terre: 1.1, vigne: 0.85,
  avoine: 1.15, seigle: 1.05, epeautre: 1.05, lupin: 1.15,
  // Prairie : pas de Ky propre dans FAO-33, valeur de la luzerne arrondie (fourrage pluriannuel)
  prairie_temporaire: 1.0,
};

/**
 * Calendrier cultural indicatif (mois 1–12). `active` = mois de croissance active,
 * utilisés pour la température EcoCrop (les cultures d'hiver passent l'hiver au repos).
 */
export const CALENDAR: Record<string, { sow: number; harvest: number; active: [number, number] }> = {
  ble_tendre: { sow: 10, harvest: 7, active: [3, 7] },
  ble_dur: { sow: 10, harvest: 7, active: [3, 7] },
  orge_hiver: { sow: 10, harvest: 6, active: [3, 6] },
  orge_printemps: { sow: 3, harvest: 7, active: [4, 7] },
  triticale: { sow: 10, harvest: 7, active: [3, 7] },
  mais_grain: { sow: 4, harvest: 10, active: [5, 9] },
  sorgho: { sow: 5, harvest: 10, active: [5, 9] },
  tournesol: { sow: 4, harvest: 9, active: [5, 8] },
  colza: { sow: 9, harvest: 7, active: [3, 7] },
  soja: { sow: 5, harvest: 9, active: [5, 9] },
  pois: { sow: 3, harvest: 7, active: [4, 7] },
  feverole: { sow: 11, harvest: 7, active: [3, 7] },
  pois_chiche: { sow: 3, harvest: 7, active: [4, 7] },
  lentille: { sow: 3, harvest: 7, active: [4, 7] },
  luzerne: { sow: 3, harvest: 10, active: [4, 9] },
  betterave: { sow: 3, harvest: 10, active: [4, 9] },
  pomme_de_terre: { sow: 4, harvest: 9, active: [5, 8] },
  chanvre: { sow: 4, harvest: 9, active: [5, 8] },
  vigne: { sow: 4, harvest: 10, active: [4, 9] },
  avoine: { sow: 3, harvest: 7, active: [4, 7] },
  seigle: { sow: 10, harvest: 7, active: [3, 6] },
  epeautre: { sow: 10, harvest: 7, active: [3, 7] },
  lin: { sow: 3, harvest: 7, active: [4, 7] },
  sarrasin: { sow: 6, harvest: 9, active: [6, 9] },
  lupin: { sow: 3, harvest: 8, active: [4, 8] },
  prairie_temporaire: { sow: 3, harvest: 10, active: [4, 10] },
};

/** Couverts d'interculture (fiches EcoCrop ci-dessus, préfixe cc_). */
export const CATCH_CROPS: { id: string; label: string; family: "crucifere" | "graminee" | "legumineuse" | "polygonacee"; frostKilled: boolean }[] = [
  { id: "cc_moutarde", label: "Moutarde blanche", family: "crucifere", frostKilled: true },
  { id: "cc_radis", label: "Radis fourrager", family: "crucifere", frostKilled: false },
  { id: "cc_avoine", label: "Avoine", family: "graminee", frostKilled: true },
  { id: "cc_seigle", label: "Seigle", family: "graminee", frostKilled: false },
  { id: "cc_raygrass", label: "Ray-grass italien", family: "graminee", frostKilled: false },
  { id: "cc_trefle", label: "Trèfle incarnat", family: "legumineuse", frostKilled: false },
  { id: "cc_sarrasin", label: "Sarrasin", family: "polygonacee", frostKilled: true },
];
