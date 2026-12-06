import {
  computeWaterBalance,
  estimateAssociationEconomics,
  PLANTS,
  type AssociationRecommendation,
  type ParcelProfile,
  type PlantSpec,
} from "../../Recommendation";
import { computeAides } from "./aides";
import { estCouvert } from "./implantation";
import { planSpec } from "./plan3d";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/* ------------------------------------------------------------------ */
/* Économie                                                            */
/* ------------------------------------------------------------------ */

export interface Hypotheses {
  /** Bénéfice net actuel (€/ha) */
  profitHa: number;
  /** Engrais (€/ha) */
  engraisHa: number;
  /** Phytos (€/ha) */
  phytosHa: number;
}

/** Mêmes repères par défaut que le comparatif. */
export const HYPOTHESES_DEFAUT: Hypotheses = { profitHa: 450, engraisHa: 180, phytosHa: 140 };

/** Dose d'azote minéral de référence sur une grande culture (kg N/ha). */
export const AZOTE_REF_KG_HA = 160;
/**
 * Émissions évitées par kg d'azote minéral non apporté (kg CO₂e) : N₂O émis au champ seulement, méthode
 * GIEC 2019 (direct 1 %, indirect par volatilisation et lessivage, PRG 273 de l'AR6). La fabrication de
 * l'engrais n'est pas comptée : la valeur est prudente.
 */
export const CO2E_PAR_KG_N = 5.9;
const SURCOUT_SEMENCES_TRI_HA = 45;

export interface Economie {
  lerMoyen: number;
  margeActuelleHa: number;
  margeMixteHa: number;
  gainHa: number;
  engraisEconomiseHa: number;
  phytosEconomiseHa: number;
  tauxAzote: number;
  tauxPhytos: number;
  azoteEviteKgHa: number;
  co2eEviteKgHa: number;
  /** Rendement total estimé de l'association (q/ha), quand le profil est connu */
  rendementQha: number | null;
  /** Zone Agreste utilisée pour les rendements */
  zone: string | null;
}

/**
 * Bilan économique d'une association, aligné sur le comparatif :
 * - avec le profil de la parcelle : marge brute du module Recommendation (rendements Agreste,
 *   bilan hydrique FAO-33, cours FranceAgriMer), comparée à la marge actuelle saisie ;
 * - sans profil : gain de productivité (LER) + économies d'intrants − surcoût semences et tri.
 */
export function economie(
  assoc: AssociationRecommendation,
  h: Hypotheses = HYPOTHESES_DEFAUT,
  profile: ParcelProfile | null = null,
): Economie {
  const lerMoyen = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;

  // Couvert sans profil : il ne se récolte pas, il coûte ses semences (forfait), sans gain de rendement
  if (!profile && estCouvert(assoc)) {
    return {
      lerMoyen,
      margeActuelleHa: h.profitHa,
      margeMixteHa: h.profitHa - SURCOUT_SEMENCES_TRI_HA,
      gainHa: -SURCOUT_SEMENCES_TRI_HA,
      engraisEconomiseHa: 0,
      phytosEconomiseHa: 0,
      tauxAzote: 0,
      tauxPhytos: 0,
      azoteEviteKgHa: 0,
      co2eEviteKgHa: 0,
      rendementQha: null,
      zone: null,
    };
  }

  if (profile) {
    const econ = estimateAssociationEconomics(assoc, profile, 1);
    if (estCouvert(assoc)) {
      // Couvert non récolté, semé en interculture : la culture principale reste, le couvert coûte ses semences
      const semences = Math.round(econ.costs.seedsEurHa);
      return {
        lerMoyen,
        margeActuelleHa: h.profitHa,
        margeMixteHa: h.profitHa - semences,
        gainHa: -semences,
        engraisEconomiseHa: 0,
        phytosEconomiseHa: 0,
        tauxAzote: 0,
        tauxPhytos: 0,
        azoteEviteKgHa: 0,
        co2eEviteKgHa: 0,
        rendementQha: null,
        zone: econ.agresteZone,
      };
    }
    const tauxAzote = econ.nSavingRatePct / 100;
    const azoteEviteKgHa = Math.round(AZOTE_REF_KG_HA * tauxAzote);
    return {
      lerMoyen,
      margeActuelleHa: h.profitHa,
      margeMixteHa: Math.round(econ.grossMarginEurHa),
      gainHa: Math.round(econ.grossMarginEurHa - h.profitHa),
      // économies par rapport à la culture principale seule, telle que le moteur la chiffre
      engraisEconomiseHa: Math.round(econ.pureBaselineCosts.fertilizerEurHa - econ.costs.fertilizerEurHa),
      phytosEconomiseHa: Math.round(econ.pureBaselineCosts.phytoEurHa - econ.costs.phytoEurHa),
      tauxAzote,
      tauxPhytos: econ.pSavingRatePct / 100,
      azoteEviteKgHa,
      co2eEviteKgHa: Math.round(azoteEviteKgHa * CO2E_PAR_KG_N),
      rendementQha: econ.totalYieldQha,
      zone: econ.agresteZone,
    };
  }

  const gainLer = Math.max(0, lerMoyen - 1);
  const tauxAzote = Math.min(0.65, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.6);
  const tauxPhytos = Math.min(0.55, (assoc.synergy_breakdown.pest_protection / 100) * 0.5);
  const engraisEconomiseHa = Math.round(h.engraisHa * tauxAzote);
  const phytosEconomiseHa = Math.round(h.phytosHa * tauxPhytos);
  const gainRendementHa = Math.round(h.profitHa * gainLer * 0.7);
  const margeMixteHa = Math.max(
    0,
    Math.round(h.profitHa + gainRendementHa + engraisEconomiseHa + phytosEconomiseHa - SURCOUT_SEMENCES_TRI_HA),
  );
  const azoteEviteKgHa = Math.round(AZOTE_REF_KG_HA * tauxAzote);
  return {
    lerMoyen,
    margeActuelleHa: h.profitHa,
    margeMixteHa,
    gainHa: margeMixteHa - h.profitHa,
    engraisEconomiseHa,
    phytosEconomiseHa,
    tauxAzote,
    tauxPhytos,
    azoteEviteKgHa,
    co2eEviteKgHa: Math.round(azoteEviteKgHa * CO2E_PAR_KG_N),
    rendementQha: null,
    zone: null,
  };
}

/**
 * Aides couplées possibles pour la culture mixte, en €/an pour la parcelle. Elles restent sous conditions
 * (composition des semences, élevage pour les fourragères) : jamais un montant acquis.
 */
export function aidesCulturesMixtes(assoc: AssociationRecommendation, parcelHa: number, terresArablesHa?: number) {
  const res = computeAides(assoc, parcelHa, { terresArablesHa });
  const couplees = res.aides.filter((a) => a.id.startsWith("couple-") && a.eligibilite !== "non" && a.estimationEur);
  return {
    /** Raison de l'exclusion des aides couplées, s'il y a des légumineuses mais aucune aide possible */
    exclusion: couplees.length ? null : (res.aides.find((a) => a.id.startsWith("couple-") && a.eligibilite === "non")?.pourquoi ?? null),
    eur: couplees.reduce((s, a) => s + (a.estimationEur ?? 0), 0),
    titres: couplees.map((a) => a.titre),
    points: res.ecoRegime.points,
    code: res.codeTelepac?.code ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Résilience : simulateur d'année                                     */
/* ------------------------------------------------------------------ */

export type Annee = "normale" | "seche" | "tres_seche";

export const ANNEES: { id: Annee; label: string; detail: string; pluie: number; et0: number }[] = [
  { id: "normale", label: "Année normale", detail: "Pluies et chaleur moyennes de la parcelle", pluie: 1, et0: 1 },
  { id: "seche", label: "Année sèche", detail: "−30 % de pluie, +10 % d'évaporation", pluie: 0.7, et0: 1.1 },
  { id: "tres_seche", label: "Année très sèche", detail: "−50 % de pluie, +20 % d'évaporation (type 2022)", pluie: 0.5, et0: 1.2 },
];

function profilAnnee(profile: ParcelProfile, pluie: number, et0: number): ParcelProfile {
  const evap = profile.climate.evapotranspiration as typeof profile.climate.evapotranspiration & {
    monthly_et0_mm?: number[];
  };
  return {
    ...profile,
    climate: {
      ...profile.climate,
      precipitation: {
        ...profile.climate.precipitation,
        monthly_mm: profile.climate.precipitation.monthly_mm.map((r) => r * pluie),
      },
      evapotranspiration: {
        ...evap,
        annual_etp_mm: evap.annual_etp_mm != null ? evap.annual_etp_mm * et0 : null,
        ...(evap.monthly_et0_mm ? { monthly_et0_mm: evap.monthly_et0_mm.map((v) => v * et0) } : {}),
      },
    },
  };
}

export interface ResultatAnnee {
  annee: Annee;
  /** Rendement relatif de la monoculture (100 = monoculture en année normale) */
  mono: number;
  /** Rendement relatif de l'association, même base */
  mixte: number;
  /** Maintien du rendement par espèce (%) */
  especes: { id: string; nom: string; maintien: number }[];
}

export interface Resilience {
  reference: { id: string; nom: string };
  annees: ResultatAnnee[];
}

/**
 * Rendement de la monoculture (espèce principale seule) et de l'association selon l'année.
 * Bilan hydrique FAO-56 / FAO-33 du module Recommendation, sur un climat modifié.
 * Chaque espèce est rapportée à son propre rendement en année normale. Dans l'association, les espèces
 * qui tiennent le mieux occupent la place laissée par les autres : la moyenne est pondérée par le
 * maintien de chaque espèce (compensation). Base 100 = monoculture en année normale.
 */
export function resilience(profile: ParcelProfile, assoc: AssociationRecommendation): Resilience | null {
  const plants = assoc.species.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
  if (!plants.length) return null;
  const ref = plants[0];
  const lerMoyen = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;

  const maintien = (p: PlantSpec, prof: ParcelProfile) => computeWaterBalance(prof, p)?.yield_retention_pct ?? null;
  const normales = plants.map((p) => maintien(p, profile));
  if (normales[0] == null || normales.some((n) => n == null || n <= 0)) return null;

  const annees = ANNEES.map((a) => {
    const prof = profilAnnee(profile, a.pluie, a.et0);
    const especes = plants.map((p, i) => {
      const m = maintien(p, prof) ?? (normales[i] as number);
      return { id: p.id, nom: p.common_name, maintien: Math.round((m / (normales[i] as number)) * 100) };
    });
    const r = especes.map((e) => e.maintien / 100);
    const somme = r.reduce((s, x) => s + x, 0);
    const compense = somme > 0 ? r.reduce((s, x) => s + x * x, 0) / somme : 0;
    return {
      annee: a.id,
      mono: Math.round(clamp(r[0], 0, 2) * 100),
      mixte: Math.round(clamp(lerMoyen * compense, 0, 3) * 100),
      especes,
    };
  });
  return { reference: { id: ref.id, nom: ref.common_name }, annees };
}

/* ------------------------------------------------------------------ */
/* Aide à la décision                                                  */
/* ------------------------------------------------------------------ */

export type Verdict = "recommande" | "tester" | "deconseille";

export interface Decision {
  verdict: Verdict;
  titre: string;
  phrase: string;
  pour: string[];
  vigilance: string[];
  questions: { question: string; aide: string }[];
}

export function decision(
  assoc: AssociationRecommendation,
  eco: Economie,
  res: Resilience | null,
  parcelHa: number,
): Decision {
  if (!Number.isFinite(parcelHa) || parcelHa < 0) parcelHa = 0;
  const plants = assoc.species.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
  const couvert = estCouvert(assoc);
  const seche = res?.annees.find((a) => a.annee === "tres_seche");
  const ecartSec = seche ? seche.mixte - seche.mono : 0;

  const pour: string[] = [];
  if (eco.gainHa > 0) pour.push(`Marge estimée en hausse de ${Math.round(eco.gainHa)} €/ha, soit ${Math.round(eco.gainHa * parcelHa).toLocaleString("fr-FR")} €/an sur la parcelle.`);
  if (eco.azoteEviteKgHa >= 10)
    pour.push(`${eco.azoteEviteKgHa} kg d'azote minéral en moins par hectare, soit environ ${eco.co2eEviteKgHa} kg CO₂e évités par hectare.`);
  if (seche && ecartSec > 0)
    pour.push(`En année très sèche, l'association garde ${seche.mixte} % du rendement de référence contre ${seche.mono} % pour ${res!.reference.nom.toLowerCase()} seul.`);
  if (assoc.synergy_breakdown.pest_protection >= 50 && eco.tauxPhytos > 0)
    pour.push(`Effet barrière contre ravageurs et maladies : ${Math.round(eco.tauxPhytos * 100)} % de traitements en moins estimés.`);
  if (couvert) {
    pour.push("Couvert fleuri utile aux pollinisateurs, qui protège le sol entre deux cultures.");
    if (plants.some((p) => p.nitrogen_fixer)) pour.push("La légumineuse du couvert laisse de l'azote à la culture suivante.");
  }
  for (const r of assoc.reasons.slice(0, 2)) if (pour.length < 5) pour.push(r);

  const vigilance: string[] = [...new Set(assoc.warnings)].slice(0, 3);
  // Bandes alternées : chaque bande se sème et se récolte à part, sans tri
  const spec = planSpec({ kind: "mixte", score: assoc.score, item: assoc });
  const maraichage = plants.some((p) => ["legume_fruit", "legume_racine", "legume_feuille", "aromatique"].includes(p.category));
  const bandes = !couvert && !maraichage && spec.members.length > 1 && spec.members.some((m) => m.defaultWidthM > 0);
  const recolteSeparee = !couvert && !bandes && plants.length > 1 && plants.some((p) => p.category === "legumineuse");
  if (recolteSeparee) vigilance.push("Récolte en mélange : prévoir un tri des graines (trieur de la ferme, de la CUMA ou de la coopérative).");
  const maturites = new Set(plants.map((p) => Math.max(...(p.harvest_months.length ? p.harvest_months : [0]))));
  if (!couvert && !bandes && maturites.size > 1) vigilance.push("Les espèces ne mûrissent pas au même moment : régler la date de récolte sur la plus tardive.");
  if (bandes) vigilance.push("Bandes déclarées en inter-rangs (CID ou CIT) : pas d'aide couplée sur cette parcelle.");
  if (assoc.score < 60) vigilance.push(`Score d'adaptation à la parcelle moyen (${assoc.score}/100).`);

  const questions: Decision["questions"] = [];
  if (recolteSeparee)
    questions.push({
      question: "Avez-vous accès à un trieur ?",
      aide: "Sinon, la coopérative ou un négociant trie à façon, en général pour quelques euros par tonne : à demander avant de semer.",
    });
  if (!couvert)
    questions.push({
      question: bandes ? "Avez-vous un débouché pour chacune des cultures ?" : "Avez-vous un débouché pour le mélange ou les graines triées ?",
      aide: "Coopérative, fabricant d'aliment ou autoconsommation par l'élevage : la vente se négocie avant le semis.",
    });
  questions.push(
    bandes
      ? {
          question: "Vos outils sont-ils adaptés à la largeur des bandes ?",
          aide: "Chaque bande se sème et se récolte à part : caler la largeur sur un multiple du semoir, du pulvérisateur et de la coupe de la moissonneuse.",
        }
      : {
          question: "Votre semoir sème-t-il les espèces ensemble ?",
          aide: "Un semoir à céréales suffit si les graines se sèment à la même profondeur ; sinon deux passages ou un semoir à double trémie.",
        },
  );
  if (parcelHa > 15)
    questions.push({
      question: "Voulez-vous d'abord tester sur une partie du champ ?",
      aide: "Une bande de 2 à 5 ha permet de comparer avec le reste de la parcelle la première année, sans risque sur toute la surface.",
    });

  if (couvert)
    questions.unshift({
      question: "Pouvez-vous le semer juste après la récolte ?",
      aide: "Le couvert se sème en interculture, dès la moisson, pour fleurir avant l'hiver ; il ne se récolte pas.",
    });

  let verdict: Verdict;
  // Un couvert ne se juge pas sur la marge : il ne se récolte pas, il coûte ses semences
  if (couvert) verdict = assoc.score >= 65 ? "recommande" : assoc.score >= 50 ? "tester" : "deconseille";
  else if (assoc.score >= 65 && eco.gainHa >= 0 && ecartSec >= 0) verdict = "recommande";
  else if (assoc.score >= 50) verdict = "tester";
  else verdict = "deconseille";

  const titre = couvert
    ? verdict === "recommande"
      ? "Couvert recommandé entre deux cultures"
      : verdict === "tester"
        ? "Couvert à tester sur une partie de la parcelle"
        : "Couvert peu adapté à cette parcelle"
    : verdict === "recommande"
      ? "Recommandé sur cette parcelle"
      : verdict === "tester"
        ? "À tester sur une partie de la parcelle"
        : "Peu adapté à cette parcelle";
  const phrase = couvert
    ? `${assoc.name} est un couvert non récolté : il coûte ${Math.abs(Math.round(eco.gainHa))} €/ha de semences, sans récolte ni aide couplée, et sert le sol, ${plants.some((p) => p.nitrogen_fixer) ? "l'azote de la culture suivante " : ""}et les pollinisateurs.`
    : verdict === "recommande"
      ? `${assoc.name} s'adapte bien à ce sol et à ce climat, rapporte plus que la culture seule et résiste mieux à la sécheresse.`
      : verdict === "tester"
        ? `${assoc.name} a du potentiel ici, mais quelques points sont à vérifier : commencez par une bande pour comparer.`
        : `${assoc.name} est peu adapté aux conditions de cette parcelle : regardez les autres associations proposées.`;

  return { verdict, titre, phrase, pour, vigilance, questions };
}

/* ------------------------------------------------------------------ */
/* Exploitation : passer une part de la ferme en culture mixte         */
/* ------------------------------------------------------------------ */

export interface PalierExploitation {
  part: number;
  surfaceHa: number;
  gainMargeEur: number;
  aidesEur: number;
  points: number;
  azoteEviteKg: number;
  co2eEviteT: number;
}

export function exploitation(
  assoc: AssociationRecommendation,
  terresArablesHa: number,
  part: number,
  h: Hypotheses = HYPOTHESES_DEFAUT,
  profile: ParcelProfile | null = null,
): PalierExploitation {
  // Rien à étendre : pas de surface forcée à 0,01 ha qui afficherait des euros et des points fantômes
  if (!(terresArablesHa > 0) || !(part > 0)) {
    return { part, surfaceHa: 0, gainMargeEur: 0, aidesEur: 0, points: 0, azoteEviteKg: 0, co2eEviteT: 0 };
  }
  const surfaceHa = terresArablesHa * part;
  const eco = economie(assoc, h, profile);
  const aides = aidesCulturesMixtes(assoc, surfaceHa, terresArablesHa);
  return {
    part,
    surfaceHa,
    gainMargeEur: Math.round(eco.gainHa * surfaceHa),
    aidesEur: Math.round(aides.eur),
    points: aides.points,
    azoteEviteKg: Math.round(eco.azoteEviteKgHa * surfaceHa),
    co2eEviteT: Math.round((eco.co2eEviteKgHa * surfaceHa) / 100) / 10,
  };
}
