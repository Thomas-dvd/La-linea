import { PLANTS, type AssociationRecommendation, type PlantSpec } from "../../Recommendation";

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

/** Protéagineux au sens des codes telepac MPC / MPP : pois, lupin, féverole. */
const PROTEAGINEUX = new Set(["pois", "feverole", "lupin_blanc"]);
const VEGETABLES = new Set(["legume_fruit", "legume_racine", "legume_feuille", "aromatique"]);

// Repères de montants (€/ha) et leurs sources
const ECO_BASE_2025 = 46.34;
const ECO_SUP_2025 = 63.39;
const ECO_BIO_2025 = 93.39;
const COUPLE_LEG_GRAINES_2023 = 122;
const COUPLE_LEG_FOURRAGERES_PLAINE_2023 = 130;
const COUPLE_LEG_FOURRAGERES_MONTAGNE_2023 = 149;

const SRC_ECO = {
  label: "Montants PAC 2025 (Banque des Territoires)",
  url: "https://www.banquedesterritoires.fr/pac-les-montants-de-diverses-aides-de-la-campagne-2025-officiellement-fixes",
};
const SRC_COUPLE = {
  label: "Paiements couplés végétaux (ministère de l'Agriculture)",
  url: "https://agriculture.gouv.fr/telecharger/135102",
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
  const proteag = specs.filter((p) => PROTEAGINEUX.has(p.id));
  const grainLegumes = specs.filter((p) => p.category === "legumineuse");
  const forageLegumes = specs.filter((p) => p.category === "couvert" && p.nitrogen_fixer);
  const vegetables = specs.filter((p) => VEGETABLES.has(p.category));
  const perennial = /pérenne|prairial/i.test(assoc.layout_suggestion);

  // Type de mélange et code de déclaration
  let typeMelange: string;
  let codeTelepac: AidesResult["codeTelepac"] = null;
  let categorie: string;
  let bareme: string;
  let points: number;

  if (vegetables.length) {
    typeMelange = "Association maraîchère";
    categorie = "Autres cultures";
    bareme = "≥ 5 % des terres arables : 1 pt ; ≥ 10 % : 2 ; ≥ 25 % : 3 ; ≥ 50 % : 4 ; ≥ 75 % : 5";
    points = paliers(part, [[0.05, 1], [0.1, 2], [0.25, 3], [0.5, 4], [0.75, 5]]);
  } else if (forageLegumes.length && !cereals.length && (perennial || !grainLegumes.length)) {
    typeMelange = "Mélange fourrager à légumineuses";
    codeTelepac = { code: "MLG", libelle: "Mélange de légumineuses prépondérantes au semis et de graminées fourragères" };
    categorie = "Légumineuses (à graines et fourragères)";
    bareme = "≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
    points = part >= 0.1 ? 3 : part >= 0.05 || parcelHa > 5 ? 2 : 0;
  } else if (proteag.length && cereals.length) {
    typeMelange = "Mélange céréales et protéagineux";
    codeTelepac = {
      code: "MPC",
      libelle: "Mélange de protéagineux prépondérants et de céréales (si protéagineux > 50 % des semences), sinon MCR",
    };
    categorie = "Légumineuses si protéagineux prépondérants, sinon céréales";
    bareme = "Légumineuses : ≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
    points = part >= 0.1 ? 3 : part >= 0.05 || parcelHa > 5 ? 2 : 0;
  } else if (grainLegumes.length || forageLegumes.length) {
    typeMelange = cereals.length ? "Mélange céréales et légumineuses" : "Mélange de légumineuses";
    codeTelepac = { code: "MPA", libelle: "Autre mélange de plantes fixant l'azote" };
    categorie = "Légumineuses (si légumineuses prépondérantes)";
    bareme = "≥ 5 % des terres arables ou plus de 5 ha : 2 pts ; ≥ 10 % : 3 pts";
    points = part >= 0.1 ? 3 : part >= 0.05 || parcelHa > 5 ? 2 : 0;
  } else {
    typeMelange = "Mélange de céréales ou d'oléagineux";
    codeTelepac = { code: "MCR", libelle: "Mélange de céréales" };
    categorie = "Céréales";
    bareme = "≥ 10 % des terres arables : 1 pt";
    points = part >= 0.1 ? 1 : 0;
  }

  const aides: Aide[] = [];

  // 1. Écorégime
  const ecoRate = opts.bio ? ECO_BIO_2025 : ECO_SUP_2025;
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
      ? `${ECO_BIO_2025.toLocaleString("fr-FR")} €/ha (niveau bio, campagne 2025)`
      : `${ECO_BASE_2025.toLocaleString("fr-FR")} €/ha au niveau de base, ${ECO_SUP_2025.toLocaleString("fr-FR")} €/ha au niveau supérieur (campagne 2025), sur toutes les surfaces admissibles`,
    estimationEur: ta * ecoRate,
    estimationLabel: opts.bio
      ? `sur ${ta.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ha de terres arables, au niveau bio`
      : `sur ${ta.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ha de terres arables, si l'exploitation atteint le niveau supérieur`,
    conditions: [
      "4 points donnent le niveau de base, 5 points ou plus le niveau supérieur ; les points se cumulent sur tout l'assolement.",
      "Le niveau versé est le plus bas atteint entre terres arables, prairies permanentes et cultures permanentes.",
      "Une légumineuse prépondérante au semis fait passer un mélange dans la catégorie Légumineuses, la plus rémunératrice en points.",
    ],
    demarche: "Cocher l'écorégime et la voie choisie dans la déclaration PAC sur telepac (avant le 15 mai).",
    source: SRC_ECO,
  });

  // 2. Aide couplée aux légumineuses à graines
  if (grainLegumes.length) {
    aides.push({
      id: "couple-graines",
      titre: "Aide couplée aux légumineuses à graines",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: "possible",
      pourquoi: `${grainLegumes.map((p) => p.common_name).join(", ")} dans le mélange : un mélange céréales-protéagineux est éligible si les protéagineux dépassent 50 % des semences implantées.`,
      montant: `${COUPLE_LEG_GRAINES_2023} €/ha (montant fixé pour la campagne 2023, révisé chaque année)`,
      estimationEur: parcelHa * COUPLE_LEG_GRAINES_2023,
      estimationLabel: "pour cette parcelle, au montant 2023",
      conditions: [
        "Protéagineux > 50 % des semences du mélange à l'implantation.",
        "Garder les factures de semences pour justifier la composition du mélange.",
      ],
      demarche: "Demander l'aide couplée dans la déclaration PAC, sur les parcelles concernées.",
      source: SRC_COUPLE,
    });
  }

  // 3. Aide couplée aux légumineuses fourragères
  if (forageLegumes.length) {
    const rate = opts.montagne ? COUPLE_LEG_FOURRAGERES_MONTAGNE_2023 : COUPLE_LEG_FOURRAGERES_PLAINE_2023;
    aides.push({
      id: "couple-fourrageres",
      titre: "Aide couplée aux légumineuses fourragères",
      financeur: "UE · 1er pilier PAC (FEAGA)",
      eligibilite: "possible",
      pourquoi: `${forageLegumes.map((p) => p.common_name).join(", ")} dans le mélange : éligible si les légumineuses fourragères font au moins 50 % des semences à l'implantation.`,
      montant: `${COUPLE_LEG_FOURRAGERES_PLAINE_2023} €/ha en plaine et piémont, ${COUPLE_LEG_FOURRAGERES_MONTAGNE_2023} €/ha en montagne (campagne 2023)`,
      estimationEur: parcelHa * rate,
      estimationLabel: "pour cette parcelle, au montant 2023",
      conditions: [
        "Au moins 50 % de légumineuses fourragères dans les semences à l'implantation.",
        "Aide tournée vers l'autonomie protéique des élevages : vérifier les conditions de détention d'animaux ou de contrat avec un éleveur ou un déshydrateur.",
      ],
      demarche: "Demander l'aide couplée dans la déclaration PAC.",
      source: SRC_COUPLE,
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
    `Déclarer la parcelle sur telepac avant le 15 mai avec le code ${codeTelepac ? `${codeTelepac.code} (${codeTelepac.libelle})` : "de la culture principale"}.`,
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

