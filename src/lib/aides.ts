/**
 * Aides publiques ouvertes par une culture associée : écorégime, aides couplées de la PAC et MAEC,
 * avec leur éligibilité, leur barème, une estimation pour la parcelle et leurs sources.
 */
import { PLANTS, type AssociationRecommendation, type PlantSpec } from "../../Recommendation";
import { estCouvert, ficheAssociation } from "./implantation";
import { planSpec } from "./plan3d";

/**
 * Aides publiques (France et Union européenne) mobilisables pour une culture mixte.
 *
 * Sources des règles : instruction technique DGPE/SDPAC/2026-438 du 27/07/2026 (« Instruction
 * Écorégime 2025 », barème de la voie des pratiques p. 7-8), notices telepac 2025 (aides découplées,
 * aides couplées végétales, cultures et précisions) et fiche conditionnalité 2025 BCAE 7.
 * Les montants sont des repères indicatifs publiés pour les campagnes indiquées : ils sont fixés
 * chaque année par arrêté, souvent révisés après le paiement, et doivent être confirmés sur telepac.
 */

export const AIDES_CAMPAGNE = 2026;
/** Années de référence des montants indicatifs */
export const AIDES_ANNEE_MONTANTS = "écorégime 2026 (arrêté du 20 novembre 2026), aides couplées 2025";

export type Financeur = "UE · 1er pilier PAC (FEAGA)" | "UE · second pilier PAC (FEADER) + État / Région" | "Conditionnalité PAC";
export type Eligibilite = "oui" | "possible" | "non";

export interface Aide {
  id: string;
  titre: string;
  financeur: Financeur;
  eligibilite: Eligibilite;
  /** Pourquoi la culture mixte y ouvre droit (ou non) */
  pourquoi: string;
  /** Montant repère, avec sa campagne de référence */
  montant?: string;
  /** Estimation (€/an), quand elle a un sens */
  estimationEur?: number;
  /** Ce que couvre l'estimation */
  estimationLabel?: string;
  conditions: string[];
  demarche: string;
  source: { label: string; url: string };
}

export interface AidesResult {
  /** Type de mélange pour la déclaration */
  typeMelange: string;
  /** Code culture telepac proposé */
  codeTelepac: { code: string; libelle: string } | null;
  /** Ce qu'il faut déclarer quand aucun code de mélange ne s'applique */
  sansCode: string;
  ecoRegime: {
    categorie: string;
    points: number;
    bareme: string;
    partTerresArables: number;
    /** Faux si les terres arables de l'exploitation ne sont pas connues : les points supposent alors que la parcelle est toute l'exploitation */
    surfaceConnue: boolean;
  };
  aides: Aide[];
  demarches: string[];
}

export interface AidesOptions {
  /** Terres arables de l'exploitation (ha) ; par défaut la surface de la parcelle */
  terresArablesHa?: number;
  bio?: boolean;
  montagne?: boolean;
  /**
   * Vrai si l'agriculteur a confirmé la surface de l'exploitation, même égale à la parcelle.
   * Par défaut, la surface est tenue pour connue seulement si elle dépasse la parcelle.
   */
  surfaceExploitationConnue?: boolean;
}

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

const VEGETABLES = new Set(["legume_fruit", "legume_racine", "legume_feuille", "aromatique"]);
/** Graminées prairiales (ray-grass, dactyle) : leur présence fait passer le mélange en MLG ou PTR. */
const GRAMINEES_PRAIRIALES = new Set(["ray_grass", "dactyle"]);

// Repères de montants (€/ha) et leurs sources
// Écorégime 2026 : arrêté du 20 novembre 2026 (JO du 27 novembre 2026, NOR AGRT2630821A) modifiant
// l'arrêté du 16 septembre 2026 (qui fixait 45,46 et 62,05 €/ha). Bonus haies : 20 €/ha.
// Montants encore révisables par un arrêté ultérieur, comme ceux de 2025 en juin 2026.
const ECO_BASE_2026 = 46.34;
const ECO_SUP_2026 = 63.39;
const ECO_BIO_2026 = 110;
export const ECO_2026 = { base: ECO_BASE_2026, sup: ECO_SUP_2026, bio: ECO_BIO_2026 };
// Écorégime 2025 : arrêté du 5 juin 2026 (JO du 12 juin 2026, NOR AGRT2614150A) modifiant l'arrêté du
// 23 septembre 2025 ; le niveau bio passe de 93,39 à 101,67 €/ha.
// https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054237666
export const ECO_2025 = { base: 46.34, sup: 63.39, bio: 101.67 };
// Écorégime 2024 : arrêté du 10 juin 2025 (JO du 13 juin 2025) modifiant l'arrêté du 25 septembre 2024
// (Réussir, « Des aides PAC 2024 revues à la hausse », juin 2025 ; texte Légifrance non consulté)
// https://www.reussir.fr/des-aides-pac-2024-revues-la-hausse-quels-sont-les-aides-concernees-et-quels-sont-les-nouveaux
export const ECO_2024 = { base: 48.35, sup: 66.17, bio: 96.17 };
// Aides couplées : montants définitifs de la campagne 2025 (arrêté du 5 juin 2026)
const COUPLE_LEG_GRAINES_2025 = 138.04;
const COUPLE_LEG_FOURRAGERES_PLAINE_2025 = 141.01;
const COUPLE_LEG_FOURRAGERES_MONTAGNE_2025 = 154;

const SRC_ECO = {
  label: "Arrêté du 20 novembre 2026, montants de l'écorégime 2026 (Légifrance)",
  url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000055150450",
};
const SRC_COUPLE = {
  label: "Notice telepac 2025 des aides couplées végétales",
  url: "https://www1.telepac.agriculture.gouv.fr/telepac/pdf/tas/2025/Dossier-PAC-2025_notice_aides-couplees.pdf",
};
const SRC_MONTANTS_COUPLES = {
  label: "Arrêté du 5 juin 2026, montants des aides couplées 2025 (Légifrance)",
  url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054237685",
};
const SRC_BCAE7 = {
  label: "Fiche technique conditionnalité 2025, BCAE 7 (telepac)",
  url: "https://isis.telepac.agriculture.gouv.fr/telepac/pdf/conditionnalite/2025/technique/Conditionnalite-2025_fiche-technique_BCAE7_rotation.pdf",
};
const SRC_PAC = { label: "La PAC en France (ministère de l'Agriculture)", url: "https://agriculture.gouv.fr/pac" };

/**
 * Barème légumineuses de l'écorégime (instruction DGPE/SDPAC/2026-438, p. 7) :
 * « Légumineuses ≥ 5 % des TA ou > 5 ha : 2 pts ; ou légumineuses ≥ 10 % des TA : 3 pts ».
 */
export function pointsLegumineuses(part: number, surfaceHa: number): number {
  if (part >= 0.1 - 1e-9) return 3;
  return part >= 0.05 - 1e-9 || surfaceHa > 5 ? 2 : 0;
}

function paliers(part: number, seuils: [number, number][]): number {
  let pts = 0;
  for (const [s, p] of seuils) if (part >= s - 1e-9) pts = p;
  return pts;
}

/** Barème « autres cultures » : 5 % : 1 pt ; 10 % : 2 ; 25 % : 3 ; 50 % : 4 ; 75 % : 5 (même source). */
export const pointsAutresCultures = (part: number) =>
  paliers(part, [[0.05, 1], [0.1, 2], [0.25, 3], [0.5, 4], [0.75, 5]]);
/** Barème prairies temporaires et jachères IAE : 5 % : 2 pts ; 30 % : 3 ; 50 % : 4 (même source). */
export const pointsPrairies = (part: number) => paliers(part, [[0.05, 2], [0.3, 3], [0.5, 4]]);
/** Céréales d'hiver ou de printemps : 1 pt dès 10 % des terres arables (même source). */
export const pointsCereales = (part: number) => (part >= 0.1 - 1e-9 ? 1 : 0);
/** Points requis sur les terres arables : 4 pour le niveau de base, 5 pour le niveau supérieur. */
export const POINTS_NIVEAU_BASE = 4;
export const POINTS_NIVEAU_SUPERIEUR = 5;

// Libellés et barèmes de l'écorégime (instruction DGPE/SDPAC/2026-438, p. 7-8)
const LEG = "Protéagineux et légumineuses fourragères";
const BAREME_LEG = "≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
const BAREME_AUTRES = "≥ 5 % des terres arables : 1 pt ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5";
const BAREME_PRAIRIES = "≥ 5 % des terres arables : 2 pts ; ≥ 30 % : 3 ; ≥ 50 % : 4";
// Notice « cultures et précisions » 2025 : CPL précision 001 récolte en grains, 002 récolte plante entière
const CPL = {
  code: "CPL",
  libelle:
    "Mélange multi-espèces sans graminées prairiales et sans prédominance de légumineuses, précision 001 récolte en grains ou 002 récolte plante entière (fourrage) selon la destination",
};

/** Composition de l'association : groupes d'espèces, mode d'implantation et parts des légumineuses. */
interface Composition {
  specs: PlantSpec[];
  cereales: PlantSpec[];
  oleagineux: PlantSpec[];
  grainLegumes: PlantSpec[];
  forageLegumes: PlantSpec[];
  graminees: PlantSpec[];
  autres: PlantSpec[];
  vegetables: PlantSpec[];
  couvert: boolean;
  bandes: boolean;
  /** Nombre d'espèces du plan (bandes CID ou CIT) */
  nbMembres: number;
  partGraines: number;
  partFourrageres: number;
  partLeg: number;
  seulementLegumineuses: boolean;
  /** Semis d'hiver (août à décembre), pour les mélanges de céréales */
  hiver: boolean;
  /** Part de la parcelle dans les terres arables */
  part: number;
  parcelHa: number;
}

/** Classement telepac du mélange et sa place dans l'écorégime. */
interface Classement {
  typeMelange: string;
  codeTelepac: AidesResult["codeTelepac"];
  categorie: string;
  bareme: string;
  points: number;
  /** Aide couplée ouverte par le code retenu (une seule aide couplée par surface) */
  aideCouplee: "graines" | "fourrageres" | null;
}

/** Groupes d'espèces, mode d'implantation et parts des légumineuses dans les semences. */
function composer(assoc: AssociationRecommendation, parcelHa: number, part: number): Composition {
  const specs = assoc.species.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
  const grainLegumes = specs.filter((p) => p.category === "legumineuse");
  const forageLegumes = specs.filter((p) => p.category === "couvert" && p.nitrogen_fixer);

  // Mode d'implantation : couvert non récolté, bandes alternées ou mélange sur le rang
  const couvert = estCouvert(assoc);
  const spec = planSpec({ kind: "mixte", score: assoc.score, item: assoc });
  const bandes =
    !couvert &&
    !specs.some((p) => VEGETABLES.has(p.category)) &&
    spec.members.length > 1 &&
    spec.members.some((m) => m.defaultWidthM > 0);

  // Parts des légumineuses dans les semences du mélange, en poids (doses de la fiche de semis)
  const fiche = ficheAssociation(assoc, parcelHa);
  // Parts calculées sur 100 ha : les kg sont arrondis, et sur une petite parcelle l'arrondi changerait
  // le code telepac et l'éligibilité alors que les doses à l'hectare sont les mêmes
  const fichePart = ficheAssociation(assoc, 100);
  const kgTotal = fichePart.rows.reduce((t, r) => t + (r.kg ?? 0), 0);
  const partPoids = (groupe: PlantSpec[]) => {
    const ids = new Set(groupe.map((p) => p.id));
    const kg = fichePart.rows.filter((r) => ids.has(r.id)).reduce((t, r) => t + (r.kg ?? 0), 0);
    return kgTotal > 0 ? kg / kgTotal : 0;
  };
  const partGraines = partPoids(grainLegumes);
  const partFourrageres = partPoids(forageLegumes);

  return {
    specs,
    cereales: specs.filter((p) => p.category === "cereale"),
    oleagineux: specs.filter((p) => p.category === "oleagineux"),
    grainLegumes,
    forageLegumes,
    graminees: specs.filter((p) => GRAMINEES_PRAIRIALES.has(p.id)),
    autres: specs.filter((p) => p.category === "couvert" && !p.nitrogen_fixer && !GRAMINEES_PRAIRIALES.has(p.id)),
    vegetables: specs.filter((p) => VEGETABLES.has(p.category)),
    couvert,
    bandes,
    nbMembres: spec.members.length,
    partGraines,
    partFourrageres,
    partLeg: partGraines + partFourrageres,
    seulementLegumineuses: specs.length > 0 && grainLegumes.length + forageLegumes.length === specs.length,
    // Saison de semis pour les mélanges de céréales : hiver si le semis tombe d'août à décembre
    hiver: fiche.fenetreSemis.some((m) => m >= 8),
    part,
    parcelHa,
  };
}

/** Classement dans la catégorie « Protéagineux et légumineuses fourragères ». */
function classementLegumineuses(
  c: Composition,
  typeMelange: string,
  codeTelepac: AidesResult["codeTelepac"],
  aideCouplee: Classement["aideCouplee"],
): Classement {
  return { typeMelange, codeTelepac, categorie: LEG, bareme: BAREME_LEG, points: pointsLegumineuses(c.part, c.parcelHa), aideCouplee };
}

/** Classement dans la catégorie « Autres cultures ». */
function classementAutres(c: Composition, typeMelange: string, codeTelepac: AidesResult["codeTelepac"]): Classement {
  return {
    typeMelange,
    codeTelepac,
    categorie: "Autres cultures",
    bareme: BAREME_AUTRES,
    points: pointsAutresCultures(c.part),
    aideCouplee: null,
  };
}

/** Couvert non récolté : jachère mellifère (JAC) à partir de 5 espèces, sinon pas de code propre. */
function classementCouvert(c: Composition): Classement {
  return {
    typeMelange: "Couvert non récolté (interculture ou jachère mellifère)",
    codeTelepac:
      c.specs.length >= 5
        ? {
            code: "JAC",
            libelle: "Jachère, précision 002 « jachère mellifère », si les espèces figurent sur la liste nationale",
          }
        : null,
    categorie: "Prairies temporaires et jachères (jachère cochée IAE seulement)",
    bareme: `Un couvert d'interculture ne rapporte pas de point. Une jachère mellifère cochée IAE compte dans les prairies temporaires et jachères (${BAREME_PRAIRIES}) ou comme élément favorable à la biodiversité (1 m² vaut 1,5 m²).`,
    points: 0,
    aideCouplee: null,
  };
}

// Codes inter-rangs selon le nombre de cultures en bandes (2 : CID, 3 : CIT)
const CODES_INTER_RANGS: Record<number, { code: string; libelle: string }> = {
  2: { code: "CID", libelle: "Cultures conduites en inter-rangs, 2 cultures représentant chacune plus de 25 %" },
  3: { code: "CIT", libelle: "Cultures conduites en inter-rangs, 3 cultures représentant chacune plus de 25 %" },
};

/** Cultures en bandes alternées : code inter-rangs, points à confirmer. */
function classementBandes(c: Composition): Classement {
  return {
    typeMelange: "Cultures en bandes alternées",
    codeTelepac: CODES_INTER_RANGS[c.nbMembres] ?? null,
    categorie: "Selon les cultures présentes",
    bareme: "La notice classe ces parcelles « selon les cultures présentes » sans dire comment la surface se répartit : points à confirmer.",
    points: 0,
    aideCouplee: null,
  };
}

/** Mélange avec graminées prairiales (section 1.5 de la notice) : MLG si légumineuses prépondérantes, sinon PTR. */
function classementGraminees(c: Composition): Classement {
  if (c.partLeg > 0.5) {
    return classementLegumineuses(
      c,
      "Mélange de légumineuses prépondérantes et de graminées fourragères",
      {
        code: "MLG",
        libelle: "Mélange de légumineuses prépondérantes et de graminées fourragères de 5 ans ou moins, précision 001 implanté l'année de la demande",
      },
      "fourrageres",
    );
  }
  return {
    typeMelange: "Prairie temporaire ou mélange avec graminées",
    codeTelepac: { code: "PTR", libelle: "Prairie temporaire de 5 ans ou moins et autre mélange avec graminées" },
    categorie: "Prairies temporaires et jachères",
    bareme: BAREME_PRAIRIES,
    points: pointsPrairies(c.part),
    aideCouplee: null,
  };
}

/** Légumineuses à graines prépondérantes (MPC) : précision 001 avec céréales seules, sinon 002. */
function classementMPC(c: Composition): Classement {
  const p001 = c.cereales.length > 0 && !c.oleagineux.length && !c.autres.length && !c.forageLegumes.length;
  return classementLegumineuses(
    c,
    "Mélange à légumineuses à graines prépondérantes",
    {
      code: "MPC",
      libelle: p001
        ? "Mélange multi-espèces avec légumineuses à graines prépondérantes, précision 001 légumineuses à graines et céréales"
        : "Mélange multi-espèces avec légumineuses à graines prépondérantes, précision 002 autre mélange avec céréales et/ou oléagineux",
    },
    p001 ? "graines" : null,
  );
}

/** Légumineuses fourragères prépondérantes (MLC) : précision 001 avec céréales ou oléagineux seuls, sinon 002. */
function classementMLC(c: Composition): Classement {
  const p001 = c.cereales.length + c.oleagineux.length > 0 && !c.autres.length && !c.grainLegumes.length;
  return classementLegumineuses(
    c,
    "Mélange à légumineuses fourragères prépondérantes",
    {
      code: "MLC",
      libelle: p001
        ? "Mélange multi-espèces avec légumineuses fourragères prépondérantes sans graminées prairiales, précision 001 avec céréales et/ou oléagineux uniquement"
        : "Mélange multi-espèces avec légumineuses fourragères prépondérantes sans graminées prairiales, précision 002 autre mélange",
    },
    p001 ? "fourrageres" : null,
  );
}

/** Mélange de céréales entre elles, d'hiver (MCR) ou de printemps (MCS). */
function classementCereales(c: Composition): Classement {
  return {
    typeMelange: c.hiver ? "Mélange de céréales d'hiver" : "Mélange de céréales de printemps",
    codeTelepac: c.hiver
      ? { code: "MCR", libelle: "Mélange de céréales ou pseudo-céréales d'hiver entre elles" }
      : { code: "MCS", libelle: "Mélange de céréales ou pseudo-céréales de printemps entre elles" },
    categorie: c.hiver ? "Céréales d'hiver" : "Céréales de printemps",
    bareme: "≥ 10 % des terres arables : 1 pt",
    points: pointsCereales(c.part),
    aideCouplee: null,
  };
}

/** Type de mélange, code et catégorie d'écorégime : notice telepac 2025 « cultures et précisions ». */
function classer(c: Composition): Classement {
  if (c.couvert) return classementCouvert(c);
  if (c.vegetables.length) return classementAutres(c, "Association maraîchère", null);
  if (c.bandes) return classementBandes(c);
  if (c.graminees.length) return classementGraminees(c);
  if (c.seulementLegumineuses) {
    return classementLegumineuses(
      c,
      "Mélange de légumineuses",
      // Annexe de la notice aides couplées 2025 : MLF précision 001 (grains) pour l'aide aux légumineuses
      // à graines, précision 002 (plante entière) pour l'aide aux légumineuses fourragères
      c.grainLegumes.length
        ? { code: "MLF", libelle: "Mélange de légumineuses à graines ou fourragères pures, précision 001 récolte en grains" }
        : { code: "MLF", libelle: "Mélange de légumineuses à graines ou fourragères pures, précision 002 récolte plante entière" },
      c.grainLegumes.length ? "graines" : "fourrageres",
    );
  }
  if (c.partLeg > 0.5 && c.partGraines >= c.partFourrageres) return classementMPC(c);
  if (c.partLeg > 0.5) return classementMLC(c);
  if (c.grainLegumes.length || c.forageLegumes.length || c.oleagineux.length || c.autres.length) {
    return classementAutres(c, "Mélange sans prédominance de légumineuses", CPL);
  }
  return classementCereales(c);
}

const SAISIR_SURFACE =
  "Saisissez les terres arables de toute l'exploitation : les points se calculent sur l'ensemble de l'assolement, pas sur une parcelle.";

/** Explication de l'écorégime : niveau bio, points apportés, ou simple contribution à l'assolement. */
function pourquoiEcoregime(cl: Classement, part: number, bio: boolean | undefined, surfaceConnue: boolean): string {
  if (bio) return "En agriculture biologique (toute l'exploitation certifiée), l'écorégime est versé au niveau spécifique bio.";
  const pluriel = cl.points > 1 ? "s" : "";
  const seuils = `il en faut ${POINTS_NIVEAU_BASE} pour le niveau de base, ${POINTS_NIVEAU_SUPERIEUR} pour le niveau supérieur, cumulés sur tout l'assolement`;
  if (!surfaceConnue) {
    if (cl.points > 0)
      return `Surface de l'exploitation non renseignée. Si cette parcelle était toute votre surface en terres arables, elle rapporterait ${cl.points} point${pluriel} dans la catégorie « ${cl.categorie} » (${seuils}). ${SAISIR_SURFACE}`;
    return `Surface de l'exploitation non renseignée. Même si cette parcelle était toute votre surface en terres arables, elle n'apporterait pas de point dans la catégorie « ${cl.categorie} ». ${SAISIR_SURFACE}`;
  }
  if (cl.points > 0)
    return `La parcelle compte dans la catégorie « ${cl.categorie} » et rapporte ${cl.points} point${pluriel} : ${seuils}.`;
  return `Seule, la parcelle n'apporte pas de point dans la catégorie « ${cl.categorie} » (${(part * 100).toFixed(1).replace(".", ",")} % des terres arables) : elle contribue avec le reste de l'assolement.`;
}

/** 1. Écorégime, estimé sur toutes les terres arables. */
function aideEcoregime(cl: Classement, ta: number, part: number, opts: AidesOptions, surfaceConnue: boolean): Aide {
  const ecoRate = opts.bio ? ECO_BIO_2026 : ECO_SUP_2026;
  return {
    id: "ecoregime",
    titre: "Écorégime (voie des pratiques ou bio)",
    financeur: "UE · 1er pilier PAC (FEAGA)",
    // Une parcelle seule ne donne jamais les 4 points : l'accès dépend de tout l'assolement
    eligibilite: opts.bio ? "oui" : "possible",
    pourquoi: pourquoiEcoregime(cl, part, opts.bio, surfaceConnue),
    montant: opts.bio
      ? `${fr(ECO_BIO_2026)} €/ha au niveau bio, montant indicatif 2026 (arrêté du 20 novembre 2026 ; ${fr(ECO_2025.bio)} €/ha en 2025)`
      : `Montants indicatifs : ${fr(ECO_BASE_2026)} €/ha au niveau de base, ${fr(ECO_SUP_2026)} €/ha au niveau supérieur en 2026 (arrêté du 20 novembre 2026) ; ${fr(ECO_2025.base)} et ${fr(ECO_2025.sup)} €/ha en 2025, ${fr(ECO_2024.base)} et ${fr(ECO_2024.sup)} €/ha en 2024. Versés sur toutes les surfaces admissibles`,
    estimationEur: ta * ecoRate,
    estimationLabel: `${surfaceConnue ? "sur" : "si cette parcelle était toute votre surface, sur"} ${ta.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ha de terres arables, ${opts.bio ? "au niveau bio" : "si l'exploitation atteint le niveau supérieur"}, au montant indicatif 2026`,
    conditions: [
      `${POINTS_NIVEAU_BASE} points donnent le niveau de base, ${POINTS_NIVEAU_SUPERIEUR} points ou plus le niveau supérieur ; les points se cumulent sur tout l'assolement.`,
      `Barème des légumineuses : ${BAREME_LEG}.`,
      "Une exploitation de moins de 10 ha de terres arables reçoit 2 points d'office ; les prairies permanentes en rapportent aussi (1 point dès 10 % de la SAU).",
      "Le niveau est accordé si les exigences de chaque type de surface (terres arables, prairies, cultures permanentes) sont respectées ; une catégorie de moins de 5 % de la surface est exonérée.",
      "Des légumineuses prépondérantes au semis classent le mélange dans la catégorie « Protéagineux et légumineuses fourragères » (jusqu'à 3 points).",
    ],
    demarche: "Cocher l'écorégime et la voie choisie dans la déclaration PAC sur telepac (avant le 15 mai).",
    source: SRC_ECO,
  };
}

/** Montant en euros au format français (« 45,46 »). */
const fr = (x: number) => x.toLocaleString("fr-FR");

/** Part en pourcentage arrondi (« 42 % »). */
const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Exclusion générale des aides couplées : couvert non récolté ou bandes déclarées en inter-rangs. */
function exclusionCouplees(c: Composition): string | null {
  if (c.couvert) return "Couvert non récolté : une jachère n'ouvre pas droit aux aides couplées, réservées aux cultures récoltées.";
  if (c.bandes)
    return "Cultures en bandes déclarées en inter-rangs (CID / CIT) : la notice telepac les exclut des aides couplées. Aucun texte ne dit si chaque bande peut être déclarée en parcelle séparée : à faire valider par la DDT(M). Semées en mélange sur le rang, les mêmes espèces se déclarent comme un mélange (MPC, MLC ou CPL selon les espèces).";
  return null;
}

/** 2. Aide couplée aux légumineuses à graines. */
function aideCoupleeGraines(c: Composition, cl: Classement, exclusion: string | null, raisonCode: string): Aide {
  const elig: Eligibilite = !exclusion && cl.aideCouplee === "graines" ? "possible" : "non";
  const motifMelange = c.seulementLegumineuses
    ? "mélange de légumineuses (MLF), éligible."
    : `les légumineuses à graines font ${pct(c.partGraines)} des semences en poids, au-dessus du seuil de 50 %. La notice ne dit pas si ce seuil se compte en poids ou en nombre de graines : en nombre, la part des légumineuses, aux graines plus lourdes, est plus faible. À confirmer avec le semencier.`;
  let refus = raisonCode;
  if (c.partLeg <= 0.5 && !c.seulementLegumineuses)
    refus = `Les légumineuses ne font que ${pct(c.partLeg)} des semences en poids : il en faut plus de 50 % du mélange semé.`;
  const accord = `${c.grainLegumes.map((p) => p.common_name).join(", ")} récoltés en grain : ${motifMelange}`;
  return {
    id: "couple-graines",
    titre: "Aide couplée aux légumineuses à graines",
    financeur: "UE · 1er pilier PAC (FEAGA)",
    eligibilite: elig,
    pourquoi: exclusion ?? (elig === "possible" ? accord : refus),
    montant: `${fr(COUPLE_LEG_GRAINES_2025)} €/ha, montant indicatif (définitif pour la campagne 2025, refixé chaque année)`,
    estimationEur: elig === "non" ? undefined : c.parcelHa * COUPLE_LEG_GRAINES_2025,
    estimationLabel: "pour cette parcelle, au montant indicatif 2025, si les conditions sont remplies",
    conditions: [
      "Récolte en graines, après le stade de maturité laiteuse (code MPC précision 001, ou MLF précision 001 récolte en grains).",
      "En mélange avec des céréales : protéagineux à plus de 50 % du mélange de semences implanté (code MPC, précision 001).",
      "Une même surface ne peut recevoir qu'une seule aide couplée.",
      "Garder les factures et étiquettes de semences pour justifier la composition du mélange.",
    ],
    demarche: "Demander l'aide couplée dans la déclaration PAC, sur les parcelles concernées.",
    source: SRC_COUPLE,
  };
}

/** 3. Aide couplée aux légumineuses fourragères (montant majoré en montagne). */
function aideCoupleeFourrageres(c: Composition, cl: Classement, exclusion: string | null, raisonCode: string, opts: AidesOptions): Aide {
  const rate = opts.montagne ? COUPLE_LEG_FOURRAGERES_MONTAGNE_2025 : COUPLE_LEG_FOURRAGERES_PLAINE_2025;
  const elig: Eligibilite = !exclusion && cl.aideCouplee === "fourrageres" ? "possible" : "non";
  // Motif du refus, du plus déterminant au plus général
  let refus = raisonCode;
  if (cl.aideCouplee === "graines")
    refus = "Une même surface ne peut recevoir qu'une seule aide couplée : ici, celle des légumineuses à graines.";
  else if (c.partLeg <= 0.5)
    refus = `Les légumineuses ne font que ${pct(c.partLeg)} des semences en poids, avec les doses de la fiche de semis : il en faut plus de 50 % du mélange semé, en nombre de graines. Un mélange plus riche en légumineuses peut le rendre éligible.`;
  const accord = `${c.forageLegumes.map((p) => p.common_name).join(", ")} : éligible si les légumineuses dépassent 50 % du mélange semé, compté en nombre de graines (ici ${pct(c.partLeg)} en poids, à confirmer avec le semencier), et si vous êtes éleveur ou sous contrat avec un éleveur.`;
  return {
    id: "couple-fourrageres",
    titre: "Aide couplée aux légumineuses fourragères",
    financeur: "UE · 1er pilier PAC (FEAGA)",
    eligibilite: elig,
    pourquoi: exclusion ?? (elig === "possible" ? accord : refus),
    montant: `${fr(COUPLE_LEG_FOURRAGERES_PLAINE_2025)} €/ha en plaine et piémont, ${fr(COUPLE_LEG_FOURRAGERES_MONTAGNE_2025)} €/ha en montagne, montants indicatifs (définitifs pour la campagne 2025, refixés chaque année)`,
    estimationEur: elig === "non" ? undefined : c.parcelHa * rate,
    estimationLabel: "pour cette parcelle, au montant indicatif 2025, si les conditions sont remplies",
    conditions: [
      "Légumineuses fourragères à au moins 50 % des semences à l'implantation, prépondérance comptée en nombre de graines.",
      "Détenir au moins 5 UGB herbivores ou monogastriques, ou avoir un contrat direct de fourniture avec un éleveur.",
      c.graminees.length
        ? "Mélange avec graminées (code MLG) : éligible l'année du semis seulement."
        : "Mélange avec céréales ou oléagineux uniquement (code MLC, précision 001).",
      "Une même surface ne peut recevoir qu'une seule aide couplée.",
    ],
    demarche: "Demander l'aide couplée dans la déclaration PAC, avec le contrat éleveur le cas échéant.",
    source: SRC_MONTANTS_COUPLES,
  };
}

/** 4 à 7. MAEC, bio, investissements et conditionnalité : des repères sans montant chiffré. */
function aidesSansEstimation(opts: AidesOptions): Aide[] {
  return [
    // 4. MAEC
    {
      id: "maec",
      titre: "Mesures agro-environnementales et climatiques (MAEC)",
      financeur: "UE · second pilier PAC (FEADER) + État / Région",
      eligibilite: "possible",
      pourquoi:
        "Les associations à légumineuses servent les objectifs de réduction d'engrais azotés, de couverture des sols et de biodiversité visés par plusieurs MAEC.",
      conditions: [
        "Engagement de 5 ans, sur un territoire ouvert par un projet agro-environnemental et climatique (PAEC).",
        "Cahier des charges et montants propres à chaque mesure et à chaque région.",
      ],
      demarche: "Se renseigner auprès de la DDT(M) ou de la chambre d'agriculture, puis s'engager dans la déclaration PAC.",
      source: SRC_PAC,
    },
    // 5. Bio
    {
      id: "bio",
      titre: opts.bio ? "MAEC et aide à la conversion bio" : "Aide à la conversion à l'agriculture biologique",
      financeur: "UE · second pilier PAC (FEADER) + État / Région",
      eligibilite: opts.bio ? "oui" : "possible",
      pourquoi:
        "Les associations céréales-légumineuses sont un levier clé en bio pour l'azote et la maîtrise des adventices.",
      conditions: ["Engagement de 5 ans et certification par un organisme agréé."],
      demarche: "Notification à l'Agence Bio, contrat avec un organisme certificateur, demande dans la déclaration PAC.",
      source: SRC_PAC,
    },
    // 6. Investissements
    {
      id: "investissements",
      titre: "Aides à l'investissement (PCAE, appels à projets régionaux)",
      financeur: "UE · second pilier PAC (FEADER) + État / Région",
      eligibilite: "possible",
      pourquoi:
        "Une culture mixte demande souvent un trieur-séparateur, un semoir adapté ou un stockage séparé des grains, finançables par les appels à projets des Régions.",
      conditions: ["Dépenses éligibles, taux et calendrier fixés par chaque Région ; dépôt avant l'achat."],
      demarche: "Consulter l'appel à projets PCAE végétal de votre Région et déposer le dossier avant de commander le matériel.",
      source: SRC_PAC,
    },
    // 7. Conditionnalité
    {
      id: "bcae7",
      titre: "Conditionnalité : rotation et diversification (BCAE 7)",
      financeur: "Conditionnalité PAC",
      eligibilite: "oui",
      pourquoi:
        "Un mélange à légumineuses prépondérantes (MPC, MLC) ou un CPL forme sa propre catégorie de culture pour la BCAE 7 ; des bandes déclarées en CID ou CIT respectent la rotation par nature.",
      conditions: [
        "Condition du versement de toutes les aides PAC, pas une aide en soi.",
        "Au choix : rotation (sur au moins 35 % des terres arables cultivées, culture principale différente de l'année précédente, plus un critère pluriannuel par parcelle) ou diversification (2 cultures de 10 à 30 ha de terres arables, 3 au-delà).",
        "Exemptés : 10 ha de terres arables ou moins, exploitation entièrement en bio, ou plus de 75 % des terres arables en herbe, légumineuses ou jachère.",
      ],
      demarche: "Indiquer le critère choisi (rotation ou diversification) dans la déclaration PAC.",
      source: SRC_BCAE7,
    },
  ];
}

/** Étape de déclaration telepac : avec le code retenu, ou la conduite à tenir sans code. */
function etapeDeclaration(codeTelepac: AidesResult["codeTelepac"], couvert: boolean): string {
  if (codeTelepac) return `Déclarer la parcelle sur telepac avant le 15 mai avec le code ${codeTelepac.code} (${codeTelepac.libelle}).`;
  if (couvert) return "En interculture, déclarer la culture principale comme d'habitude ; le couvert ne change pas le code.";
  return "Déclarer la parcelle sur telepac avant le 15 mai avec le code de mélange de la notice « cultures et précisions » (le mélange n'est pas à légumineuses prépondérantes).";
}

/** Ce qu'il faut déclarer quand aucun code de mélange ne s'applique. */
function declarationSansCode(c: Composition): string {
  if (c.couvert)
    return "En interculture, la parcelle garde le code de sa culture principale. Le couvert se déclare en culture secondaire s'il est en place du 15 novembre au 15 février.";
  if (c.vegetables.length) return "Déclarer la culture maraîchère principale de la planche.";
  if (c.bandes) return "La notice ne prévoit de code inter-rangs que pour 2 ou 3 cultures : voir avec la DDT(M).";
  return "Déclarer la culture principale de la parcelle.";
}

export function computeAides(assoc: AssociationRecommendation, parcelHa: number, opts: AidesOptions = {}): AidesResult {
  // Une surface saisie arrondie à la parcelle près compte comme la parcelle seule
  const saisie = opts.terresArablesHa ?? parcelHa;
  const ta = Math.max(Math.abs(saisie - parcelHa) < 0.01 ? parcelHa : saisie, parcelHa, 0.01);
  const part = parcelHa / ta;
  // Surface de l'exploitation inconnue : non saisie, ou égale à la parcelle (valeur par défaut des écrans)
  // sans confirmation. Les points sont alors une hypothèse « si cette parcelle était toute votre surface ».
  const surfaceConnue = opts.surfaceExploitationConnue ?? ta - parcelHa >= 0.01;

  const c = composer(assoc, parcelHa, part);
  const cl = classer(c);
  const { codeTelepac } = cl;

  const aides: Aide[] = [aideEcoregime(cl, ta, part, opts, surfaceConnue)];

  // 2 et 3. Aides couplées aux légumineuses : une seule par surface, et seulement pour les codes
  // que l'annexe de la notice déclare éligibles (MPC 001, MLC 001, MLG 001, MLF).
  const exclusion = exclusionCouplees(c);
  const raisonCode = codeTelepac
    ? `Déclaré en ${codeTelepac.code} (${codeTelepac.libelle}), ce mélange n'ouvre pas droit à cette aide : l'annexe de la notice la réserve à d'autres codes.`
    : "Ce type de mélange n'ouvre pas droit à cette aide.";
  if (c.grainLegumes.length) aides.push(aideCoupleeGraines(c, cl, exclusion, raisonCode));
  if (c.forageLegumes.length) aides.push(aideCoupleeFourrageres(c, cl, exclusion, raisonCode, opts));
  aides.push(...aidesSansEstimation(opts));

  const demarches = [
    "Choisir la composition et noter les proportions de semences (factures à conserver).",
    etapeDeclaration(codeTelepac, c.couvert),
    "Cocher l'écorégime et, si éligible, les aides couplées aux légumineuses.",
    "Pour les MAEC, le bio et les investissements : contacter la DDT(M), la chambre d'agriculture ou la Région.",
  ];

  return {
    typeMelange: cl.typeMelange,
    codeTelepac,
    sansCode: declarationSansCode(c),
    ecoRegime: { categorie: cl.categorie, points: cl.points, bareme: cl.bareme, partTerresArables: part, surfaceConnue },
    aides,
    demarches,
  };
}

