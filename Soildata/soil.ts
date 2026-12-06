import type { SoilProfile } from "../src/lib/types";
import { fetchJson } from "./http";

/** SoilGrids 2.0 (ISRIC) : prédictions à 250 m. Propriétés de surface sur 0–30 cm, réserve utile sur 0–100 cm. */
export interface SoilGridsResponse {
  properties: {
    layers: {
      name: string;
      unit_measure?: { d_factor?: number | null };
      depths: { label: string; range: { top_depth: number; bottom_depth: number }; values: { mean: number | null } }[];
    }[];
  };
}

const PROPS = ["phh2o", "clay", "sand", "silt", "soc", "nitrogen", "bdod", "cec", "cfvo"] as const;
/** Horizons de surface (moyenne 0–30 cm) et horizons profonds (réserve utile sur 0–100 cm). */
const DEPTHS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm", "60-100cm"];
/** Profondeur des propriétés de surface affichées (cm). */
const SURFACE_CM = 30;
/** Profondeur sur laquelle la réserve utile est calculée (cm) : enracinement supposé, non mesuré. */
export const RU_PROFONDEUR_CM = 100;

/**
 * Facteurs de conversion SoilGrids 2.0 (unité stockée vers unité usuelle), d'après la FAQ ISRIC
 * « SoilGrids 250m 2.0 », tableau des propriétés : https://www.isric.org/explore/soilgrids/faq-soilgrids
 * - phh2o : pH×10 → pH (÷10)
 * - clay, sand, silt : g/kg → % (÷10)
 * - soc : dg/kg → g/kg (÷10)
 * - nitrogen : cg/kg → g/kg (÷100)
 * - bdod : cg/cm³ → kg/dm³ = g/cm³ (÷100)
 * - cec : mmol(c)/kg → cmol(c)/kg (÷10)
 * - cfvo : cm³/dm³ (‰ volumique) → % volumique (÷10)
 * L'API renvoie aussi `unit_measure.d_factor` : il est utilisé en priorité, ce tableau sert de repli s'il manque.
 */
export const SOILGRIDS_D_FACTOR: Record<(typeof PROPS)[number], number> = {
  phh2o: 10,
  clay: 10,
  sand: 10,
  silt: 10,
  soc: 10,
  nitrogen: 100,
  bdod: 100,
  cec: 10,
  cfvo: 10,
};

/** Convertit une valeur brute SoilGrids dans l'unité usuelle (facteur de l'API, sinon facteur documenté). */
export function convertirSoilGrids(name: string, brute: number, dFactorApi?: number | null): number {
  const attendu = SOILGRIDS_D_FACTOR[name as keyof typeof SOILGRIDS_D_FACTOR];
  const f = dFactorApi != null && Number.isFinite(dFactorApi) && dFactorApi > 0 ? dFactorApi : attendu;
  if (!f) throw new Error(`SoilGrids : facteur de conversion inconnu pour ${name}`);
  return brute / f;
}

/**
 * Classe texturale du triangle USDA (12 classes) : SoilGrids fournit argile, limon et sable selon les limites
 * granulométriques USDA (sable 0,05–2 mm, limon 0,002–0,05 mm). Ce n'est pas le triangle GEPPA.
 * Règles : USDA NRCS, Soil Survey Manual (Agriculture Handbook 18, 2017), chap. 3, classes texturales.
 * Les trois fractions sont d'abord ramenées à une somme de 100 (les moyennes SoilGrids ne bouclent pas exactement).
 * Bornes contrôlées contre les définitions USDA des 12 classes reproduites par la règle de Floride 64E-6.016
 * « U.S. Department of Agriculture Soil Textural Classification System » : https://flrules.org/gateway/notice_Files.asp?ID=2556840
 */
export function textureClass(clay: number, sand: number, silt: number): string {
  const total = clay + sand + silt;
  if (!(total > 0)) return "Indéterminée";
  const c = (clay / total) * 100;
  const sa = (sand / total) * 100;
  const si = (silt / total) * 100;
  if (si + 1.5 * c < 15) return "Sable (USDA sand)";
  if (si + 2 * c < 30) return "Sable limoneux (USDA loamy sand)";
  if (c >= 40) {
    if (si >= 40) return "Argile limoneuse (USDA silty clay)";
    if (sa > 45) return "Argile sableuse (USDA sandy clay)";
    return "Argile (USDA clay)";
  }
  if (c >= 35 && sa > 45) return "Argile sableuse (USDA sandy clay)";
  if (c >= 27) {
    if (sa <= 20) return "Limon argilo-limoneux (USDA silty clay loam)";
    if (sa <= 45) return "Limon argileux (USDA clay loam)";
    return "Limon sablo-argileux (USDA sandy clay loam)";
  }
  if (c >= 20 && si < 28 && sa > 45) return "Limon sablo-argileux (USDA sandy clay loam)";
  if (si >= 80 && c < 12) return "Limon fin (USDA silt)";
  if (si >= 50) return "Limon franc fin (USDA silt loam)";
  if (c >= 7 && si >= 28 && sa <= 52) return "Limon franc (USDA loam)";
  return "Limon sableux (USDA sandy loam)";
}

/** Libellé lisible d'une classe de drainage (le code interne, utilisé par le moteur, reste sans accent). */
export function libelleDrainage(code: string | null | undefined): string | null {
  if (code == null) return null;
  const libelles: Record<string, string> = { filtrant: "filtrant", modere: "modéré", hydromorphe: "hydromorphe" };
  return libelles[code] ?? code;
}

/**
 * Eau utile volumique (m³/m³) entre capacité au champ (33 kPa) et point de flétrissement (1500 kPa) :
 * fonctions de pédotransfert de Saxton & Rawls (2006), Soil Sci. Soc. Am. J. 70:1569–1578, tableau 1, éq. 1 et 2.
 * Domaine de validité de l'article : argile ≤ 60 %, matière organique ≤ 8 % (valeurs bornées ici).
 * Sable et argile en fraction décimale, matière organique en % pondéral. Coefficients contrôlés contre
 * l'implémentation USDA-ARS du modèle WEPP (sous-programme saxpar, même référence) :
 * https://infosys.ars.usda.gov/svn/code/weps1/branches/weps.src.wepp/src/lib_wepp/saxpar.for
 */
export function eauUtileSaxtonRawls(sandPct: number, clayPct: number, organicMatterPct: number): number {
  const S = Math.min(100, Math.max(0, sandPct)) / 100;
  const C = Math.min(60, Math.max(0, clayPct)) / 100;
  const OM = Math.min(8, Math.max(0, organicMatterPct));
  const t1500 = -0.024 * S + 0.487 * C + 0.006 * OM + 0.005 * S * OM - 0.013 * C * OM + 0.068 * S * C + 0.031;
  const th1500 = t1500 + (0.14 * t1500 - 0.02);
  const t33 = -0.251 * S + 0.195 * C + 0.011 * OM + 0.006 * S * OM - 0.027 * C * OM + 0.452 * S * C + 0.299;
  const th33 = t33 + (1.283 * t33 * t33 - 0.374 * t33 - 0.015);
  return Math.max(0, th33 - th1500);
}

/**
 * Horizon converti : épaisseur (cm), sable et argile (%), matière organique (%), éléments grossiers (% vol).
 * `hautCm` (profondeur du haut de l'horizon) permet de repérer un horizon manquant au milieu du profil.
 */
export interface HorizonRu {
  epaisseurCm: number;
  sandPct: number;
  clayPct: number;
  organicMatterPct: number;
  coarsePct: number;
  hautCm?: number;
}

/**
 * Eau utile d'une tranche d'horizon (mm) : eau utile × épaisseur × (1 − cailloux). 1 cm de sol à 1 m³/m³ = 10 mm.
 * SoilGrids donne les éléments grossiers en fraction volumique (cfvo) : c'est directement le Rv de Saxton & Rawls
 * (2006), eau utile du sol entier = eau utile de la terre fine × (1 − Rv). Densité supposée normale (pas
 * d'ajustement de compaction : facteur de densité DF = 1 de l'article).
 */
function mmTranche(h: HorizonRu, epaisseurCm: number): number {
  if (!(epaisseurCm > 0)) return 0;
  const cailloux = Math.min(100, Math.max(0, h.coarsePct)) / 100;
  return eauUtileSaxtonRawls(h.sandPct, h.clayPct, h.organicMatterPct) * epaisseurCm * 10 * (1 - cailloux);
}

/**
 * Réserve utile (mm) sur `profondeurCm`. Si les horizons connus n'atteignent pas cette profondeur,
 * le dernier horizon est prolongé ; si un horizon manque au milieu du profil (`hautCm` au-delà de la
 * profondeur déjà couverte), le trou est comblé par l'horizon du dessus. Les deux cas sont signalés par `prolonge`.
 */
export function reserveUtile(horizons: HorizonRu[], profondeurCm = RU_PROFONDEUR_CM): { mm: number; prolonge: boolean } {
  let cumul = 0;
  let mm = 0;
  let prolonge = false;
  let precedent: HorizonRu | undefined;
  for (const h of horizons) {
    if (cumul >= profondeurCm) break;
    const haut = h.hautCm ?? cumul;
    if (haut > cumul) {
      // Trou dans le profil : comblé par l'horizon du dessus (ou par celui-ci s'il est le premier)
      const trou = Math.min(haut, profondeurCm) - cumul;
      mm += mmTranche(precedent ?? h, trou);
      cumul += trou;
      prolonge = true;
      if (cumul >= profondeurCm) break;
    }
    // Un horizon qui chevauche la profondeur déjà couverte n'est compté que pour sa partie plus profonde
    const ep = Math.max(0, Math.min(haut + h.epaisseurCm, profondeurCm) - cumul);
    mm += mmTranche(h, ep);
    cumul += ep;
    precedent = h;
  }
  const dernier = horizons.at(-1);
  if (dernier && cumul < profondeurCm) {
    mm += mmTranche(dernier, profondeurCm - cumul);
    prolonge = true;
  }
  return { mm, prolonge };
}

export interface ExtendedSoilProfile extends SoilProfile {
  coarseFragmentsPct: number | null;
  organicMatterPct: number | null;
  drainageClass: "filtrant" | "modere" | "hydromorphe";
  /** Réserve utile en mm sur `awcDepthCm` (1 m), donc en mm/m pour le moteur. */
  availableWaterCapacityMm: number;
  awcDepthCm?: number;
  /** Méthode de calcul de la réserve utile, à afficher avec la valeur. */
  awcMethod?: string;
  /** Méthode d'estimation du drainage. */
  drainageMethod?: string;
}

/**
 * Budget total de SoilGrids, requête de repli à 300 m comprise. Le profil de parcelle attend exactement
 * ce délai avant de passer aux données de secours : les deux valeurs viennent de cette constante.
 * ISRIC limite à 5 requêtes par minute : une nouvelle tentative après un 429 ne tiendrait pas dans le budget.
 */
export const SOILGRIDS_DELAI_MS = 15000;

async function querySoilGrids(lon: number, lat: number, timeoutMs: number): Promise<SoilGridsResponse> {
  // Résolution SoilGrids = 250 m (~0,0025°) : 3 décimales (~110 m) maximisent le cache et évitent le rate-limit ISRIC (5 req/min).
  const params = new URLSearchParams({ lon: lon.toFixed(3), lat: lat.toFixed(3), value: "mean" });
  PROPS.forEach((p) => params.append("property", p));
  DEPTHS.forEach((d) => params.append("depth", d));
  return fetchJson<SoilGridsResponse>(
    `https://rest.isric.org/soilgrids/v2.0/properties/query?${params}`,
    {
      label: "SoilGrids (ISRIC)",
      timeoutMs,
      retries: 0,
      ttlMs: 1000 * 60 * 60 * 24 * 90,
      valider: (d) => {
        if (!Array.isArray(d?.properties?.layers)) throw new Error("réponse invalide");
      },
    },
  );
}

type Couche = SoilGridsResponse["properties"]["layers"][number];

/** Valeur convertie d'une couche à un horizon donné (null si absente). */
function valeurHorizon(layer: Couche | undefined, label: string): number | null {
  const d = layer?.depths.find((x) => x.label === label);
  if (!layer || d?.values.mean == null) return null;
  return convertirSoilGrids(layer.name, d.values.mean, layer.unit_measure?.d_factor);
}

/** Moyenne pondérée par l'épaisseur, en unité usuelle, sur les horizons compris dans 0–`maxDepth` cm. */
export function extractLayerMean(data: SoilGridsResponse, name: string, maxDepth = SURFACE_CM): number | null {
  const layer = data.properties.layers.find((l) => l.name === name);
  if (!layer) return null;
  let sum = 0;
  let w = 0;
  for (const d of layer.depths) {
    if (d.values.mean == null || d.range.bottom_depth > maxDepth) continue;
    const thick = d.range.bottom_depth - d.range.top_depth;
    sum += convertirSoilGrids(name, d.values.mean, layer.unit_measure?.d_factor) * thick;
    w += thick;
  }
  return w ? sum / w : null;
}

/** Horizons utilisables pour la réserve utile (sable et argile connus), du plus superficiel au plus profond. */
export function horizonsRu(data: SoilGridsResponse): HorizonRu[] {
  const couche = (n: string) => data.properties.layers.find((l) => l.name === n);
  const ref = couche("clay");
  if (!ref) return [];
  return [...ref.depths]
    .sort((a, b) => a.range.top_depth - b.range.top_depth)
    .flatMap((d) => {
      const clay = valeurHorizon(couche("clay"), d.label);
      const sand = valeurHorizon(couche("sand"), d.label);
      if (clay == null || sand == null) return [];
      const soc = valeurHorizon(couche("soc"), d.label);
      return [
        {
          epaisseurCm: d.range.bottom_depth - d.range.top_depth,
          hautCm: d.range.top_depth,
          clayPct: clay,
          sandPct: sand,
          // Carbone organique (g/kg) × 1,724 (facteur de van Bemmelen) ÷ 10 = matière organique (%)
          organicMatterPct: soc == null ? 0 : soc * 0.1724,
          coarsePct: valeurHorizon(couche("cfvo"), d.label) ?? 0,
        },
      ];
    });
}

/**
 * Drainage présumé d'après la seule texture de surface (seuils internes TERRA, non issus d'une norme) :
 * sable ≥ 65 % = filtrant, argile ≥ 40 % = hydromorphe, sinon modéré. SoilGrids ne fournit ni nappe ni
 * hydromorphie observée : c'est une présomption à vérifier sur le terrain.
 */
export function classeDrainage(sand: number, clay: number): ExtendedSoilProfile["drainageClass"] {
  if (sand >= 65) return "filtrant";
  if (clay >= 40) return "hydromorphe";
  return "modere";
}

/** Profil de sol de la parcelle à partir d'une réponse SoilGrids (fonction pure, testée). */
export function profilDepuisSoilGrids(data: SoilGridsResponse): ExtendedSoilProfile | null {
  const get = (name: string) => extractLayerMean(data, name);
  const ph = get("phh2o");
  const clay = get("clay");
  const sand = get("sand");
  const silt = get("silt");
  if (ph == null || clay == null || sand == null || silt == null) return null;
  const socGkg = get("soc");
  const cfvo = get("cfvo");
  const ru = reserveUtile(horizonsRu(data));
  return {
    ph,
    clayPct: clay,
    sandPct: sand,
    siltPct: silt,
    socGkg,
    nitrogenGkg: get("nitrogen"),
    bulkDensity: get("bdod"),
    cec: get("cec") ?? undefined,
    coarseFragmentsPct: cfvo == null ? null : Math.round(cfvo * 10) / 10,
    // Carbone organique (g/kg) × 1,724 (facteur de van Bemmelen) ÷ 10 = matière organique (%)
    organicMatterPct: socGkg == null ? null : Math.round(socGkg * 0.1724 * 100) / 100,
    drainageClass: classeDrainage(sand, clay),
    availableWaterCapacityMm: Math.round(ru.mm),
    awcDepthCm: RU_PROFONDEUR_CM,
    awcMethod:
      `Saxton & Rawls (2006) par horizon SoilGrids sur ${RU_PROFONDEUR_CM} cm supposés (profondeur réelle non mesurée), cailloux déduits` +
      (ru.prolonge ? " ; horizons absents, comblés par l'horizon voisin" : ""),
    drainageMethod: "présumé d'après la texture de surface (sable ≥ 65 % : filtrant ; argile ≥ 40 % : hydromorphe)",
    textureClass: textureClass(clay, sand, silt),
    source: "SoilGrids 2.0 (ISRIC, CC-BY 4.0), moyenne 0–30 cm, résolution 250 m ; texture selon le triangle USDA",
  };
}

export async function fetchSoil(lon: number, lat: number, delaiMs = SOILGRIDS_DELAI_MS): Promise<ExtendedSoilProfile> {
  const echeance = Date.now() + delaiMs;
  const restant = () => {
    const ms = echeance - Date.now();
    if (ms < 500) throw new Error(`SoilGrids (ISRIC) : délai dépassé (${Math.round(delaiMs / 1000)} s)`);
    return ms;
  };
  let profil = profilDepuisSoilGrids(await querySoilGrids(lon, lat, restant()));
  // Repli à ~300 m si le pixel exact tombe sur un masque urbain ou un cours d'eau
  if (!profil) {
    const voisin = profilDepuisSoilGrids(await querySoilGrids(lon + 0.003, lat + 0.002, restant()));
    if (voisin) profil = { ...voisin, source: `${voisin.source} ; pixel voisin à environ 300 m (aucune prédiction sur la parcelle)` };
  }
  if (!profil) {
    throw new Error("SoilGrids : pas de prédiction à cet endroit (zone urbaine, eau ou hors couverture).");
  }
  return profil;
}
