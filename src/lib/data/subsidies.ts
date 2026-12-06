/**
 * Catalogue des aides (Europe, France, régions) et détection de la région d'une parcelle.
 */
export type SubsidyScope = "europe" | "france" | "region";

export interface SubsidyItem {
  id: string;
  scope: SubsidyScope;
  regionCode?: string;
  regionName?: string;
  title: string;
  operator: string;
  amountLabel: string;
  /** Montant indicatif annuel €/ha (uniquement pour les aides surfaciques estimables). */
  perHaEur?: [number, number];
  mixedCropLink: string;
  conditions: string;
  url: string;
  urlLabel: string;
}

export interface DetectedRegion {
  commune: string;
  departmentCode: string;
  regionCode: string;
  regionName: string;
}

export const FRENCH_REGIONS: { code: string; name: string }[] = [
  { code: "84", name: "Auvergne-Rhône-Alpes" },
  { code: "27", name: "Bourgogne-Franche-Comté" },
  { code: "53", name: "Bretagne" },
  { code: "24", name: "Centre-Val de Loire" },
  { code: "94", name: "Corse" },
  { code: "44", name: "Grand Est" },
  { code: "32", name: "Hauts-de-France" },
  { code: "11", name: "Île-de-France" },
  { code: "28", name: "Normandie" },
  { code: "75", name: "Nouvelle-Aquitaine" },
  { code: "76", name: "Occitanie" },
  { code: "52", name: "Pays de la Loire" },
  { code: "93", name: "Provence-Alpes-Côte d'Azur" },
];

export const EUROPEAN_SUBSIDIES: SubsidyItem[] = [
  {
    id: "pac-couplee-graines",
    scope: "europe",
    title: "Aide couplée légumineuses à graines & mélanges céréales-protéagineux",
    operator: "PAC 2023–2027 (1er pilier · FEAGA)",
    // Montant : arrêté du 5 juin 2026 modifiant l'arrêté du 24 février 2026 (aides couplées végétales 2025).
    // Conditions : notice telepac 2025 des aides couplées végétales.
    amountLabel: "138,04 €/ha/an, montant indicatif (définitif 2025)",
    perHaEur: [138.04, 138.04],
    mixedCropLink:
      "Couvre les associations céréales + protéagineux (pois, féverole, lupin, soja, lentille, pois chiche) récoltées en grains (code MPC précision 001).",
    conditions:
      "Protéagineux à plus de 50 % du mélange de semences implanté, récolte en graines après le stade de maturité laiteuse ; une seule aide couplée par surface.",
    url: "https://www1.telepac.agriculture.gouv.fr/telepac/pdf/tas/2025/Dossier-PAC-2025_notice_aides-couplees.pdf",
    urlLabel: "Notice telepac 2025 aides couplées",
  },
  {
    id: "pac-couplee-fourrageres",
    scope: "europe",
    title: "Aide couplée légumineuses fourragères & méteils",
    operator: "PAC 2023–2027 (1er pilier · FEAGA)",
    // Montants : arrêté du 5 juin 2026 (aides couplées végétales 2025). Conditions : notice telepac 2025.
    amountLabel: "141,01 €/ha/an en plaine et piémont · 154 €/ha en montagne, montants indicatifs (définitifs 2025)",
    perHaEur: [141.01, 154],
    mixedCropLink:
      "Soutient les méteils et mélanges légumineuses (trèfle, luzerne, vesce, pois fourrager) + céréales ou graminées (codes MLC précision 001, MLG l'année du semis).",
    conditions:
      "Légumineuses fourragères à au moins 50 % des semences à l'implantation, en nombre de graines ; mélange avec graminées éligible l'année du semis seulement ; réservé aux éleveurs (≥ 5 UGB herbivores ou monogastriques) ou via contrat direct avec un éleveur.",
    url: "https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054237685",
    urlLabel: "Montants 2025 (Légifrance)",
  },
  {
    id: "pac-ecoregime",
    scope: "europe",
    title: "Écorégime : Voie des pratiques (diversification des cultures)",
    operator: "PAC 2023–2027 (1er pilier · FEAGA)",
    // Montants 2026 : arrêté du 20 novembre 2026 (JO du 27/11/2026), modifiant celui du 16 septembre 2026.
    // 2025 : arrêté du 5 juin 2026 (JO du 12/06/2026), modifiant celui du 23 septembre 2025.
    // Barème : instruction DGPE/SDPAC/2026-438, p. 7-8. Bonus haies : notice telepac 2025 aides découplées.
    amountLabel:
      "Montants indicatifs 2026 (arrêté du 20 novembre 2026) : 46,34 €/ha (base) · 63,39 €/ha (supérieur) · 110 €/ha (bio) ; 2025 : 46,34 · 63,39 · 101,67 €/ha ; sur toute l'exploitation",
    mixedCropLink:
      "Les légumineuses (et les mélanges où elles sont prépondérantes) rapportent 2 points dès 5 % des terres arables ou plus de 5 ha, 3 points dès 10 %. Il faut 4 points pour le niveau de base, 5 pour le supérieur, sur tout l'assolement.",
    conditions:
      "Versé sur l'ensemble des surfaces admissibles selon le nombre de points atteints (ou via certification HVE / AB). Bonus haies de 20 €/ha seulement avec au moins 6 % de haies et le Label Haie.",
    url: "https://agriculture.gouv.fr/tout-savoir-sur-lecoregime",
    urlLabel: "Barème Écorégime",
  },
  {
    id: "pac-maec",
    scope: "europe",
    title: "MAEC : Mesures Agro-Environnementales et Climatiques",
    operator: "PAC 2023–2027 (2e pilier · FEADER + État / Agences de l'eau)",
    amountLabel: "Forfait pluriannuel sur 5 ans (selon territoire PAEC)",
    mixedCropLink:
      "Rémunère l'allongement des rotations, les systèmes polyculture-élevage, la réduction d'IFT et l'implantation de couverts ou cultures associées.",
    conditions:
      "Engagement de 5 ans ouvert uniquement sur les territoires couverts par un PAEC (vérification auprès de la Chambre d'agriculture ou DDT).",
    url: "https://agriculture.gouv.fr/les-mesures-agro-environnementales-et-climatiques-maec",
    urlLabel: "Dispositif MAEC",
  },
  {
    id: "pac-bcae7",
    scope: "europe",
    title: "Conditionnalité BCAE 7 : Rotation & diversification",
    operator: "PAC 2023–2027 (Conditionnalité obligatoire)",
    amountLabel: "Condition d'accès aux aides PAC",
    mixedCropLink:
      "L'intégration de cultures associées et secondaires facilite le respect des exigences annuelles et pluriannuelles de rotation sur terres arables.",
    // Fiche technique conditionnalité 2025, BCAE 7
    conditions:
      "Au choix : rotation (35 % des terres arables cultivées changent de culture chaque année, plus un critère pluriannuel) ou diversification (2 cultures de 10 à 30 ha, 3 au-delà). Exemptés : 10 ha de terres arables ou moins, exploitation entièrement bio, ou plus de 75 % en herbe, légumineuses ou jachère.",
    url: "https://isis.telepac.agriculture.gouv.fr/telepac/pdf/conditionnalite/2025/technique/Conditionnalite-2025_fiche-technique_BCAE7_rotation.pdf",
    urlLabel: "Fiche BCAE 7 2025",
  },
];

export const NATIONAL_SUBSIDIES: SubsidyItem[] = [
  {
    id: "fr-plan-proteines-materiel",
    scope: "france",
    title: "Plan Protéines Végétales : Aides aux agroéquipements",
    operator: "FranceAgriMer / Planification écologique",
    amountLabel: "30 % HT (+10 pts JA, CUMA, Bio ou HVE)",
    mixedCropLink:
      "Finance les équipements spécifiques aux cultures associées : semoirs double trémie, trieurs-séparateurs de graines, séchoirs et matériel de récolte adapté.",
    conditions:
      "Selon ouverture des guichets FranceAgriMer ; plafonds majorés pour les CUMA et projets collectifs.",
    url: "https://www.franceagrimer.fr/",
    urlLabel: "Guichets FranceAgriMer",
  },
  {
    id: "fr-filieres-legumineuses",
    scope: "france",
    title: "Appels à projets « Projets territoriaux filières légumineuses »",
    operator: "FranceAgriMer / France 2030",
    amountLabel: "Cofinancement d'investissements collectifs (amont/aval)",
    mixedCropLink:
      "Soutient la structuration locale du stockage, du triage et de l'allotement, indispensables pour valoriser les récoltes issues de mélanges céréales-légumineuses.",
    conditions:
      "Portage collectif (coopératives, GIEE, associations de producteurs, opérateurs aval) sur appels à projets.",
    url: "https://agriculture.gouv.fr/strategie-nationale-en-faveur-des-proteines-vegetales",
    urlLabel: "Stratégie protéines",
  },
  {
    id: "fr-credits-impot",
    scope: "france",
    title: "Crédits d'impôt Agriculture Biologique & HVE",
    operator: "État (DGFiP / Ministère de l'Agriculture)",
    amountLabel: "Jusqu'à 4 500 €/an (Bio) · 2 500 € (HVE, certification 2025 au plus tard, cumul plafonné)",
    mixedCropLink:
      "Les cultures associées réduisent les intrants azotés et phytosanitaires, facilitant l'atteinte de la certification HVE niveau 3 ou la conversion AB.",
    conditions:
      "AB : ≥ 40 % des recettes issues du bio. HVE : certification niveau 3 valide (transparence GAEC applicable).",
    url: "https://entreprendre.service-public.fr/",
    urlLabel: "Service-Public Pro",
  },
  {
    id: "fr-pse-eau",
    scope: "france",
    title: "PSE (Paiements pour Services Environnementaux) & Agences de l'Eau",
    operator: "Agences de l'Eau & Collectivités locales",
    amountLabel: "Rémunération annuelle sur contrat 5 ans",
    mixedCropLink:
      "Valorise la couverture permanente, la baisse des fuites de nitrates et la diversification des assolements par associations de cultures.",
    conditions:
      "Déployé sur territoires prioritaires (notamment Aires d'Alimentation de Captage) via un opérateur territorial.",
    url: "https://www.lesagencesdeleau.fr/",
    urlLabel: "Agences de l'Eau",
  },
];

export const REGIONAL_SUBSIDIES: SubsidyItem[] = [
  {
    id: "reg-32-hdf",
    scope: "region",
    regionCode: "32",
    regionName: "Hauts-de-France",
    title: "PCAE / FEADER & Filières de diversification végétale (Hauts-de-France)",
    operator: "Région Hauts-de-France (FEADER)",
    amountLabel: "Subventions investissements + bonifications Bio / agroenvironnement",
    mixedCropLink:
      "Aides à l'équipement de triage, stockage et transformation à la ferme, et appels à projets amont-aval pour réintroduire pois, féveroles et lentilles dans les rotations céréalières.",
    conditions:
      "Dépôt sur le portail des aides de la Région Hauts-de-France lors des fenêtres d'appels à projets.",
    url: "https://guide-aides.hautsdefrance.fr/",
    urlLabel: "Aides Hauts-de-France",
  },
  {
    id: "reg-53-bretagne",
    scope: "region",
    regionCode: "53",
    regionName: "Bretagne",
    title: "Transition agroécologique, autonomie protéique & désherbage mécanique",
    operator: "Région Bretagne (FEADER)",
    amountLabel: "Aides aux investissements matériels & contrats de transition",
    mixedCropLink:
      "Soutien au matériel de semis direct, désherbage mécanique, stockage et triage des méteils et protéagineux (pois, féverole, lupin) pour l'autonomie des élevages.",
    conditions:
      "Critères régionaux de performance environnementale et d'économie d'intrants ; guichet Europe en Bretagne.",
    url: "https://www.bretagne.bzh/aides/",
    urlLabel: "Aides Bretagne",
  },
  {
    id: "reg-76-occitanie",
    scope: "region",
    regionCode: "76",
    regionName: "Occitanie",
    title: "Contrat d'Agriculture Durable (CAD) & Dispositif Unique (DU)",
    operator: "Région Occitanie (Pacte Vert / FEADER)",
    amountLabel: "Diagnostic financé + taux bonifiés sur investissements (5 ans)",
    mixedCropLink:
      "Le CAD bonifie les investissements matériels agroécologiques et soutient la diversification des cultures (légumineuses, associations résilientes à la sécheresse).",
    conditions:
      "Engagement dans un CAD de 5 ans ou dépôt sur le Dispositif Unique d'investissement de la Région Occitanie.",
    url: "https://www.laregion.fr/aides-et-appels-a-projets",
    urlLabel: "Aides Occitanie",
  },
  {
    id: "reg-75-na",
    scope: "region",
    regionCode: "75",
    regionName: "Nouvelle-Aquitaine",
    title: "PCAE / PVE & Diversification des productions végétales",
    operator: "Région Nouvelle-Aquitaine (FEADER)",
    amountLabel: "Subventions matériels de diversification & projets collectifs",
    mixedCropLink:
      "Finance les équipements de désherbage mécanique, semis adapté aux associations, et la structuration de filières protéagineuses locales.",
    conditions:
      "Appels à projets FEADER / Région Nouvelle-Aquitaine ; priorité aux démarches agroécologiques et bas-carbone.",
    url: "https://les-aides.nouvelle-aquitaine.fr/",
    urlLabel: "Aides Nouvelle-Aquitaine",
  },
  {
    id: "reg-44-ge",
    scope: "region",
    regionCode: "44",
    regionName: "Grand Est",
    title: "Investissements agroécologiques & filières protéines territoriales",
    operator: "Région Grand Est (FEADER)",
    amountLabel: "Aides matériels de précision, triage/stockage & conseil stratégique",
    mixedCropLink:
      "Soutient la réduction des phytosanitaires, les outils collectifs de triage/stockage des légumineuses et les diagnostics agroécologiques en polyculture-élevage.",
    conditions:
      "Ouverture par appels à projets sur le portail Grand Est (FEADER 2023–2027).",
    url: "https://www.grandest.fr/aides/",
    urlLabel: "Aides Grand Est",
  },
  {
    id: "reg-84-aura",
    scope: "region",
    regionCode: "84",
    regionName: "Auvergne-Rhône-Alpes",
    title: "Plan régional filière grandes cultures & stockage/allotement",
    operator: "Région Auvergne-Rhône-Alpes (FEADER)",
    amountLabel: "Diagnostics transition + aides triage, stockage & diversification",
    mixedCropLink:
      "Volet dédié au triage et à l'allotement (clé pour séparer et valoriser les cultures associées) et à l'introduction de légumineuses dans les rotations.",
    conditions:
      "Exploitations et collectifs agricoles situés en Auvergne-Rhône-Alpes via le portail régional.",
    url: "https://www.auvergnerhonealpes.fr/aides",
    urlLabel: "Aides AURA",
  },
  {
    id: "reg-28-normandie",
    scope: "region",
    regionCode: "28",
    regionName: "Normandie",
    title: "PCAE Normandie : Autonomie protéique & transition végétale",
    operator: "Région Normandie (FEADER)",
    amountLabel: "Subventions agroéquipements & bâtiments de stockage",
    mixedCropLink:
      "Aides aux investissements favorisant les méteils, protéagineux et la réduction d'intrants en polyculture-élevage.",
    conditions:
      "Appels à projets FEADER sur le portail des aides de la Région Normandie.",
    url: "https://aides.normandie.fr/",
    urlLabel: "Aides Normandie",
  },
  {
    id: "reg-52-pdl",
    scope: "region",
    regionCode: "52",
    regionName: "Pays de la Loire",
    title: "PCAE & Plan régional agroécologie / protéines végétales",
    operator: "Région Pays de la Loire (FEADER)",
    amountLabel: "Aides aux équipements agroécologiques & filières locales",
    mixedCropLink:
      "Finance les matériels de semis combiné, désherbage mécanique et valorisation des légumineuses en circuits locaux ou élevage.",
    conditions:
      "Appels à projets régionaux ouverts aux exploitations individuelles et CUMA.",
    url: "https://www.paysdelaloire.fr/les-aides",
    urlLabel: "Aides Pays de la Loire",
  },
  {
    id: "reg-24-cvl",
    scope: "region",
    regionCode: "24",
    regionName: "Centre-Val de Loire",
    title: "CAP Filières & PCAE : Diversification des grandes cultures",
    operator: "Région Centre-Val de Loire (FEADER)",
    amountLabel: "Aides aux matériels économes en intrants & diversification",
    mixedCropLink:
      "Encourage la réintroduction de protéagineux, légumes secs et associations dans les grandes cultures céréalières.",
    conditions:
      "Dépôt sur le portail Nos Aides en Centre-Val de Loire lors des sessions PCAE.",
    url: "https://www.centre-valdeloire.fr/nos-aides",
    urlLabel: "Aides Centre-Val de Loire",
  },
  {
    id: "reg-27-bfc",
    scope: "region",
    regionCode: "27",
    regionName: "Bourgogne-Franche-Comté",
    title: "PCAE & Plan protéines Bourgogne-Franche-Comté",
    operator: "Région Bourgogne-Franche-Comté (FEADER)",
    amountLabel: "Subventions matériels de diversification & autonomie fourragère",
    mixedCropLink:
      "Soutien aux équipements de semis/récolte/triage pour mélanges céréales-protéagineux et méteils fourragers.",
    conditions:
      "Guichets FEADER / Région Bourgogne-Franche-Comté (taux bonifiés JA / Bio).",
    url: "https://www.bourgognefranchecomte.fr/aides",
    urlLabel: "Aides BFC",
  },
  {
    id: "reg-11-idf",
    scope: "region",
    regionCode: "11",
    regionName: "Île-de-France",
    title: "Pacte agricole & PCAE Diversification végétale",
    operator: "Région Île-de-France (FEADER)",
    amountLabel: "Subventions matériel bas-intrants & transformation locale",
    mixedCropLink:
      "Appels à projets diversification pour intégrer légumineuses, cultures associées et filières courtes franciliennes.",
    conditions:
      "Dépôt dématérialisé sur la plateforme Mes Démarches Île-de-France.",
    url: "https://www.iledefrance.fr/aides-et-appels-a-projets",
    urlLabel: "Aides Île-de-France",
  },
  {
    id: "reg-93-paca",
    scope: "region",
    regionCode: "93",
    regionName: "Provence-Alpes-Côte d'Azur",
    title: "FEADER / PCAE : Résilience climatique & diversification",
    operator: "Région Sud PACA (FEADER)",
    amountLabel: "Aides aux investissements agroécologiques & économie d'eau",
    mixedCropLink:
      "Soutient la diversification des assolements (légumineuses rustiques, associations économes en eau) et la réduction des phytosanitaires.",
    conditions:
      "Appels à projets FEADER sur le portail Europe en Région Sud.",
    url: "https://www.maregionsud.fr/aides-et-appels-a-projets",
    urlLabel: "Aides Région Sud",
  },
  {
    id: "reg-94-corse",
    scope: "region",
    regionCode: "94",
    regionName: "Corse",
    title: "FEADER / ODARC : Autonomie fourragère & diversification",
    operator: "Collectivité de Corse / ODARC (FEADER)",
    amountLabel: "Aides investissements matériels & autonomie alimentaire",
    mixedCropLink:
      "Appui aux cultures fourragères associées (méteils) et à la diversification végétale pour l'autonomie des exploitations insulaires.",
    conditions:
      "Dossiers instruits par l'ODARC dans le cadre du FEADER Corse.",
    url: "https://www.odarc.fr/",
    urlLabel: "Portail ODARC",
  },
];

const regionCache = new Map<string, DetectedRegion | null>();
/** Requêtes en cours : l'en-tête, la carte des aides et le PDF demandent la même commune au même moment */
const regionEnCours = new Map<string, Promise<DetectedRegion | null>>();

export function detectParcelRegion(lat: number, lon: number): Promise<DetectedRegion | null> {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (regionCache.has(key)) return Promise.resolve(regionCache.get(key) ?? null);
  const enCours = regionEnCours.get(key);
  if (enCours) return enCours;
  const promesse = chercherRegion(lat, lon, key).finally(() => regionEnCours.delete(key));
  regionEnCours.set(key, promesse);
  return promesse;
}

async function chercherRegion(lat: number, lon: number, key: string): Promise<DetectedRegion | null> {

  try {
    const url = `https://geo.api.gouv.fr/communes?lat=${lat}&lon=${lon}&fields=nom,codeDepartement,codeRegion,region&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{
      nom?: string;
      codeDepartement?: string;
      codeRegion?: string;
      region?: { code?: string; nom?: string };
    }>;
    const first = data[0];
    const regionCode = first?.codeRegion ?? first?.region?.code;
    const regionName = first?.region?.nom;
    if (!regionCode || !regionName) {
      regionCache.set(key, null);
      return null;
    }
    const detected: DetectedRegion = {
      commune: first.nom ?? "",
      departmentCode: first.codeDepartement ?? "",
      regionCode,
      regionName,
    };
    regionCache.set(key, detected);
    return detected;
  } catch {
    return null;
  }
}
