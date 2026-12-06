/**
 * Règles de décision de TERRA : économie de l'association face à la culture seule, résistance aux
 * années sèches et verdict (recommandé, à tester, déconseillé). Partagé par les fiches, le rapport et
 * l'assistant pour que tous affichent les mêmes chiffres.
 */
import { seul as accordSeul } from "./secheresse";
import {
  computeWaterBalance,
  estimateAssociationEconomics,
  estimatePureCropEconomics,
  estAssociationMaraichere,
  estChiffrable,
  principalIndex,
  PLANTS,
  type AssociationEconomics,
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
  /** Marge actuelle (€/ha), repli quand la culture seule ne peut pas être chiffrée */
  profitHa: number;
  /** Engrais (€/ha) */
  engraisHa: number;
  /** Phytos (€/ha) */
  phytosHa: number;
}

/** Repères sans profil de parcelle. Engrais et phytos : ceux du blé tendre dans le moteur (economics.ts). */
export const HYPOTHESES_DEFAUT: Hypotheses = { profitHa: 450, engraisHa: 250, phytosHa: 150 };

/** Dose d'azote minéral de référence sur une grande culture (kg N/ha). */
export const AZOTE_REF_KG_HA = 160;
/**
 * Émissions évitées par kg d'azote minéral non apporté (kg CO₂e) : N₂O émis au champ seulement, méthode
 * GIEC 2019 (direct 1 %, indirect par volatilisation et lessivage, PRG 273 de l'AR6). La fabrication de
 * l'engrais n'est pas comptée : la valeur est prudente.
 */
export const CO2E_PAR_KG_N = 5.9;
/**
 * Surcoût semences, tri et second passage d'un mélange récolté, sans profil de parcelle (€/ha).
 * Ordre de grandeur des chiffrages du moteur en grandes cultures : 85 à 125 €/ha pour céréale + légumineuse.
 */
const SURCOUT_SEMENCES_TRI_HA = 90;
/**
 * Dose moyenne d'azote minéral par culture (kg N/ha), Agreste, enquête Pratiques culturales 2021 :
 * blé tendre 166, colza 156. Autres céréales : repère du blé tendre.
 */
const DOSE_AZOTE_KG_HA: Record<string, number> = { ble_tendre: 166, ble_dur: 166, colza: 156 };
/** Part de l'azote dans le poste engrais (le reste : phosphore, potasse), pour passer des € aux kg N. */
const PART_AZOTE_ENGRAIS = 0.82;
/** Colza associé à des légumineuses gélives : 30 kg N/ha de moins (Terres Inovia, essais 2011-2014). */
const AZOTE_EVITE_COLZA_KG_HA = 30;
/** Couvert non récolté, sans profil : semences seules (€/ha) */
const SURCOUT_COUVERT_HA = 45;

export interface CultureSeule {
  /** Espèce principale de l'association (principalIndex : rôle déclaré, sinon dose semée), cultivée seule */
  espece: string;
  /** Identifiant de cette espèce */
  speciesId: string;
  rendementQha: number;
  produitHa: number;
  chargesHa: number;
  margeHa: number;
  /**
   * Culture déclarée au RPG mais non chiffrable (« Pomme de terre de consommation (RPG 2024) ») : c'est
   * pour cela que la comparaison se fait à la principale seule. null si elle est chiffrée ou inconnue.
   */
  enPlaceNonChiffree: string | null;
}

export interface Economie {
  lerMoyen: number;
  /**
   * Base de comparaison : la culture principale seule chiffrée par le moteur sur ce champ ;
   * null quand elle n'est pas calculable (pas de profil, principale non récoltée) : la base est alors le
   * repère de marge saisi ou par défaut (Hypotheses.profitHa).
   */
  cultureSeule: CultureSeule | null;
  /** Azote minéral acheté par la culture principale seule (kg N/ha) */
  azoteDoseKgHa: number;
  /** Vrai quand l'association n'a pas de référence économique fiable (légumes sans source) : rien n'est chiffré */
  nonChiffre?: boolean;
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
 * Culture principale seule sur le même champ (la lentille quand la céréale n'est qu'un tuteur), chiffrée
 * par le même moteur que le mélange : même rendement, même prix, engrais et phytos pleins, semence à
 * pleine dose, sans tri. null si la principale n'est pas récoltée ou si un terme n'est pas fini.
 */
export function cultureSeule(
  assoc: AssociationRecommendation,
  profile: ParcelProfile,
  econ = estimateAssociationEconomics(assoc, profile, 1),
): CultureSeule | null {
  // Un couvert ne se récolte pas : sa « culture seule » n'a pas de sens, le verdict compte ses semences
  if (estCouvert(assoc)) return null;
  const i = principalIndex(assoc);
  const b = econ.speciesBreakdown[i];
  if (!b || !b.harvested) return null;
  // Même chiffrage que le repère « principale seule » du Comparatif et du PDF (comparaisonsMarge)
  const seule = econ.principalAloneReference ?? estimatePureCropEconomics(assoc, profile, i);
  if (!seule) return null;
  const { produitEurHa: produitHa, chargesEurHa: chargesHa, margeBruteEurHa: margeHa } = seule;
  if (![produitHa, chargesHa, margeHa].every(Number.isFinite)) return null;
  return {
    espece: b.commonName,
    speciesId: seule.speciesId,
    rendementQha: seule.pureYieldQha,
    produitHa,
    chargesHa,
    margeHa,
    enPlaceNonChiffree: econ.currentCropUnpricedLabel ?? null,
  };
}

/** Phrase courte qui dit pourquoi la culture en place n'est pas la base, quand elle est connue sans être chiffrée. */
export function noteEnPlaceNonChiffree(libelle: string | null | undefined): string {
  return libelle ? `votre culture en place, ${libelle}, n'a pas de référence économique dans TERRA` : "";
}

/** Une base de comparaison de la marge du mélange, telle qu'affichée dans le Comparatif. */
export interface ComparaisonMarge {
  kind: "culture_en_place" | "principale_seule";
  /** Début de phrase : « Face à votre culture en place » ou « Face à la culture principale seule » */
  titre: string;
  /** Libellé du moteur, par exemple « Betterave sucrière (supposée) en place (RPG 2024) » */
  libelle: string;
  margeRefHa: number;
  /** Marge du mélange moins marge de la référence (€/ha) */
  ecartHa: number;
  /** Même écart sur toute la surface (€/an) */
  ecartTotalEur: number;
  /** Vrai si le rendement de la référence est une moyenne nationale, non ajustée à la parcelle */
  rendementNonAjuste: boolean;
  /** Précision à afficher sous la ligne, par exemple quand la culture en place (PTC) n'est pas chiffrable */
  note?: string;
}

/**
 * Les comparaisons de la marge du mélange : face à la culture déclarée au RPG (quand elle est connue et
 * chiffrée) et face à la culture principale du mélange cultivée seule. Une seule ligne quand la culture en
 * place est déjà la principale. Vide pour un couvert ou une principale non récoltée : le Comparatif garde
 * alors sa base habituelle.
 */
export function comparaisonsMarge(econ: AssociationEconomics, surfaceHa: number): ComparaisonMarge[] {
  const seule = econ.principalAloneReference;
  if (!seule) return [];
  const enPlace = econ.currentCropReference;
  const margeMixteHa = Math.round(econ.grossMarginEurHa);
  const surface = Number.isFinite(surfaceHa) ? Math.max(0, surfaceHa) : 0;
  const ligne = (ref: NonNullable<AssociationEconomics["reference"]>, titre: string): ComparaisonMarge => {
    const margeRefHa = Math.round(ref.margeBruteEurHa);
    const ecartHa = margeMixteHa - margeRefHa;
    return {
      kind: ref.kind,
      titre,
      libelle: ref.referenceLabel,
      margeRefHa,
      ecartHa,
      ecartTotalEur: Math.round(ecartHa * surface),
      rendementNonAjuste: ref.rendementNonAjuste,
    };
  };
  const out: ComparaisonMarge[] = [];
  if (enPlace && Number.isFinite(enPlace.margeBruteEurHa)) {
    const meme = enPlace.speciesId === seule.speciesId;
    out.push(
      ligne(enPlace, meme ? "Face à votre culture en place, qui est aussi la principale du mélange" : "Face à votre culture en place"),
    );
    if (meme) return out;
  }
  const nonChiffree = enPlace ? null : econ.currentCropUnpricedLabel;
  const principale = ligne(seule, "Face à la culture principale seule");
  if (nonChiffree) {
    principale.note = `Pas de comparaison à la culture en place : ${noteEnPlaceNonChiffree(nonChiffree)}.`;
  }
  out.push(principale);
  return out;
}

/**
 * Azote minéral évité (kg N/ha). Il n'y en a que si une légumineuse accompagne une principale qui reçoit
 * de l'azote : une principale légumineuse (pois, luzerne…) n'en reçoit pas. La dose de référence suit
 * le poste engrais de la principale (160 kg N/ha pour un blé tendre).
 */
/**
 * Azote minéral qu'achèterait la culture principale seule (kg N/ha) : dose Agreste par culture ; pour une
 * culture sans dose publiée, au prorata de l'engrais que le moteur lui compte (blé = 166 kg pour 250 €) ;
 * 0 pour une légumineuse. Sans profil : repère du blé.
 */
export function doseAzote(assoc: AssociationRecommendation, engraisPrincipaleHa: number | null): number {
  const id = assoc.species[principalIndex(assoc)]?.id ?? "";
  if (PLANT_BY_ID.get(id)?.nitrogen_fixer) return 0;
  if (engraisPrincipaleHa == null) return AZOTE_REF_KG_HA;
  if (DOSE_AZOTE_KG_HA[id] != null) return DOSE_AZOTE_KG_HA[id];
  return Math.round(clamp((166 * Math.max(0, engraisPrincipaleHa)) / HYPOTHESES_DEFAUT.engraisHa, 0, 220));
}

/** Azote évité (kg N/ha) : taux d'économie du poste engrais ramené à sa part azote, ou repère du colza associé. */
function azoteEvite(assoc: AssociationRecommendation, taux: number, dose: number): number {
  const ip = principalIndex(assoc);
  const fixatriceAssociee = assoc.species.some((s, i) => i !== ip && PLANT_BY_ID.get(s.id)?.nitrogen_fixer);
  // Number.isNaN : une valeur NaN est rejetée comme une valeur nulle ou négative
  if (!fixatriceAssociee || Number.isNaN(taux) || taux <= 0 || Number.isNaN(dose) || dose <= 0) return 0;
  if (assoc.species[ip]?.id === "colza") return Math.min(dose, AZOTE_EVITE_COLZA_KG_HA);
  return Math.round(Math.min(dose, dose * (taux / PART_AZOTE_ENGRAIS)));
}

const ZERO_ECONOMIE = (lerMoyen: number, h: Hypotheses): Economie => ({
  lerMoyen,
  cultureSeule: null,
  azoteDoseKgHa: AZOTE_REF_KG_HA,
  margeActuelleHa: h.profitHa,
  margeMixteHa: h.profitHa,
  gainHa: 0,
  engraisEconomiseHa: 0,
  phytosEconomiseHa: 0,
  tauxAzote: 0,
  tauxPhytos: 0,
  azoteEviteKgHa: 0,
  co2eEviteKgHa: 0,
  rendementQha: null,
  zone: null,
});

/** La valeur si elle est finie, sinon la valeur de repli. */
const finiOu = (x: number, repli: number): number => (Number.isFinite(x) ? x : repli);

/** Tous les montants doivent être finis : sinon l'écran afficherait « NaN € ». */
const fini = (e: Economie): Economie =>
  [e.margeActuelleHa, e.margeMixteHa, e.gainHa, e.engraisEconomiseHa, e.phytosEconomiseHa, e.azoteEviteKgHa, e.co2eEviteKgHa].every(
    Number.isFinite,
  )
    ? e
    : ZERO_ECONOMIE(finiOu(e.lerMoyen, 1), { ...HYPOTHESES_DEFAUT, profitHa: finiOu(e.margeActuelleHa, HYPOTHESES_DEFAUT.profitHa) });

/**
 * Bilan économique d'une association, aligné sur le comparatif :
 * - avec le profil de la parcelle : marge brute du module Recommendation (rendements Agreste,
 *   bilan hydrique FAO-33, cours FranceAgriMer), comparée à la culture principale seule chiffrée de même (repère par défaut pour un couvert) ;
 * - sans profil : gain de productivité (LER) + économies d'intrants − surcoût semences et tri.
 */
export function economie(
  assoc: AssociationRecommendation,
  h: Hypotheses = HYPOTHESES_DEFAUT,
  profile: ParcelProfile | null = null,
): Economie {
  return fini(economieBrute(assoc, h, profile));
}

function economieBrute(assoc: AssociationRecommendation, h: Hypotheses, profile: ParcelProfile | null): Economie {
  const lerMoyen = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;
  // Une association compte au moins deux espèces : sinon il n'y a ni mélange ni gain à chiffrer
  if (assoc.species.length < 2 || !Number.isFinite(lerMoyen)) return ZERO_ECONOMIE(finiOu(lerMoyen, 1), h);
  // Maraîchage : chiffré seulement avec le profil et des références par légume, jamais avec le repère du blé
  if (estAssociationMaraichere(assoc) && (!profile || !estChiffrable(assoc))) {
    return { ...ZERO_ECONOMIE(lerMoyen, h), nonChiffre: true };
  }

  // Couvert sans profil : il ne se récolte pas, il coûte ses semences (forfait), sans gain de rendement
  if (!profile && estCouvert(assoc)) {
    return {
      lerMoyen,
      cultureSeule: null,
      azoteDoseKgHa: AZOTE_REF_KG_HA,
      margeActuelleHa: h.profitHa,
      margeMixteHa: h.profitHa - SURCOUT_COUVERT_HA,
      gainHa: -SURCOUT_COUVERT_HA,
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

  if (profile) return economieAvecProfil(assoc, h, profile, lerMoyen);
  return economieSansProfil(assoc, h, lerMoyen);
}

/** Bilan chiffré par le moteur Recommendation, avec le profil de la parcelle. */
function economieAvecProfil(assoc: AssociationRecommendation, h: Hypotheses, profile: ParcelProfile, lerMoyen: number): Economie {
  const econ = estimateAssociationEconomics(assoc, profile, 1);
  if (estCouvert(assoc)) {
    // Couvert non récolté, semé en interculture : la culture principale reste, le couvert coûte ses semences
    const semences = Math.round(econ.costs.seedsEurHa);
    return {
      lerMoyen,
      cultureSeule: null,
      azoteDoseKgHa: AZOTE_REF_KG_HA,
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
  const azoteDoseKgHa = doseAzote(assoc, econ.pureBaselineCosts.fertilizerEurHa);
  const azoteEviteKgHa = azoteEvite(assoc, tauxAzote, azoteDoseKgHa);
  // Base : la culture principale seule sur ce champ, chiffrée par le même moteur ; repère par défaut sinon
  const seule = cultureSeule(assoc, profile, econ);
  const margeActuelleHa = seule ? seule.margeHa : h.profitHa;
  const margeMixteHa = Math.round(econ.grossMarginEurHa);
  return {
    lerMoyen,
    cultureSeule: seule,
    azoteDoseKgHa,
    margeActuelleHa,
    margeMixteHa,
    gainHa: margeMixteHa - margeActuelleHa,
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

/** Part d'engrais économisée sans profil (0 sans légumineuse ; forfait pour le colza ; plafond 31 %). */
function tauxAzoteSansProfil(assoc: AssociationRecommendation, h: Hypotheses, avecFixatrice: boolean, principaleId: string | undefined): number {
  if (!avecFixatrice) return 0;
  if (principaleId === "colza") return Math.min(0.31, 38 / h.engraisHa);
  return Math.min(0.31, (assoc.synergy_breakdown.nitrogen_facilitation / 100) * 0.31);
}

/** Part de phytos économisée sans profil (0 pour une seule famille ; 10 % pour le colza ; plafond 50 %). */
function tauxPhytosSansProfil(assoc: AssociationRecommendation, uneFamille: boolean, principaleId: string | undefined): number {
  if (uneFamille) return 0;
  if (principaleId === "colza") return 0.1;
  return Math.min(0.5, (assoc.synergy_breakdown.pest_protection / 100) * 0.5);
}

/** Bilan sans profil de parcelle : ordre de grandeur à partir des hypothèses. */
function economieSansProfil(assoc: AssociationRecommendation, h: Hypotheses, lerMoyen: number): Economie {
  // Sans profil : ordre de grandeur. Le LER porte sur la récolte : le gain de produit vaut (LER − 1) fois le
  // produit de la culture seule, approché par marge + engrais + phytos. Un LER < 1 donne une perte.
  // mêmes règles que le moteur : au plus −31 % du poste engrais (−38 % d'azote, fermes DEPHY), rien sans légumineuse
  const ip = principalIndex(assoc);
  const principaleId = assoc.species[ip]?.id;
  const avecFixatrice = assoc.species.some((sp, i) => i !== ip && PLANT_BY_ID.get(sp.id)?.nitrogen_fixer);
  const uneFamille = new Set(assoc.species.map((sp) => PLANT_BY_ID.get(sp.id)?.botanical_family)).size <= 1;
  // colza associé : 30 kg N/ha (≈ 38 €) et environ 10 % de phytos (Terres Inovia, fermes DEPHY)
  const tauxAzote = tauxAzoteSansProfil(assoc, h, avecFixatrice, principaleId);
  const tauxPhytos = tauxPhytosSansProfil(assoc, uneFamille, principaleId);
  const engraisEconomiseHa = Math.round(h.engraisHa * tauxAzote);
  const phytosEconomiseHa = Math.round(h.phytosHa * tauxPhytos);
  const gainRendementHa = Math.round((h.profitHa + h.engraisHa + h.phytosHa) * (lerMoyen - 1));
  const margeMixteHa = Math.round(h.profitHa + gainRendementHa + engraisEconomiseHa + phytosEconomiseHa - SURCOUT_SEMENCES_TRI_HA);
  const azoteDoseKgHa = doseAzote(assoc, null);
  const azoteEviteKgHa = azoteEvite(assoc, tauxAzote, azoteDoseKgHa);
  return {
    lerMoyen,
    cultureSeule: null,
    azoteDoseKgHa,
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
 * Réserve affichée à côté des points d'écorégime quand les terres arables de l'exploitation ne sont pas
 * saisies : même texte que la carte Aides PAC.
 */
export const RESERVE_SURFACE_INCONNUE =
  "Si cette parcelle était toute votre surface (saisissez les terres arables de l'exploitation)";

/**
 * Aides couplées possibles pour la culture mixte, en €/an pour la parcelle. Elles restent sous conditions
 * (composition des semences, élevage pour les fourragères) : jamais un montant acquis.
 *
 * Avec `surfaceExploitationConnue` à faux (surface de l'exploitation non saisie par l'agriculteur), les
 * points d'écorégime sont calculés comme sur la carte Aides PAC : la parcelle tenue pour toute la surface,
 * avec la réserve `RESERVE_SURFACE_INCONNUE`. Une surface déduite (somme des parcelles enregistrées) n'est
 * pas une saisie et ne suffit pas.
 */
export function aidesCulturesMixtes(
  assoc: AssociationRecommendation,
  parcelHa: number,
  terresArablesHa?: number,
  surfaceExploitationConnue?: boolean,
) {
  const res = computeAides(
    assoc,
    parcelHa,
    surfaceExploitationConnue === false
      ? { terresArablesHa: parcelHa, surfaceExploitationConnue: false }
      : { terresArablesHa, surfaceExploitationConnue },
  );
  const couplees = res.aides.filter((a) => a.id.startsWith("couple-") && a.eligibilite !== "non" && a.estimationEur);
  return {
    /** Raison de l'exclusion des aides couplées, s'il y a des légumineuses mais aucune aide possible */
    exclusion: couplees.length ? null : (res.aides.find((a) => a.id.startsWith("couple-") && a.eligibilite === "non")?.pourquoi ?? null),
    eur: couplees.reduce((s, a) => s + (a.estimationEur ?? 0), 0),
    titres: couplees.map((a) => a.titre),
    points: res.ecoRegime.points,
    /** Faux si les points supposent que la parcelle est toute l'exploitation */
    surfaceConnue: res.ecoRegime.surfaceConnue,
    /** Réserve à afficher avec les points, ou null si la surface de l'exploitation est connue */
    reservePoints: res.ecoRegime.surfaceConnue ? null : RESERVE_SURFACE_INCONNUE,
    code: res.codeTelepac?.code ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Résilience : simulateur d'année                                     */
/* ------------------------------------------------------------------ */

export type Annee = "normale" | "seche" | "tres_seche";

/**
 * Scénarios d'année : hypothèses de travail, pas des années observées. Repère : Météo-France a annoncé
 * pour 2022 un déficit de pluie d'environ 25 % sur l'année en France (presse, par ex.
 * https://reporterre.net/2022-l-annee-la-plus-chaude-jamais-enregistree-en-France-27332) ; le scénario
 * « très sèche » (−50 %) va donc au-delà de 2022 et n'est plus présenté comme « type 2022 ».
 */
export const ANNEES: { id: Annee; label: string; detail: string; pluie: number; et0: number }[] = [
  { id: "normale", label: "Année normale", detail: "Pluies et chaleur moyennes de la parcelle", pluie: 1, et0: 1 },
  { id: "seche", label: "Année sèche", detail: "Hypothèse : −30 % de pluie, +10 % d'évaporation", pluie: 0.7, et0: 1.1 },
  { id: "tres_seche", label: "Année très sèche", detail: "Hypothèse : −50 % de pluie, +20 % d'évaporation", pluie: 0.5, et0: 1.2 },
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
 * Chaque espèce est rapportée à son propre rendement en année normale (FAO-33 appliqué espèce par espèce,
 * avec son propre cycle et sa propre profondeur d'enracinement : la complémentarité des cycles et des
 * racines passe par là, sans bonus ajouté). Base 100 = monoculture en année normale.
 *
 * Compensation entre espèces, volontairement prudente : la part de chaque espèce dans le mélange suit
 * son maintien (moyenne de r pondérée par r). Le mélange tient donc au moins autant que la moyenne simple
 * de ses espèces et jamais plus que sa meilleure espèce. Si l'espèce principale est la plus tolérante, le
 * mélange peut perdre autant ou plus qu'elle en relatif : le texte le dit (voir `conclusionSecheresse`).
 * Sources sur l'effet tampon, réel mais modéré :
 * - Raseduzzaman et Jensen (2017), Eur. J. Agron. 91, 25-33, doi:10.1016/j.eja.2017.09.009 : méta-analyse
 *   de 33 études, rendement plus stable (CV plus faible) en association qu'en culture seule, surtout face
 *   à la légumineuse seule ; résultat de stabilité entre années, pas spécifique à la sécheresse.
 * - Bedoussac et al. (2015), Agron. Sustain. Dev. 35, 911-935, doi:10.1007/s13593-014-0277-7 : revue sur
 *   les associations céréale-légumineuse en agriculture biologique (rendement, protéines, adventices,
 *   usage des ressources du milieu).
 * - Yu, Stomph, Makowski et van der Werf (2015), Field Crops Res. 184, 133-144 : méta-analyse, le décalage
 *   des cycles (différenciation temporelle) augmente le LER, surtout dans les mélanges C3/C4.
 * Aucune de ces sources ne chiffre la compensation en année sèche : la règle ci-dessous est une hypothèse.
 */
export function resilience(profile: ParcelProfile, assoc: AssociationRecommendation): Resilience | null {
  // L'espèce principale d'abord : c'est elle, seule, qui sert de monoculture de référence
  const ip = principalIndex(assoc);
  const ordre = [assoc.species[ip], ...assoc.species.filter((_, i) => i !== ip)].filter(Boolean);
  const plants = ordre.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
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

/** Baisse (%) de chaque option par rapport à sa propre année normale, arrondie comme à l'écran. */
export function baissesRelatives(res: Resilience, annee: Annee): { mono: number; mixte: number } | null {
  const an = res.annees.find((a) => a.annee === annee);
  const normale = res.annees.find((a) => a.annee === "normale");
  if (!an || !normale || normale.mono <= 0 || normale.mixte <= 0) return null;
  return {
    mono: Math.max(0, 100 - Math.round((an.mono / normale.mono) * 100)),
    mixte: Math.max(0, 100 - Math.round((an.mixte / normale.mixte) * 100)),
  };
}

/**
 * Phrase de conclusion de l'écran Sécheresse, choisie d'après les chiffres :
 * - le mélange perd moins en relatif : il tient mieux ;
 * - il perd autant ou plus mais reste au-dessus : seulement grâce à son rendement combiné ;
 * - il finit au niveau ou en dessous : il fait moins bien.
 */
export function conclusionSecheresse(res: Resilience, annee: Annee): string {
  const an = res.annees.find((a) => a.annee === annee);
  const seul = `${res.reference.nom.toLowerCase()} ${accordSeul(res.reference.nom)}`;
  if (!an) return "";
  if (annee === "normale") {
    const ecart = an.mixte - an.mono;
    if (ecart > 0) return `En année normale, l'association produit ${ecart} points de plus que ${seul} sur la même surface (base 100 = ${seul} en année normale).`;
    if (ecart < 0) return `En année normale, l'association produit ${-ecart} points de moins que ${seul} sur la même surface (base 100 = ${seul} en année normale).`;
    return `En année normale, l'association produit autant que ${seul} sur la même surface.`;
  }
  const b = baissesRelatives(res, annee);
  const label = ANNEES.find((a) => a.id === annee)?.label.toLowerCase() ?? "année sèche";
  if (!b) return "";
  const pertes = `baisse de ${b.mixte} % contre ${b.mono} % pour ${seul}, chacune rapportée à son année normale`;
  if (b.mixte < b.mono)
    return `En ${label}, la culture mixte tient mieux : ${pertes}.`;
  if (an.mixte > an.mono)
    return `En ${label}, la culture mixte perd autant ou plus en proportion (${pertes}). Elle reste au-dessus (${an.mixte} contre ${an.mono}, indice base 100 = ${seul} en année normale) seulement grâce à son rendement combiné plus élevé au départ.`;
  return `En ${label}, la culture mixte fait moins bien : ${pertes}, et elle finit à ${an.mixte} contre ${an.mono} (indice, base 100 = ${seul} en année normale).`;
}

/* ------------------------------------------------------------------ */
/* Aide à la décision                                                  */
/* ------------------------------------------------------------------ */

export type Verdict = "recommande" | "tester" | "deconseille";

const TITRES_COUVERT: Record<Verdict, string> = {
  recommande: "Couvert conseillé entre deux cultures",
  tester: "Couvert à tester sur une partie de la parcelle",
  deconseille: "Couvert peu adapté à cette parcelle",
};
const TITRES_CULTURE: Record<Verdict, string> = {
  recommande: "Conseillé sur cette parcelle",
  tester: "À tester sur une partie de la parcelle",
  deconseille: "Peu adapté à cette parcelle",
};

/** Verdict d'une association selon son score agronomique, sa marge et sa tenue en année sèche. */
function verdictAssociation(
  score: number,
  couvert: boolean,
  eco: Pick<Economie, "nonChiffre" | "gainHa">,
  ecartSec: number,
): Verdict {
  // Un couvert ne se juge pas sur la marge : il ne se récolte pas, il coûte ses semences
  if (couvert) {
    if (score >= 65) return "recommande";
    return score >= 50 ? "tester" : "deconseille";
  }
  // Sans chiffrage, rien ne permet de dire que l'association rapporte plus : au mieux « à tester »
  if (eco.nonChiffre) return score >= 50 ? "tester" : "deconseille";
  if (score >= 65 && eco.gainHa >= 0 && ecartSec >= 0) return "recommande";
  return score >= 50 ? "tester" : "deconseille";
}

/** Phrase de synthèse affichée sous le verdict. */
function phraseVerdict(
  nom: string,
  verdict: Verdict,
  couvert: boolean,
  eco: Pick<Economie, "nonChiffre" | "gainHa">,
  fixeAzote: boolean,
): string {
  if (couvert) {
    const azote = fixeAzote ? ", laisse de l'azote à la culture suivante" : "";
    return `${nom} est un couvert non récolté : il coûte environ ${Math.abs(Math.round(eco.gainHa))} €/ha de semences (estimation), sans récolte ni aide couplée. Il protège le sol${azote} et aide les pollinisateurs.`;
  }
  if (eco.nonChiffre && verdict === "tester")
    return `${nom} convient à ce sol et à ce climat, mais sa marge n'est pas chiffrée : aucune référence économique fiable pour ces légumes en plein champ.`;
  if (verdict === "recommande")
    return `${nom} s'adapte bien à ce sol et à ce climat ; d'après nos estimations, sa marge égale ou dépasse celle de la culture seule et sa récolte tient au moins aussi bien en année très sèche simulée.`;
  if (verdict === "tester")
    return `${nom} a du potentiel ici, mais quelques points sont à vérifier : commencez par une bande pour comparer.`;
  return `${nom} : association peu adaptée aux conditions de cette parcelle. Regardez les autres associations proposées.`;
}

export interface Decision {
  verdict: Verdict;
  titre: string;
  phrase: string;
  pour: string[];
  vigilance: string[];
  questions: { question: string; aide: string }[];
}

/** Points forts de l'association : marge, azote, sécheresse, ravageurs, couvert, puis raisons du moteur (5 au plus). */
function pointsForts(
  assoc: AssociationRecommendation,
  eco: Economie,
  res: Resilience | null,
  parcelHa: number,
  plants: PlantSpec[],
  couvert: boolean,
): string[] {
  const seche = res?.annees.find((a) => a.annee === "tres_seche");
  const ecartSec = seche ? seche.mixte - seche.mono : 0;
  const pour: string[] = [];
  if (eco.gainHa > 0) pour.push(`Marge estimée en hausse de ${Math.round(eco.gainHa)} €/ha, soit environ ${Math.round(eco.gainHa * parcelHa).toLocaleString("fr-FR")} €/an sur la parcelle (prix et année de référence).`);
  if (eco.azoteEviteKgHa >= 10)
    pour.push(`Environ ${eco.azoteEviteKgHa} kg d'azote minéral en moins par hectare et par an (estimation), soit environ ${eco.co2eEviteKgHa} kg CO₂e évités par hectare.`);
  // Point fort seulement si le mélange perd moins, en proportion, que la culture seule
  const baisses = res ? baissesRelatives(res, "tres_seche") : null;
  if (seche && ecartSec > 0 && baisses && baisses.mixte < baisses.mono)
    pour.push(conclusionSecheresse(res!, "tres_seche"));
  if (assoc.synergy_breakdown.pest_protection >= 50 && eco.tauxPhytos > 0)
    pour.push(`Effet barrière contre ravageurs et maladies : environ ${Math.round(eco.tauxPhytos * 100)} % de traitements en moins (estimation, selon la pression de l'année).`);
  if (couvert) {
    pour.push("Couvert fleuri utile aux pollinisateurs, qui couvre le sol entre deux cultures.");
    if (plants.some((p) => p.nitrogen_fixer)) pour.push("La légumineuse du couvert laisse de l'azote à la culture suivante.");
  }
  for (const r of assoc.reasons.slice(0, 2)) if (pour.length < 5) pour.push(r);
  return pour;
}

/**
 * Le moteur émet un déficit FAO-56 par espèce (ex. tournesol 208 mm, soja 255 mm) sans nommer l'espèce.
 * On n'en garde qu'un : le plus fort, celui que retient aussi l'association pour l'irrigation.
 */
export function alertesSansDoublonEau(alertes: string[]): string[] {
  const motif = /^Déficit hydrique FAO-56 : (\d+) mm(.*)$/;
  const uniques = [...new Set(alertes)];
  const eau = uniques.filter((a) => motif.test(a));
  if (eau.length < 2) return uniques;
  const max = eau.reduce((a, b) => (Number(motif.exec(b)![1]) > Number(motif.exec(a)![1]) ? b : a), eau[0]);
  const m = motif.exec(max)!;
  const libelle = `Déficit hydrique FAO-56 de l'espèce la plus exigeante : ${m[1]} mm${m[2]}`;
  const out: string[] = [];
  for (const a of uniques) {
    if (!motif.test(a)) out.push(a);
    else if (a === max) out.push(libelle);
  }
  return out;
}

/** Points de vigilance, et le mode de culture retenu (bandes alternées ou récolte en mélange à trier). */
function pointsVigilance(
  assoc: AssociationRecommendation,
  plants: PlantSpec[],
  couvert: boolean,
): { vigilance: string[]; bandes: boolean; recolteSeparee: boolean } {
  const vigilance: string[] = alertesSansDoublonEau(assoc.warnings).slice(0, 3);
  // Bandes alternées : chaque bande se sème et se récolte à part, sans tri
  const spec = planSpec({ kind: "mixte", score: assoc.score, item: assoc });
  const maraichage = plants.some((p) => ["legume_fruit", "legume_racine", "legume_feuille", "aromatique"].includes(p.category));
  const bandes = !couvert && !maraichage && spec.members.length > 1 && spec.members.some((m) => m.defaultWidthM > 0);
  const recolteSeparee = !couvert && !bandes && plants.length > 1 && plants.some((p) => p.category === "legumineuse");
  if (recolteSeparee) vigilance.push("Récolte en mélange : prévoir un tri des graines (trieur de la ferme, de la CUMA ou de la coopérative).");
  const maturites = new Set(plants.map((p) => Math.max(...(p.harvest_months.length ? p.harvest_months : [0]))));
  if (!couvert && !bandes && maturites.size > 1) vigilance.push("Les espèces ne mûrissent pas au même moment : régler la date de récolte sur la plus tardive.");
  if (bandes) vigilance.push("Bandes déclarées en inter-rangs (CID ou CIT) : pas d'aide couplée sur cette parcelle.");
  if (assoc.score < 60) vigilance.push(`Adaptation à la parcelle moyenne (${assoc.score}/100).`);
  return { vigilance, bandes, recolteSeparee };
}

/** Questions pratiques à poser à l'agriculteur avant de se lancer. */
function questionsPratiques(
  parcelHa: number,
  couvert: boolean,
  bandes: boolean,
  recolteSeparee: boolean,
): Decision["questions"] {
  const questions: Decision["questions"] = [];
  if (recolteSeparee)
    questions.push({
      question: "Avez-vous accès à un trieur ?",
      aide: "Sinon, la coopérative ou un négociant trie à façon (tarif à demander avant de semer).",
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
      aide: "Une bande de 2 à 5 ha permet de comparer avec le reste de la parcelle la première année, en limitant le risque à cette bande.",
    });

  if (couvert)
    questions.unshift({
      question: "Pouvez-vous le semer juste après la récolte ?",
      aide: "Le couvert se sème en interculture, dès la moisson, pour fleurir avant l'hiver ; il ne se récolte pas.",
    });
  return questions;
}

export function decision(
  assoc: AssociationRecommendation,
  eco: Economie,
  res: Resilience | null,
  parcelHa: number,
): Decision {
  if (!Number.isFinite(parcelHa) || parcelHa < 0) parcelHa = 0;
  // L'espèce principale d'abord : c'est elle, seule, qui sert de monoculture de référence
  const ip = principalIndex(assoc);
  const ordre = [assoc.species[ip], ...assoc.species.filter((_, i) => i !== ip)].filter(Boolean);
  const plants = ordre.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
  const couvert = estCouvert(assoc);
  const seche = res?.annees.find((a) => a.annee === "tres_seche");
  const ecartSec = seche ? seche.mixte - seche.mono : 0;

  const pour = pointsForts(assoc, eco, res, parcelHa, plants, couvert);
  const { vigilance, bandes, recolteSeparee } = pointsVigilance(assoc, plants, couvert);
  const questions = questionsPratiques(parcelHa, couvert, bandes, recolteSeparee);

  const verdict = verdictAssociation(assoc.score, couvert, eco, ecartSec);
  const titre = (couvert ? TITRES_COUVERT : TITRES_CULTURE)[verdict];
  const phrase = phraseVerdict(assoc.name, verdict, couvert, eco, plants.some((p) => p.nitrogen_fixer));

  return { verdict, titre, phrase, pour, vigilance, questions };
}

/* ------------------------------------------------------------------ */
/* Exploitation : passer une part de la ferme en culture mixte         */
/* ------------------------------------------------------------------ */

export interface PalierExploitation {
  part: number;
  surfaceHa: number;
  gainMargeEur: number;
  /** Marge non chiffrée (légumes sans référence) : le gain de marge vaut 0 et ne doit pas être affiché */
  margeNonChiffree?: boolean;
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
  if (Number.isNaN(terresArablesHa) || terresArablesHa <= 0 || Number.isNaN(part) || part <= 0) {
    return { part, surfaceHa: 0, gainMargeEur: 0, aidesEur: 0, points: 0, azoteEviteKg: 0, co2eEviteT: 0 };
  }
  const surfaceHa = terresArablesHa * part;
  const eco = economie(assoc, h, profile);
  const aides = aidesCulturesMixtes(assoc, surfaceHa, terresArablesHa);
  return {
    part,
    surfaceHa,
    gainMargeEur: Math.round(eco.gainHa * surfaceHa),
    ...(eco.nonChiffre ? { margeNonChiffree: true } : {}),
    aidesEur: Math.round(aides.eur),
    points: aides.points,
    azoteEviteKg: Math.round(eco.azoteEviteKgHa * surfaceHa),
    co2eEviteT: Math.round((eco.co2eEviteKgHa * surfaceHa) / 100) / 10,
  };
}
