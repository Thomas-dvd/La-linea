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
 * Règles reprises du module de conformité PAC de l'ancienne version (campagne 2026 :
 * instruction écorégime DGPE/SDPAC/2026-438, fiches conditionnalité 2026). Les montants sont des
 * repères publiés pour les campagnes indiquées : ils sont fixés chaque année par arrêté et doivent
 * être confirmés sur telepac.
 */

export const AIDES_CAMPAGNE = 2026;

export type Financeur = "UE · 1er pilier PAC (FEAGA)" | "UE · 2nd pilier PAC (FEADER) + État / Région" | "Conditionnalité PAC";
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
  };
  aides: Aide[];
  demarches: string[];
}

export interface AidesOptions {
  /** Terres arables de l'exploitation (ha) ; par défaut la surface de la parcelle */
  terresArablesHa?: number;
  bio?: boolean;
  montagne?: boolean;
}

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

const VEGETABLES = new Set(["legume_fruit", "legume_racine", "legume_feuille", "aromatique"]);
/** Graminées prairiales (ray-grass, dactyle) : leur présence fait passer le mélange en MLG ou PTR. */
const GRAMINEES_PRAIRIALES = new Set(["ray_grass", "dactyle"]);

// Repères de montants (€/ha) et leurs sources
// Écorégime : montants de la campagne 2026 (arrêté du 16 septembre 2026)
const ECO_BASE_2026 = 45.46;
const ECO_SUP_2026 = 62.05;
const ECO_BIO_2026 = 110;
// Aides couplées : montants définitifs de la campagne 2025 (arrêté du 5 juin 2026)
const COUPLE_LEG_GRAINES_2025 = 138.04;
const COUPLE_LEG_FOURRAGERES_PLAINE_2025 = 141.01;
const COUPLE_LEG_FOURRAGERES_MONTAGNE_2025 = 154;

const SRC_ECO = {
  label: "Arrêté du 16 septembre 2026, montants de l'écorégime 2026 (Légifrance)",
  url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054930379",
};
const SRC_COUPLE = {
  label: "Notice telepac 2025 des aides couplées végétales",
  url: "https://www1.telepac.agriculture.gouv.fr/telepac/pdf/tas/2025/Dossier-PAC-2025_notice_aides-couplees.pdf",
};
const SRC_MONTANTS_COUPLES = {
  label: "Arrêté du 5 juin 2026, montants des aides couplées 2025 (Légifrance)",
  url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054237685",
};
const SRC_TELEPAC = { label: "telepac", url: "https://telepac.agriculture.gouv.fr" };
const SRC_PAC = { label: "La PAC en France (ministère de l'Agriculture)", url: "https://agriculture.gouv.fr/pac" };

/** Barème légumineuses de l'écorégime : 3 points dès 10 %, 2 points dès 5 % ou plus de 5 ha. */
function pointsLegumineuses(part: number, parcelHa: number): number {
  if (part >= 0.1) return 3;
  return part >= 0.05 || parcelHa > 5 ? 2 : 0;
}

function paliers(part: number, seuils: [number, number][]): number {
  let pts = 0;
  for (const [s, p] of seuils) if (part >= s - 1e-9) pts = p;
  return pts;
}


export function computeAides(assoc: AssociationRecommendation, parcelHa: number, opts: AidesOptions = {}): AidesResult {
  const specs = assoc.species.map((s) => PLANT_BY_ID.get(s.id)).filter((p): p is PlantSpec => !!p);
  // Une surface saisie arrondie à la parcelle près compte comme la parcelle seule
  const saisie = opts.terresArablesHa ?? parcelHa;
  const ta = Math.max(Math.abs(saisie - parcelHa) < 0.01 ? parcelHa : saisie, parcelHa, 0.01);
  const part = parcelHa / ta;

  const cereales = specs.filter((p) => p.category === "cereale");
  const oleagineux = specs.filter((p) => p.category === "oleagineux");
  const grainLegumes = specs.filter((p) => p.category === "legumineuse");
  const forageLegumes = specs.filter((p) => p.category === "couvert" && p.nitrogen_fixer);
  const graminees = specs.filter((p) => GRAMINEES_PRAIRIALES.has(p.id));
  const autres = specs.filter((p) => p.category === "couvert" && !p.nitrogen_fixer && !GRAMINEES_PRAIRIALES.has(p.id));
  const vegetables = specs.filter((p) => VEGETABLES.has(p.category));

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
  const partLeg = partGraines + partFourrageres;
  const seulementLegumineuses = specs.length > 0 && grainLegumes.length + forageLegumes.length === specs.length;

  // Saison de semis pour les mélanges de céréales : hiver si le semis tombe d'août à décembre
  const hiver = fiche.fenetreSemis.some((m) => m >= 8);

  // Type de mélange, code et catégorie d'écorégime : notice telepac 2025 « cultures et précisions »
  let typeMelange: string;
  let codeTelepac: AidesResult["codeTelepac"] = null;
  let categorie: string;
  let bareme: string;
  let points: number;
  /** Aide couplée ouverte par le code retenu (une seule aide couplée par surface) */
  let aideCouplee: "graines" | "fourrageres" | null = null;
  const ptsLegumineuses = pointsLegumineuses(part, parcelHa);
  const ptsAutres = paliers(part, [[0.05, 1], [0.1, 2], [0.25, 3], [0.5, 4], [0.75, 5]]);
  const ptsPrairies = paliers(part, [[0.05, 2], [0.3, 3], [0.5, 4]]);
  const LEG = "Protéagineux et légumineuses fourragères";
  const BAREME_LEG = "≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
  const BAREME_AUTRES = "≥ 5 % des terres arables : 1 pt ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5";
  const BAREME_PRAIRIES = "≥ 5 % des terres arables : 2 pts ; ≥ 30 % : 3 ; ≥ 50 % : 4";
  const CPL = {
    code: "CPL",
    libelle: "Mélange multi-espèces sans graminées prairiales et sans prédominance de légumineuses, précision 001 récolte en grains",
  };

  if (couvert) {
    typeMelange = "Couvert non récolté (interculture ou jachère mellifère)";
    codeTelepac =
      specs.length >= 5
        ? {
            code: "JAC",
            libelle: "Jachère, précision 002 « jachère mellifère », si les espèces figurent sur la liste nationale",
          }
        : null;
    categorie = "Prairies temporaires et jachères (jachère cochée IAE seulement)";
    bareme = `Un couvert d'interculture ne rapporte pas de point. Une jachère mellifère cochée IAE compte dans les prairies temporaires et jachères (${BAREME_PRAIRIES}) ou comme élément favorable à la biodiversité (1 m² vaut 1,5 m²).`;
    points = 0;
  } else if (vegetables.length) {
    typeMelange = "Association maraîchère";
    categorie = "Autres cultures";
    bareme = BAREME_AUTRES;
    points = ptsAutres;
  } else if (bandes) {
    typeMelange = "Cultures en bandes alternées";
    codeTelepac =
      spec.members.length === 2
        ? { code: "CID", libelle: "Cultures conduites en inter-rangs, 2 cultures représentant chacune plus de 25 %" }
        : spec.members.length === 3
          ? { code: "CIT", libelle: "Cultures conduites en inter-rangs, 3 cultures représentant chacune plus de 25 %" }
          : null;
    categorie = "Selon les cultures présentes";
    bareme = "La notice classe ces parcelles « selon les cultures présentes » sans dire comment la surface se répartit : points à confirmer.";
    points = 0;
  } else if (graminees.length) {
    // Mélange avec graminées prairiales (section 1.5 de la notice)
    if (partLeg > 0.5) {
      typeMelange = "Mélange de légumineuses prépondérantes et de graminées fourragères";
      codeTelepac = {
        code: "MLG",
        libelle: "Mélange de légumineuses prépondérantes et de graminées fourragères de 5 ans ou moins, précision 001 implanté l'année de la demande",
      };
      categorie = LEG;
      bareme = BAREME_LEG;
      points = ptsLegumineuses;
      aideCouplee = "fourrageres";
    } else {
      typeMelange = "Prairie temporaire ou mélange avec graminées";
      codeTelepac = { code: "PTR", libelle: "Prairie temporaire de 5 ans ou moins et autre mélange avec graminées" };
      categorie = "Prairies temporaires et jachères";
      bareme = BAREME_PRAIRIES;
      points = ptsPrairies;
    }
  } else if (seulementLegumineuses) {
    typeMelange = "Mélange de légumineuses";
    codeTelepac = { code: "MLF", libelle: "Mélange de légumineuses à graines ou fourragères pures" };
    categorie = LEG;
    bareme = BAREME_LEG;
    points = ptsLegumineuses;
    aideCouplee = grainLegumes.length ? "graines" : "fourrageres";
  } else if (partLeg > 0.5 && partGraines >= partFourrageres) {
    const p001 = cereales.length > 0 && !oleagineux.length && !autres.length && !forageLegumes.length;
    typeMelange = "Mélange à légumineuses à graines prépondérantes";
    codeTelepac = {
      code: "MPC",
      libelle: p001
        ? "Mélange multi-espèces avec légumineuses à graines prépondérantes, précision 001 légumineuses à graines et céréales"
        : "Mélange multi-espèces avec légumineuses à graines prépondérantes, précision 002 autre mélange avec céréales et/ou oléagineux",
    };
    categorie = LEG;
    bareme = BAREME_LEG;
    points = ptsLegumineuses;
    if (p001) aideCouplee = "graines";
  } else if (partLeg > 0.5) {
    const p001 = cereales.length + oleagineux.length > 0 && !autres.length && !grainLegumes.length;
    typeMelange = "Mélange à légumineuses fourragères prépondérantes";
    codeTelepac = {
      code: "MLC",
      libelle: p001
        ? "Mélange multi-espèces avec légumineuses fourragères prépondérantes sans graminées prairiales, précision 001 avec céréales et/ou oléagineux uniquement"
        : "Mélange multi-espèces avec légumineuses fourragères prépondérantes sans graminées prairiales, précision 002 autre mélange",
    };
    categorie = LEG;
    bareme = BAREME_LEG;
    points = ptsLegumineuses;
    if (p001) aideCouplee = "fourrageres";
  } else if (grainLegumes.length || forageLegumes.length || oleagineux.length || autres.length) {
    typeMelange = "Mélange sans prédominance de légumineuses";
    codeTelepac = CPL;
    categorie = "Autres cultures";
    bareme = BAREME_AUTRES;
    points = ptsAutres;
  } else {
    typeMelange = hiver ? "Mélange de céréales d'hiver" : "Mélange de céréales de printemps";
    codeTelepac = hiver
      ? { code: "MCR", libelle: "Mélange de céréales ou pseudo-céréales d'hiver entre elles" }
      : { code: "MCS", libelle: "Mélange de céréales ou pseudo-céréales de printemps entre elles" };
    categorie = hiver ? "Céréales d'hiver" : "Céréales de printemps";
    bareme = "≥ 10 % des terres arables : 1 pt";
    points = part >= 0.1 ? 1 : 0;
  }

  const aides: Aide[] = [];

  // 1. Écorégime
  const ecoRate = opts.bio ? ECO_BIO_2026 : ECO_SUP_2026;
  aides.push({
    id: "ecoregime",
    titre: "Écorégime (voie des pratiques ou bio)",
    financeur: "UE · 1er pilier PAC (FEAGA)",
    eligibilite: points > 0 || opts.bio ? "oui" : "possible",
    pourquoi: opts.bio
      ? "En agriculture biologique, l'écorégime est versé au niveau spécifique bio."
      : points > 0
        ? `La parcelle compte dans la catégorie « ${categorie} » et rapporte ${points} point${points > 1 ? "s" : ""} sur les 4 (niveau de base) ou 5 (niveau supérieur) nécessaires.`
        : `Seule, la parcelle n'apporte pas de point dans la catégorie « ${categorie} » (${(part * 100).toFixed(1)} % des terres arables) : elle contribue avec le reste de l'assolement.`,
    montant: opts.bio
      ? `${ECO_BIO_2026.toLocaleString("fr-FR")} €/ha (niveau bio, campagne 2026)`
      : `${ECO_BASE_2026.toLocaleString("fr-FR")} €/ha au niveau de base, ${ECO_SUP_2026.toLocaleString("fr-FR")} €/ha au niveau supérieur (campagne 2026), sur toutes les surfaces admissibles`,
    estimationEur: ta * ecoRate,
    estimationLabel: opts.bio
      ? `sur ${ta.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ha de terres arables, au niveau bio`
      : `sur ${ta.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ha de terres arables, si l'exploitation atteint le niveau supérieur`,
    conditions: [
      "4 points donnent le niveau de base, 5 points ou plus le niveau supérieur ; les points se cumulent sur tout l'assolement.",
      "Le niveau est accordé si les exigences de chaque type de surface (terres arables, prairies, cultures permanentes) sont respectées ; une catégorie de moins de 5 % de la surface est exonérée.",
      "Des légumineuses prépondérantes au semis classent le mélange dans la catégorie « Protéagineux et légumineuses fourragères » (jusqu'à 3 points).",
    ],
    demarche: "Cocher l'écorégime et la voie choisie dans la déclaration PAC sur telepac (avant le 15 mai).",
    source: SRC_ECO,
  });

  // 2 et 3. Aides couplées aux légumineuses : une seule par surface, et seulement pour les codes
  // que l'annexe de la notice déclare éligibles (MPC 001, MLC 001, MLG 001, MLF).
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  let exclusion: string | null = null;
  if (couvert)
    exclusion = "Couvert non récolté : une jachère n'ouvre pas droit aux aides couplées, réservées aux cultures récoltées.";
  else if (bandes)
    exclusion =
      "Cultures en bandes déclarées en inter-rangs (CID / CIT) : la notice telepac les exclut des aides couplées. Aucun texte ne dit si chaque bande peut être déclarée en parcelle séparée : à faire valider par la DDT(M). Semées en mélange sur le rang, les mêmes espèces se déclarent comme un mélange (MPC, MLC ou CPL selon les espèces).";
  const raisonCode = codeTelepac
    ? `Déclaré en ${codeTelepac.code} (${codeTelepac.libelle}), ce mélange n'ouvre pas droit à cette aide : l'annexe de la notice la réserve à d'autres codes.`
    : "Ce type de mélange n'ouvre pas droit à cette aide.";

  if (grainLegumes.length) {
    const elig: Eligibilite = !exclusion && aideCouplee === "graines" ? "possible" : "non";
    const motifMelange = seulementLegumineuses
      ? "mélange de légumineuses (MLF), éligible."
      : `les légumineuses à graines font ${pct(partGraines)} des semences en poids, au-dessus du seuil de 50 %. La notice ne dit pas si ce seuil se compte en poids ou en nombre de graines : en nombre, la part des légumineuses, aux graines plus lourdes, est plus faible. À confirmer avec le semencier.`;
    let refus = raisonCode;
    if (partLeg <= 0.5 && !seulementLegumineuses)
      refus = `Les légumineuses ne font que ${pct(partLeg)} des semences en poids : il en faut plus de 50 % du mélange semé.`;
    aides.push({
      id: "couple-graines",
      titre: "Aide couplée aux légumineuses à graines",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: elig,
      pourquoi:
        exclusion ??
        (elig === "possible"
          ? `${grainLegumes.map((p) => p.common_name).join(", ")} récoltés en grain : ${motifMelange}`
          : refus),
      montant: `${COUPLE_LEG_GRAINES_2025.toLocaleString("fr-FR")} €/ha (montant définitif de la campagne 2025, fixé chaque année)`,
      estimationEur: elig === "non" ? undefined : parcelHa * COUPLE_LEG_GRAINES_2025,
      estimationLabel: "pour cette parcelle, au montant 2025, si les conditions sont remplies",
      conditions: [
        "Récolte en graines, après le stade de maturité laiteuse.",
        "En mélange avec des céréales : légumineuses à graines à plus de 50 % du mélange de semences implanté (code MPC, précision 001).",
        "Une même surface ne peut recevoir qu'une seule aide couplée.",
        "Garder les factures et étiquettes de semences pour justifier la composition du mélange.",
      ],
      demarche: "Demander l'aide couplée dans la déclaration PAC, sur les parcelles concernées.",
      source: SRC_COUPLE,
    });
  }

  if (forageLegumes.length) {
    const rate = opts.montagne ? COUPLE_LEG_FOURRAGERES_MONTAGNE_2025 : COUPLE_LEG_FOURRAGERES_PLAINE_2025;
    const elig: Eligibilite = !exclusion && aideCouplee === "fourrageres" ? "possible" : "non";
    // Motif du refus, du plus déterminant au plus général
    let refus = raisonCode;
    if (aideCouplee === "graines")
      refus = "Une même surface ne peut recevoir qu'une seule aide couplée : ici, celle des légumineuses à graines.";
    else if (partLeg <= 0.5)
      refus = `Les légumineuses ne font que ${pct(partLeg)} des semences en poids, avec les doses de la fiche de semis : il en faut plus de 50 % du mélange semé, en nombre de graines. Un mélange plus riche en légumineuses peut le rendre éligible.`;
    aides.push({
      id: "couple-fourrageres",
      titre: "Aide couplée aux légumineuses fourragères",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: elig,
      pourquoi:
        exclusion ??
        (elig === "possible"
          ? `${forageLegumes.map((p) => p.common_name).join(", ")} : éligible si les légumineuses dépassent 50 % du mélange semé, compté en nombre de graines (ici ${pct(partLeg)} en poids, à confirmer avec le semencier), et si vous êtes éleveur ou sous contrat avec un éleveur.`
          : refus),
      montant: `${COUPLE_LEG_FOURRAGERES_PLAINE_2025.toLocaleString("fr-FR")} €/ha en plaine et piémont, ${COUPLE_LEG_FOURRAGERES_MONTAGNE_2025.toLocaleString("fr-FR")} €/ha en montagne (montants définitifs 2025)`,
      estimationEur: elig === "non" ? undefined : parcelHa * rate,
      estimationLabel: "pour cette parcelle, au montant 2025, si les conditions sont remplies",
      conditions: [
        "Légumineuses à plus de 50 % du mélange semé, en nombre de graines.",
        "Détenir au moins 5 UGB herbivores ou monogastriques, ou avoir un contrat direct de fourniture avec un éleveur.",
        graminees.length
          ? "Mélange avec graminées (code MLG) : éligible l'année du semis seulement."
          : "Mélange avec céréales ou oléagineux uniquement (code MLC, précision 001).",
        "Une même surface ne peut recevoir qu'une seule aide couplée.",
      ],
      demarche: "Demander l'aide couplée dans la déclaration PAC, avec le contrat éleveur le cas échéant.",
      source: SRC_MONTANTS_COUPLES,
    });
  }

  // 4. MAEC
  aides.push({
    id: "maec",
    titre: "Mesures agro-environnementales et climatiques (MAEC)",
    financeur: "UE · 2nd pilier PAC (FEADER) + État / Région",
    eligibilite: "possible",
    pourquoi:
      "Les associations à légumineuses servent les objectifs de réduction d'engrais azotés, de couverture des sols et de biodiversité visés par plusieurs MAEC.",
    conditions: [
      "Engagement de 5 ans, sur un territoire ouvert par un projet agro-environnemental et climatique (PAEC).",
      "Cahier des charges et montants propres à chaque mesure et à chaque région.",
    ],
    demarche: "Se renseigner auprès de la DDT(M) ou de la chambre d'agriculture, puis s'engager dans la déclaration PAC.",
    source: SRC_PAC,
  });

  // 5. Bio
  aides.push({
    id: "bio",
    titre: opts.bio ? "MAEC et aide à la conversion bio" : "Aide à la conversion à l'agriculture biologique",
    financeur: "UE · 2nd pilier PAC (FEADER) + État / Région",
    eligibilite: opts.bio ? "oui" : "possible",
    pourquoi:
      "Les associations céréales-légumineuses sont un levier clé en bio pour l'azote et la maîtrise des adventices.",
    conditions: ["Engagement de 5 ans et certification par un organisme agréé."],
    demarche: "Notification à l'Agence Bio, contrat avec un organisme certificateur, demande dans la déclaration PAC.",
    source: SRC_PAC,
  });

  // 6. Investissements
  aides.push({
    id: "investissements",
    titre: "Aides à l'investissement (PCAE, appels à projets régionaux)",
    financeur: "UE · 2nd pilier PAC (FEADER) + État / Région",
    eligibilite: "possible",
    pourquoi:
      "Une culture mixte demande souvent un trieur-séparateur, un semoir adapté ou un stockage séparé des grains, finançables par les appels à projets des Régions.",
    conditions: ["Dépenses éligibles, taux et calendrier fixés par chaque Région ; dépôt avant l'achat."],
    demarche: "Consulter l'appel à projets PCAE végétal de votre Région et déposer le dossier avant de commander le matériel.",
    source: SRC_PAC,
  });

  // 7. Conditionnalité
  aides.push({
    id: "bcae7",
    titre: "Conditionnalité : rotation et diversification (BCAE 7)",
    financeur: "Conditionnalité PAC",
    eligibilite: "oui",
    pourquoi:
      "Le mélange compte comme une culture à part entière : il aide à respecter la diversification (2 ou 3 cultures selon la taille) et la rotation annuelle sur au moins 35 % des terres arables.",
    conditions: ["Condition du versement de toutes les aides PAC, pas une aide en soi."],
    demarche: "Indiquer le critère choisi (rotation ou diversification) dans la déclaration PAC.",
    source: SRC_TELEPAC,
  });

  const demarches = [
    "Choisir la composition et noter les proportions de semences (factures à conserver).",
    codeTelepac
      ? `Déclarer la parcelle sur telepac avant le 15 mai avec le code ${codeTelepac.code} (${codeTelepac.libelle}).`
      : couvert
        ? "En interculture, déclarer la culture principale comme d'habitude ; le couvert ne change pas le code."
        : "Déclarer la parcelle sur telepac avant le 15 mai avec le code de mélange de la notice « cultures et précisions » (le mélange n'est pas à légumineuses prépondérantes).",
    "Cocher l'écorégime et, si éligible, les aides couplées aux légumineuses.",
    "Pour les MAEC, le bio et les investissements : contacter la DDT(M), la chambre d'agriculture ou la Région.",
  ];

  const sansCode = couvert
    ? "En interculture, la parcelle garde le code de sa culture principale. Le couvert se déclare en culture secondaire s'il est en place du 15 novembre au 15 février."
    : vegetables.length
      ? "Déclarer la culture maraîchère principale de la planche."
      : bandes
        ? "La notice ne prévoit de code inter-rangs que pour 2 ou 3 cultures : voir avec la DDT(M)."
        : "Déclarer la culture principale de la parcelle.";

  return {
    typeMelange,
    codeTelepac,
    sansCode,
    ecoRegime: { categorie, points, bareme, partTerresArables: part },
    aides,
    demarches,
  };
}

