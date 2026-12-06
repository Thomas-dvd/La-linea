import { PLANTS, type AssociationRecommendation, type PlantSpec } from "../../Recommendation";
import { estCouvert, ficheAssociation } from "./implantation";
import { planSpec } from "./plan3d";

/**
 * Aides publiques (France et Union européenne) mobilisables pour une culture mixte.
 *
 * Règles reprises du module de conformité PAC de l'ancienne version (docs/pac.md, campagne 2026 :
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

  const cereals = specs.filter((p) => p.category === "cereale" || p.category === "oleagineux");
  const grainLegumes = specs.filter((p) => p.category === "legumineuse");
  const forageLegumes = specs.filter((p) => p.category === "couvert" && p.nitrogen_fixer);
  const vegetables = specs.filter((p) => VEGETABLES.has(p.category));
  const legumineuses = [...grainLegumes, ...forageLegumes];

  // Mode d'implantation : couvert non récolté, bandes alternées ou mélange sur le rang
  const couvert = estCouvert(assoc);
  const spec = planSpec({ kind: "mixte", score: assoc.score, item: assoc });
  const bandes = !couvert && spec.members.length > 1 && spec.members.some((m) => m.defaultWidthM > 0);

  // Part des légumineuses dans les semences du mélange, en poids (doses de la fiche de semis)
  const fiche = ficheAssociation(assoc, parcelHa);
  const legIds = new Set(legumineuses.map((p) => p.id));
  const kgTotal = fiche.rows.reduce((t, r) => t + (r.kg ?? 0), 0);
  const kgLeg = fiche.rows.filter((r) => legIds.has(r.id)).reduce((t, r) => t + (r.kg ?? 0), 0);
  const partLegPoids = kgTotal > 0 ? kgLeg / kgTotal : 0;

  // Type de mélange et code de déclaration (notice telepac 2025 « cultures et précisions »)
  let typeMelange: string;
  let codeTelepac: AidesResult["codeTelepac"] = null;
  let categorie: string;
  let bareme: string;
  let points: number;
  const ptsLegumineuses = part >= 0.1 ? 3 : part >= 0.05 || parcelHa > 5 ? 2 : 0;
  const ptsAutres = paliers(part, [[0.05, 1], [0.1, 2], [0.25, 3], [0.5, 4], [0.75, 5]]);
  const BAREME_LEG = "≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
  const BAREME_AUTRES = "≥ 5 % des terres arables : 1 pt ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5";
  const CPL = { code: "CPL", libelle: "Mélange sans prédominance de légumineuses" };

  if (couvert) {
    typeMelange = "Couvert non récolté (interculture ou jachère mellifère)";
    codeTelepac =
      specs.length >= 5
        ? { code: "JAC", libelle: "Jachère, précision 002 « jachère mellifère, liste nationale pour l'écorégime »" }
        : null;
    categorie = "Jachère ou couvert";
    bareme = "Pas de points de diversification pour un couvert d'interculture ; une jachère mellifère compte comme élément favorable à la biodiversité (1 m² vaut 1,5 m²).";
    points = 0;
  } else if (bandes) {
    typeMelange = "Cultures en bandes alternées";
    codeTelepac =
      spec.members.length >= 3
        ? { code: "CIT", libelle: "Cultures en inter-rangs, 3 cultures" }
        : { code: "CID", libelle: "Cultures en inter-rangs, 2 cultures (chacune plus de 25 % de la surface)" };
    categorie = "Selon les cultures des bandes";
    bareme = "Les points dépendent des cultures déclarées : à confirmer dans la notice écorégime.";
    points = 0;
  } else if (vegetables.length) {
    typeMelange = "Association maraîchère";
    categorie = "Autres cultures";
    bareme = BAREME_AUTRES;
    points = ptsAutres;
  } else if (forageLegumes.length && !grainLegumes.length && !cereals.length) {
    const prepond = partLegPoids > 0.5 || forageLegumes.length === specs.length;
    typeMelange = "Mélange fourrager à légumineuses";
    codeTelepac = prepond
      ? { code: "MLG", libelle: "Mélange de légumineuses prépondérantes et de graminées fourragères de 5 ans ou moins" }
      : CPL;
    categorie = prepond ? "Protéagineux et légumineuses fourragères" : "Autres cultures";
    bareme = prepond ? BAREME_LEG : BAREME_AUTRES;
    points = prepond ? ptsLegumineuses : ptsAutres;
  } else if (forageLegumes.length && !grainLegumes.length) {
    typeMelange = "Mélange céréale et légumineuse fourragère";
    codeTelepac = {
      code: "MLC",
      libelle: "Mélange de légumineuses fourragères prépondérantes et de céréales ou d'oléagineux",
    };
    if (partLegPoids <= 0.5) codeTelepac = CPL;
    categorie = partLegPoids > 0.5 ? "Protéagineux et légumineuses fourragères" : "Autres cultures";
    bareme = partLegPoids > 0.5 ? BAREME_LEG : BAREME_AUTRES;
    points = partLegPoids > 0.5 ? ptsLegumineuses : ptsAutres;
  } else if (grainLegumes.length) {
    typeMelange = cereals.length ? "Mélange céréales et légumineuses à graines" : "Mélange de légumineuses à graines";
    const prepond = partLegPoids > 0.5 || !cereals.length;
    codeTelepac = prepond
      ? { code: "MPC", libelle: "Mélange multi-espèces avec légumineuses à graines prépondérantes sans graminées prairiales" }
      : CPL;
    categorie = prepond ? "Protéagineux et légumineuses fourragères" : "Autres cultures";
    bareme = prepond ? BAREME_LEG : BAREME_AUTRES;
    points = prepond ? ptsLegumineuses : ptsAutres;
  } else {
    typeMelange = "Mélange de céréales";
    codeTelepac = { code: "MCR", libelle: "Mélange de céréales ou pseudo-céréales d'hiver entre elles" };
    categorie = "Céréales d'hiver";
    bareme = "≥ 10 % des terres arables : 1 pt (céréales d'hiver et de printemps sont deux catégories distinctes)";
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
        : `Seule, la parcelle ne franchit pas le seuil de la catégorie « ${categorie} » (${(part * 100).toFixed(1)} % des terres arables) : elle contribue avec le reste de l'assolement.`,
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
      "Une légumineuse prépondérante au semis fait passer un mélange dans la catégorie Légumineuses, la plus rémunératrice en points.",
    ],
    demarche: "Cocher l'écorégime et la voie choisie dans la déclaration PAC sur telepac (avant le 15 mai).",
    source: SRC_ECO,
  });

  // 2 et 3. Aides couplées aux légumineuses : jamais pour un couvert non récolté (jachère) ni pour des
  // cultures en inter-rangs (CID / CIT), exclues par la notice telepac.
  const pctLeg = `${Math.round(partLegPoids * 100)} %`;
  const exclusion = couvert
    ? "Couvert non récolté : une jachère n'ouvre pas droit aux aides couplées, réservées aux cultures récoltées."
    : bandes
      ? "Cultures en bandes déclarées en inter-rangs (CID / CIT) : la notice telepac les exclut des aides couplées."
      : null;

  if (grainLegumes.length) {
    const prepond = !cereals.length || partLegPoids > 0.5;
    const elig: Eligibilite = exclusion || !prepond ? "non" : "possible";
    aides.push({
      id: "couple-graines",
      titre: "Aide couplée aux légumineuses à graines",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: elig,
      pourquoi:
        exclusion ??
        (prepond
          ? `${grainLegumes.map((p) => p.common_name).join(", ")} : ${cereals.length ? `les légumineuses font ${pctLeg} des semences en poids, au-dessus du seuil de 50 %. La notice ne précise pas si ce seuil se compte en poids ou en nombre de graines : en nombre, la part des légumineuses, aux graines plus lourdes, est plus faible. À confirmer avec le semencier.` : "légumineuses à graines récoltées en grain, éligibles."}`
          : `Les légumineuses ne font que ${pctLeg} des semences en poids : il en faut plus de 50 % dans le mélange semé.`),
      montant: `${COUPLE_LEG_GRAINES_2025.toLocaleString("fr-FR")} €/ha (montant définitif de la campagne 2025, fixé chaque année)`,
      estimationEur: elig === "non" ? undefined : parcelHa * COUPLE_LEG_GRAINES_2025,
      estimationLabel: "pour cette parcelle, au montant 2025, si les conditions sont remplies",
      conditions: [
        "Récolte en graines, après le stade de maturité laiteuse.",
        "En mélange avec des céréales : légumineuses à plus de 50 % du mélange de semences implanté (code MPC).",
        "Garder les factures et étiquettes de semences pour justifier la composition du mélange.",
      ],
      demarche: "Demander l'aide couplée dans la déclaration PAC, sur les parcelles concernées.",
      source: SRC_COUPLE,
    });
  }

  if (forageLegumes.length) {
    const rate = opts.montagne ? COUPLE_LEG_FOURRAGERES_MONTAGNE_2025 : COUPLE_LEG_FOURRAGERES_PLAINE_2025;
    const prepond = partLegPoids > 0.5 || legumineuses.length === specs.length;
    const elig: Eligibilite = exclusion || !prepond ? "non" : "possible";
    aides.push({
      id: "couple-fourrageres",
      titre: "Aide couplée aux légumineuses fourragères",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: elig,
      pourquoi:
        exclusion ??
        (prepond
          ? `${forageLegumes.map((p) => p.common_name).join(", ")} : éligible si les légumineuses dépassent 50 % du mélange semé, compté en nombre de graines (ici ${pctLeg} en poids, à confirmer avec le semencier), et si vous êtes éleveur ou sous contrat avec un éleveur.`
          : `Les légumineuses ne font que ${pctLeg} des semences en poids, avec les doses de la fiche de semis : il en faut plus de 50 % du mélange semé, en nombre de graines. Un mélange plus riche en légumineuses peut le rendre éligible.`),
      montant: `${COUPLE_LEG_FOURRAGERES_PLAINE_2025.toLocaleString("fr-FR")} €/ha en plaine et piémont, ${COUPLE_LEG_FOURRAGERES_MONTAGNE_2025.toLocaleString("fr-FR")} €/ha en montagne (montants définitifs 2025)`,
      estimationEur: elig === "non" ? undefined : parcelHa * rate,
      estimationLabel: "pour cette parcelle, au montant 2025, si les conditions sont remplies",
      conditions: [
        "Légumineuses à plus de 50 % du mélange semé, en nombre de graines.",
        "Détenir au moins 5 UGB herbivores ou monogastriques, ou avoir un contrat direct de fourniture avec un éleveur.",
        cereals.length
          ? "Mélange avec céréales (code MLC) : récolte en plante entière."
          : "Mélange avec graminées (code MLG) : éligible l'année du semis seulement.",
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

  return {
    typeMelange,
    codeTelepac,
    ecoRegime: { categorie, points, bareme, partTerresArables: part },
    aides,
    demarches,
  };
}

