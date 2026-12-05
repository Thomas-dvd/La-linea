import { CROP_BY_ID, CROPS, cropFromRpgCode, type Crop } from "../crops.js";
import { CALENDAR, CATCH_CROPS, ECOCROP, FAO33_KY, FAO56_KC, type EcoCropEntry } from "./faoData.js";
import { normalizeProfile, type ParcelProfile } from "./profile";

/**
 * Programme 2 : lit le profil d'une parcelle (JSON du Programme 1) et produit des recommandations
 * chiffrées et sourcées — adéquation FAO EcoCrop, besoins en eau FAO-56, rotation, actions concrètes,
 * couverts d'interculture. Calcul déterministe et explicable : chaque chiffre renvoie à sa source.
 */

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

export interface FactorResult {
  id: "temperature" | "pluie" | "eau" | "ph" | "texture" | "drainage" | "gel";
  label: string;
  /** 0 = hors limites, 1 = optimal (méthode EcoCrop) */
  score: number;
  detail: string;
}

export interface WaterBalance {
  /** Besoin de la culture ETc = Kc × ET0 sur le cycle (mm) */
  etcMm: number;
  /** Pluie efficace sur le cycle (mm, formule FAO/CROPWAT) */
  effectiveRainMm: number;
  /** Réserve facilement utilisable du sol mobilisée (mm) */
  soilReserveMm: number;
  /** Besoin net d'irrigation en année moyenne (mm) */
  irrigationMm: number;
  /** Mois de plus forte demande */
  peakMonth: string | null;
  monthly: { month: string; kc: number; et0Mm: number; etcMm: number; effRainMm: number; deficitMm: number }[];
}

export interface CropRecommendation {
  cropId: string;
  label: string;
  /** Note globale 0–100 : facteur EcoCrop le plus limitant × adéquation à la rotation */
  score: number;
  verdict: "recommandée" | "possible" | "déconseillée";
  ecocrop: { score: number; limiting: string | null; factors: FactorResult[] } | null;
  water: WaterBalance | null;
  rotation: { factor: number; notes: string[] };
  /** Marge brute de référence nationale (€/ha, hors aides), à remplacer par les chiffres de l'exploitation */
  referenceMarginPerHa: number;
  actions: string[];
  sources: string[];
}

export interface CatchCropAdvice {
  id: string;
  label: string;
  score: number;
  why: string;
}

/* --- Données climatiques dérivées ---------------------------------------- */

function monthlyEt0(p: ParcelProfile): number[] | null {
  const given = p.climate.evapotranspiration.monthly_et0_mm;
  if (given?.length === 12) return given;
  const annual = p.climate.evapotranspiration.annual_etp_mm;
  const t = p.climate.temperatures.monthly_mean_c;
  if (annual == null || t.length !== 12) return null;
  // Répartition au prorata température × durée du jour (principe de Thornthwaite) ; écart moyen
  // d'environ 8 mm/mois avec l'ET0 Penman-Monteith mensuelle sur une station de Beauce.
  const lat = (p.parcel.lat * Math.PI) / 180;
  const midDoy = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  const dayLength = (doy: number) => {
    const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
    return (24 / Math.PI) * Math.acos(clamp(-Math.tan(lat) * Math.tan(decl), -1, 1));
  };
  const w = t.map((x, i) => Math.max(0.5, x ?? 0.5) * dayLength(midDoy[i]));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => (annual * x) / sum);
}

/** Mois (0–11) du cycle, du semis à la récolte inclus, en traversant l'hiver si besoin. */
function cycleMonths(sow: number, harvest: number): number[] {
  const out: number[] = [];
  for (let m = sow - 1; ; m = (m + 1) % 12) {
    out.push(m);
    if (m === harvest - 1 || out.length > 12) break;
  }
  return out;
}

function monthsBetween([a, b]: [number, number]): number[] {
  return cycleMonths(a, b);
}

/** Pluie efficace mensuelle, méthode USDA Soil Conservation Service (méthode par défaut de FAO CROPWAT). */
function effectiveRain(p: number): number {
  return p <= 250 ? (p * (125 - 0.2 * p)) / 125 : 125 + 0.1 * p;
}

/** Courbe de Kc FAO-56 : ini (15 % du cycle), développement (25 %), mi-saison (35 %), arrière-saison (25 %). */
function kcAt(frac: number, kc: { ini: number; mid: number; end: number }): number {
  if (frac <= 0.15) return kc.ini;
  if (frac <= 0.4) return kc.ini + ((frac - 0.15) / 0.25) * (kc.mid - kc.ini);
  if (frac <= 0.75) return kc.mid;
  return kc.mid + ((frac - 0.75) / 0.25) * (kc.end - kc.mid);
}

/* --- FAO-56 : bilan hydrique ---------------------------------------------- */

export function waterBalance(profile: ParcelProfile, cropId: string): WaterBalance | null {
  const p = normalizeProfile(profile);
  const kc = FAO56_KC[cropId];
  const cal = CALENDAR[cropId];
  const et0 = monthlyEt0(p);
  const rain = p.climate.precipitation.monthly_mm;
  if (!kc || !cal || !et0 || rain.length !== 12) return null;
  const months = cycleMonths(cal.sow, cal.harvest);
  const monthly = months.map((m, i) => {
    const k = kcAt((i + 0.5) / months.length, kc);
    const etc = k * et0[m];
    const eff = effectiveRain(rain[m]);
    return { month: MONTHS[m], kc: round(k, 2), et0Mm: round(et0[m]), etcMm: round(etc), effRainMm: round(eff), deficitMm: round(Math.max(0, etc - eff)) };
  });
  const etcMm = monthly.reduce((s, x) => s + x.etcMm, 0);
  const effectiveRainMm = monthly.reduce((s, x) => s + x.effRainMm, 0);
  const deficit = monthly.reduce((s, x) => s + x.deficitMm, 0);
  // Réserve facilement utilisable : p = 0,5 de la réserve utile (FAO-56, tableau 22, ordre de grandeur)
  const awc = p.soil.drainage?.available_water_capacity_mm ?? null;
  const soilReserveMm = awc != null ? Math.min(deficit, 0.5 * awc) : 0;
  const peak = monthly.reduce((a, b) => (b.deficitMm > a.deficitMm ? b : a), monthly[0]);
  return {
    etcMm: round(etcMm),
    effectiveRainMm: round(effectiveRainMm),
    soilReserveMm: round(soilReserveMm),
    irrigationMm: round(Math.max(0, deficit - soilReserveMm)),
    peakMonth: peak && peak.deficitMm > 0 ? peak.month : null,
    monthly,
  };
}

/* --- FAO EcoCrop : adéquation --------------------------------------------- */

/** Fonction trapèze EcoCrop : 0 hors [min, max], 1 dans [optMin, optMax], linéaire entre les deux. */
function trapezoid(x: number, [min, oMin, oMax, max]: [number, number, number, number]): number {
  if (x <= min || x >= max) return 0;
  if (x < oMin) return (x - min) / (oMin - min);
  if (x > oMax) return (max - x) / (max - oMax);
  return 1;
}

function textureCategory(p: ParcelProfile): "heavy" | "medium" | "light" | null {
  const { clay_pct: c, sand_pct: s } = p.soil.texture;
  if (c == null || s == null) return null;
  if (c >= 40) return "heavy";
  if (s >= 65) return "light";
  return "medium";
}
const TEXTURE_FR = { heavy: "lourd (argileux)", medium: "moyen", light: "léger (sableux)" } as const;

function evaluateEcoCrop(p: ParcelProfile, cropId: string, eco: EcoCropEntry, irrigated: boolean, frostSensitive: boolean, water: WaterBalance | null) {
  const factors: FactorResult[] = [];
  const cal = CALENDAR[cropId];
  const t = p.climate.temperatures.monthly_mean_c;

  if (cal && t.length === 12) {
    const act = monthsBetween(cal.active).map((m) => t[m]).filter((x): x is number => x != null);
    if (act.length) {
      const mean = act.reduce((a, b) => a + b, 0) / act.length;
      const s = trapezoid(mean, eco.temp);
      factors.push({
        id: "temperature", label: "Température", score: round(s, 2),
        detail: `${round(mean, 1)} °C en moyenne de ${MONTHS[cal.active[0] - 1]} à ${MONTHS[cal.active[1] - 1]} ; optimum FAO ${eco.temp[1]}–${eco.temp[2]} °C (limites ${eco.temp[0]}–${eco.temp[3]} °C)`,
      });
    }
  }

  // EcoCrop exprime les besoins en pluie annuelle ; la répartition dans le cycle est traitée par le bilan FAO-56.
  const annual = p.climate.precipitation.annual_mm ?? (p.climate.precipitation.monthly_mm.length === 12 ? p.climate.precipitation.monthly_mm.reduce((a, b) => a + b, 0) : null);
  if (annual != null) {
    // Entre les limites absolues, l'effet de la pluie est chiffré par le bilan FAO-56 / FAO-33 (facteur « eau »).
    const out = annual <= eco.rain[0] ? !irrigated : annual >= eco.rain[3];
    factors.push({
      id: "pluie", label: "Pluviométrie", score: out ? 0.2 : 1,
      detail: `${round(annual)} mm/an ; limites FAO ${eco.rain[0]}–${eco.rain[3]} mm (optimum ${eco.rain[1]}–${eco.rain[2]} mm)`,
    });
  }

  if (p.soil.ph != null) {
    factors.push({
      id: "ph", label: "pH", score: round(trapezoid(p.soil.ph, eco.ph), 2),
      detail: `pH ${p.soil.ph} ; optimum FAO ${eco.ph[1]}–${eco.ph[2]} (limites ${eco.ph[0]}–${eco.ph[3]})`,
    });
  }

  const tex = textureCategory(p);
  if (tex && eco.textureAbs.length) {
    const wide = eco.textureAbs.includes("wide");
    const s = eco.texture.includes(tex) ? 1 : wide || eco.textureAbs.includes(tex) ? 0.7 : 0.3;
    factors.push({ id: "texture", label: "Texture", score: s, detail: `Sol ${TEXTURE_FR[tex]} ; texture optimale FAO : ${eco.texture.map((x) => TEXTURE_FR[x as keyof typeof TEXTURE_FR] ?? x).join(", ") || "non renseignée"}` });
  }

  const hydro = p.soil.drainage?.hydromorphic;
  if (hydro != null && eco.drainageAbs.length) {
    const s = !hydro ? 1 : eco.drainageAbs.includes("poorly") ? 0.7 : 0.4;
    factors.push({ id: "drainage", label: "Drainage", score: s, detail: hydro ? `Sol à engorgement probable ; ${eco.drainageAbs.includes("poorly") ? "culture tolérante (FAO)" : "culture exigeant un sol bien drainé (FAO)"}` : "Sol bien drainé" });
  }

  // Gel létal : seulement pour les cultures semées au printemps (les fiches EcoCrop ne décrivent pas l'endurcissement hivernal)
  const lastFrost = p.climate.frost.last_spring_frost_mm_dd;
  if (cal && frostSensitive && cal.sow >= 3 && cal.sow <= 6 && lastFrost) {
    const frostMonth = Number(lastFrost.slice(0, 2));
    const s = frostMonth > cal.sow ? 0.6 : frostMonth === cal.sow ? 0.9 : 1;
    factors.push({ id: "gel", label: "Gel au semis", score: s, detail: `Dernière gelée médiane le ${lastFrost.slice(3)}/${lastFrost.slice(0, 2)} ; culture tuée vers ${eco.killTemp} °C` });
  }

  // Alimentation en eau : réponse du rendement au déficit, FAO-33 (Ya/Ym = 1 − Ky·(1 − ETa/ETc))
  const ky = FAO33_KY[cropId];
  if (water && ky && water.etcMm > 0) {
    const short = irrigated ? 0 : water.irrigationMm / water.etcMm;
    const s = clamp(1 - ky * short);
    factors.push({
      id: "eau", label: "Alimentation en eau", score: round(s, 2),
      detail: irrigated
        ? `Besoin ${water.etcMm} mm couvert par la pluie, la réserve du sol et l'irrigation (${water.irrigationMm} mm)`
        : `Déficit ${water.irrigationMm} mm sur ${water.etcMm} mm de besoin (FAO-56) ; perte de rendement estimée ${Math.round((1 - s) * 100)} % (Ky ${ky}, FAO-33)`,
    });
  }

  const min = factors.length ? factors.reduce((a, b) => (b.score < a.score ? b : a)) : null;
  return { score: min ? Math.round(min.score * 100) : 0, limiting: min && min.score < 1 ? min.label : null, factors };
}

/* --- Rotation -------------------------------------------------------------- */

/** Cultures de rupture : coupent le cycle des maladies et adventices des céréales à paille. */
const BREAK_FAMILIES = new Set<Crop["family"]>(["oleagineux", "legumineuse", "racine", "fourrage"]);

function rotationFit(p: ParcelProfile, crop: Crop) {
  const notes: string[] = [];
  let factor = 1;
  const hist = p.history.rotation_history
    .slice()
    .sort((a, b) => b.year - a.year)
    .map((h) => ({ year: h.year, crop: cropFromRpgCode(h.code_cultu) }));
  const prev = hist[0]?.crop;
  const nextYear = hist.length ? hist[0].year + 1 : null;
  // Délai de retour : année de la dernière présence de la culture sur la parcelle
  const last = hist.find((h) => h.crop?.id === crop.id);
  const gap = last && nextYear != null ? nextYear - last.year : null;
  if (gap != null && crop.returnYears > 1 && gap < crop.returnYears) {
    factor *= 0.5 + (0.4 * (gap - 1)) / (crop.returnYears - 1);
    notes.push(
      gap === 1
        ? `Même culture que l'an dernier : délai de retour conseillé ${crop.returnYears} ans`
        : `Retour après ${gap} ans seulement : délai conseillé ${crop.returnYears} ans (maladies et ravageurs spécifiques)`,
    );
  } else if (gap === 1) {
    factor *= 0.85;
    notes.push("Monoculture : pression maladies et adventices accrue");
  }
  if (prev && prev.id !== crop.id) {
    if (prev.family === crop.family && crop.family !== "association") {
      factor *= 0.85;
      notes.push(`Même famille que le précédent (${prev.label}) : rupture de cycle limitée`);
    }
    if (prev.nFixing && !crop.nFixing) {
      factor *= 1.05;
      notes.push(`Précédent légumineuse (${prev.label}) : arrière-effet azote favorable`);
    } else if (BREAK_FAMILIES.has(prev.family) && crop.family === "cereale_hiver") {
      factor *= 1.05;
      notes.push(`Précédent ${prev.label} : tête de rotation, coupe le cycle des maladies des céréales`);
    }
  }
  const legumes = hist.filter((h) => h.crop && ["pois", "feverole", "lentille", "pois_chiche", "lupin"].includes(h.crop.id)).length;
  if (["pois", "lentille"].includes(crop.id) && legumes >= 1) {
    factor *= 0.8;
    notes.push("Légumineuse récente : risque Aphanomyces, allonger le retour des pois/lentilles");
  }
  return { factor: clamp(factor, 0, 1.05), notes };
}

/* --- Recommandations ------------------------------------------------------ */

/**
 * Cultures dont la collecte n'existe pas partout (moins de 1 % de la sole nationale, débouché sous
 * contrat) : à aptitude égale, elles passent après les cultures à collecte généralisée.
 */
const MARKET_CONTRACT_FACTOR = 0.85;

function actionsFor(p: ParcelProfile, crop: Crop, eco: ReturnType<typeof evaluateEcoCrop> | null, water: WaterBalance | null, irrigable: boolean): string[] {
  const out: string[] = [];
  const ecoRef = ECOCROP[crop.id];
  if (ecoRef && p.soil.ph != null) {
    if (p.soil.ph < ecoRef.ph[1]) out.push(`Chauler pour remonter le pH de ${p.soil.ph} vers ${ecoRef.ph[1]} (optimum FAO) ; dose à caler sur une analyse de terre`);
    else if (p.soil.ph > ecoRef.ph[2] + 0.5) out.push(`Sol basique (pH ${p.soil.ph}) : surveiller les carences induites (fer, manganèse, phosphore)`);
  }
  if (water && water.irrigationMm > 25) {
    out.push(
      irrigable
        ? `Prévoir ${water.irrigationMm} mm d'irrigation en année moyenne (${water.irrigationMm * 10} m³/ha), pic en ${water.peakMonth}`
        : `Sans irrigation, déficit de ${water.irrigationMm} mm en année moyenne (pic en ${water.peakMonth}) : variété précoce, densité réduite, ou culture moins exigeante`,
    );
  }
  const cal = CALENDAR[crop.id];
  const lf = p.climate.frost.last_spring_frost_mm_dd;
  if (cal && lf && cal.sow >= 3 && cal.sow <= 6 && crop.req.springFrostSensitive) {
    out.push(`Semer après la dernière gelée médiane (${lf.slice(3)}/${lf.slice(0, 2)}) et dans un sol réchauffé`);
  }
  if (eco?.factors.some((f) => f.id === "drainage" && f.score < 1)) out.push("Sol engorgé l'hiver : drainage, semis sur sol ressuyé, éviter le tassement");
  const slope = p.relief_and_environment?.slope_pct;
  if (slope != null && slope > crop.req.slopeMax) out.push(`Pente ${slope} % : semis en travers de la pente, couvert d'interculture, bandes enherbées`);
  if (eco?.limiting === "Température") out.push("Température hors optimum FAO : privilégier une variété adaptée (précocité) ou une autre culture");
  return out;
}

export interface RecommendOptions {
  irrigable?: boolean;
  /** Restreindre à certaines cultures (ids TERRA) */
  cropIds?: string[];
  limit?: number;
}

export function evaluateCrop(profile: ParcelProfile, cropId: string, irrigable = false): CropRecommendation | null {
  const p = normalizeProfile(profile);
  const crop = CROP_BY_ID[cropId];
  if (!crop || crop.components) return null;
  const ecoRef = ECOCROP[cropId];
  const water = waterBalance(p, cropId);
  const irrigated = irrigable && !!crop.econ.irrigationMm;
  const eco = ecoRef ? evaluateEcoCrop(p, cropId, ecoRef, irrigated, crop.req.springFrostSensitive, water) : null;
  const rotation = rotationFit(p, crop);
  const base = eco ? eco.score : 60; // sans fiche FAO : neutre, l'évaluation détaillée reste celle du diagnostic
  // Filière de niche : la culture n'a de sens qu'avec un débouché sécurisé (contrat, collecte locale)
  const market = crop.market === "contrat" ? MARKET_CONTRACT_FACTOR : 1;
  const score = Math.round(clamp((base / 100) * rotation.factor * market) * 100);
  const yieldT = irrigated ? crop.econ.irrigatedYieldTPerHa ?? crop.econ.yieldTPerHa : crop.econ.yieldTPerHa;
  return {
    cropId,
    label: crop.label,
    score,
    verdict: score >= 70 ? "recommandée" : score >= 40 ? "possible" : "déconseillée",
    ecocrop: eco,
    water,
    rotation,
    referenceMarginPerHa: Math.round(yieldT * crop.econ.pricePerT - crop.econ.variableCostPerHa),
    actions: [
      ...actionsFor(p, crop, eco, water, irrigable),
      ...(market < 1 ? ["Filière de niche : sécuriser le débouché (contrat, organisme collecteur) avant de semer"] : []),
    ],
    sources: [
      ecoRef ? `FAO EcoCrop (${ecoRef.sci})` : "Pas de fiche FAO EcoCrop : référentiel TERRA",
      FAO56_KC[cropId] ? `FAO-56 tableau 12 (${FAO56_KC[cropId].ref})` : "",
      FAO33_KY[cropId] ? `FAO-33 réponse du rendement à l'eau (Ky ${FAO33_KY[cropId]})` : "",
      "Références économiques nationales TERRA (Agreste, FranceAgriMer, instituts techniques)",
    ].filter(Boolean),
  };
}

/** Classement des cultures pour une parcelle, de la plus adaptée à la moins adaptée. */
export function recommendCrops(p: ParcelProfile, opts: RecommendOptions = {}): CropRecommendation[] {
  const ids = opts.cropIds ?? CROPS.filter((c) => !c.components && c.id !== "jachere_mellifere").map((c) => c.id);
  return ids
    .map((id) => evaluateCrop(p, id, opts.irrigable))
    .filter((r): r is CropRecommendation => !!r)
    .sort((a, b) => b.score - a.score || b.referenceMarginPerHa - a.referenceMarginPerHa)
    .slice(0, opts.limit ?? 50);
}

/**
 * Couverts d'interculture entre la récolte du précédent et le semis de la culture suivante,
 * évalués sur la pluie et la température d'automne (EcoCrop) et sur les règles de rotation.
 */
export function recommendCatchCrops(p: ParcelProfile, nextCropId?: string): CatchCropAdvice[] {
  const t = p.climate.temperatures.monthly_mean_c;
  const rain = p.climate.precipitation.monthly_mm;
  const autumn = [7, 8, 9, 10]; // août → novembre
  const tMean = t.length === 12 ? autumn.map((m) => t[m] ?? 0).reduce((a, b) => a + b, 0) / autumn.length : null;
  const rainAut = rain.length === 12 ? autumn.reduce((s, m) => s + rain[m], 0) : null;
  const next = nextCropId ? CROP_BY_ID[nextCropId] : undefined;
  return CATCH_CROPS.map((cc) => {
    const eco = ECOCROP[cc.id];
    const why: string[] = [];
    let s = 1;
    if (eco && p.soil.ph != null) {
      const f = trapezoid(p.soil.ph, eco.ph);
      if (f < 1) why.push(`pH ${p.soil.ph} hors optimum (${eco.ph[1]}–${eco.ph[2]})`);
      s = Math.min(s, f);
    }
    if (eco && tMean != null) {
      // Les couverts poussent hors optimum en fin d'automne : on ne pénalise que sous la limite basse
      const f = tMean <= eco.temp[0] ? 0.3 : 1;
      if (f < 1) why.push(`automne trop froid (${round(tMean, 1)} °C)`);
      s = Math.min(s, f);
    }
    if (rainAut != null && rainAut < 150 && cc.id !== "cc_sarrasin") {
      s *= 0.8;
      why.push(`automne sec (${round(rainAut)} mm d'août à novembre) : levée aléatoire`);
    }
    if (next?.id === "colza" && cc.family === "crucifere") {
      s *= 0.3;
      why.push("crucifère avant colza : risque hernie et altises");
    }
    if (next?.nFixing && cc.family === "legumineuse") {
      s *= 0.5;
      why.push("légumineuse avant légumineuse : maladies racinaires");
    }
    if (next && !next.nFixing && cc.family === "legumineuse") why.push("fournit de l'azote à la culture suivante");
    if (cc.family === "crucifere" && !(next?.id === "colza")) why.push("piège à nitrates efficace, structure le sol");
    if (next && (next.season === "printemps" || next.season === "ete") && cc.frostKilled) why.push("détruit par le gel avant le semis de printemps");
    if (cc.family === "graminee" && next?.family === "cereale_hiver") {
      s *= 0.7;
      why.push("graminée avant céréale : relais de maladies (piétin)");
    }
    return { id: cc.id, label: cc.label, score: Math.round(clamp(s) * 100), why: why.join(" ; ") };
  }).sort((a, b) => b.score - a.score);
}
