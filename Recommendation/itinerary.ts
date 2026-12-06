/**
 * Itinéraire technique d'une association : doses de semis de chaque espèce, compatibilité des récoltes,
 * triage et désherbage mécanique.
 */
import { PLANTS } from "./matcher";
import type { AssociationRecommendation, ParcelProfile, PlantSpec } from "./types";

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

const MONTH_LABELS = [
  "Jan", "Fév", "Mar", "Avr", "Mai", "Juin",
  "Juil", "Août", "Sep", "Oct", "Nov", "Déc",
];

export interface SeedingDensityItem {
  speciesId: string;
  commonName: string;
  role: string;
  pureDosePct: string;
  sowingDepthCm: string;
  note: string;
}

export interface TechnicalItinerary {
  associationId: string;
  associationName: string;
  seedingDensities: SeedingDensityItem[];
  sowingStrategy: string;
  harvestCompatibility: {
    status: "Simultanée" | "Échelonnée" | "Compagne gélive / couvert";
    commonMonths: string;
    detail: string;
  };
  sortingAndSeparation: {
    method: string;
    sieveAdvice: string;
    detail: string;
  };
  nonChemicalWeeding: {
    preSowing: string;
    mechanicalPasses: string;
    biologicalSuppression: string;
  };
}

/** Liste lisible des mois (1 = janvier) ; « Selon stade » si aucun mois n'est connu. */
function formatMonthList(months: number[]): string {
  if (!months.length) return "Selon stade";
  return months.map((m) => MONTH_LABELS[m - 1] ?? String(m)).join(", ");
}

type SpeciesWithSpec = { member: AssociationRecommendation["species"][number]; spec: PlantSpec | null };

/** Caractéristiques de l'association qui orientent chaque volet de l'itinéraire. */
interface AssociationTraits {
  count: number;
  hasCereal: boolean;
  hasLegume: boolean;
  hasOilseed: boolean;
  isForage: boolean;
  hasFrostKilledPartner: boolean;
  hasCover: boolean;
}

/** Espèces fourragères : le mélange est récolté ensemble (ensilage, enrubannage, foin). */
function isForageSpecies(spec: PlantSpec | null): boolean {
  return (
    spec?.category === "couvert" ||
    spec?.category === "fourrage" ||
    spec?.id === "ray_grass" ||
    spec?.id === "dactyle"
  );
}

function describeAssociation(specs: SpeciesWithSpec[]): AssociationTraits {
  return {
    count: specs.length,
    hasCereal: specs.some((x) => x.spec?.category === "cereale"),
    hasLegume: specs.some((x) => x.spec?.nitrogen_fixer),
    hasOilseed: specs.some((x) => x.spec?.category === "oleagineux"),
    isForage: specs.every((x) => isForageSpecies(x.spec)),
    hasFrostKilledPartner: specs.some((x) => x.member.role.toLowerCase().includes("gélive")),
    hasCover: specs.some((x) => x.spec?.category === "couvert"),
  };
}

type DoseAdvice = Pick<SeedingDensityItem, "pureDosePct" | "sowingDepthCm" | "note">;

/**
 * Dose de semis (% de la dose pure) et profondeur d'une espèce selon son rôle dans le mélange.
 * Règle de substitution : chaque espèce est semée à une fraction de sa dose pure pour que la somme
 * reste proche de 100 à 120 % (références Arvalis et Terres Inovia sur les méteils et colzas associés).
 */
function seedingAdvice(
  { member, spec }: SpeciesWithSpec,
  idx: number,
  traits: AssociationTraits,
): DoseAdvice {
  const roleLower = member.role.toLowerCase();
  // Compagne gélive ou couvre-sol : dose réduite pour ne pas concurrencer la culture principale
  if (roleLower.includes("gélive") || roleLower.includes("couvre-sol") || spec?.category === "couvert") {
    return {
      pureDosePct: "25–35 %",
      sowingDepthCm: "1–2 cm",
      note: "Dose modérée pour couvrir l'inter-rang sans étouffer la culture principale.",
    };
  }
  // Céréale tuteur : dose plus forte, un peu moins si une légumineuse partage le mélange
  if (spec?.category === "cereale") {
    return {
      pureDosePct: traits.hasLegume ? "60–70 %" : "65–75 %",
      sowingDepthCm: "2–3 cm",
      note: "Assure l'effet tuteur mécanique et l'étouffement précoce des adventices.",
    };
  }
  // Légumineuse : les grosses graines (féverole, pois) se sèment en profondeur
  if (spec?.nitrogen_fixer) {
    const grosseGraine = spec.id === "feverole" || spec.id === "pois";
    return {
      pureDosePct: traits.hasCereal ? "45–55 %" : "50–60 %",
      sowingDepthCm: grosseGraine ? "4–6 cm" : "1,5–2,5 cm",
      note: "Optimise la fixation symbiotique d'azote tout en limitant la verse.",
    };
  }
  // Oléagineux principal (colza associé) : quasi pleine dose pour passer l'hiver
  if (spec?.category === "oleagineux") {
    return {
      pureDosePct: idx === 0 ? "80–90 %" : "40–50 %",
      sowingDepthCm: "1,5–2 cm",
      note: "Implantation homogène prioritaire pour passer l'hiver vigoureusement.",
    };
  }
  return {
    pureDosePct: traits.count === 2 ? "55–65 %" : "35–45 %",
    sowingDepthCm: "2–3 cm",
    note: "Dose ajustée pour équilibrer la compétition lumière/nutriments.",
  };
}

/** Un seul passage suffit sauf si les profondeurs de semis diffèrent (grosse graine à 4–6 cm). */
function sowingStrategyFor(seedingDensities: SeedingDensityItem[]): string {
  const depthsDiff =
    seedingDensities.some((d) => d.sowingDepthCm.startsWith("4")) &&
    seedingDensities.some((d) => d.sowingDepthCm.startsWith("1") || d.sowingDepthCm.startsWith("2"));
  return depthsDiff
    ? "Double passage ou semoir double trémie recommandé : semer la grosse graine en profondeur (4–6 cm) puis la petite graine en surface (1,5–3 cm) pour une levée synchrone."
    : "Semis simultané en un seul passage possible (mélange homogène dans la trémie ou rangs alternés) sur sol rappuyé.";
}

/** Récolte simultanée si les espèces partagent au moins un mois de récolte. */
function harvestCompatibilityFor(
  assoc: AssociationRecommendation,
  specs: SpeciesWithSpec[],
  traits: AssociationTraits,
): TechnicalItinerary["harvestCompatibility"] {
  const harvestSets = specs.map((x) => x.spec?.harvest_months ?? []).filter((arr) => arr.length > 0);
  // Intersection des mois de récolte : on part du premier ensemble (valeur initiale explicite)
  const commonHarvest =
    harvestSets.length > 0
      ? harvestSets.slice(1).reduce((acc, cur) => acc.filter((m) => cur.includes(m)), harvestSets[0])
      : [];

  if (traits.hasFrostKilledPartner || (traits.hasOilseed && traits.hasCover)) {
    return {
      status: "Compagne gélive / couvert",
      commonMonths: formatMonthList(assoc.calendar.harvest_months),
      detail:
        "La plante compagne est détruite par le gel hivernal ou reste basse en sous-étage : la récolte de la culture principale se fait normalement, sans sur-humidité ni gêne à la coupe.",
    };
  }
  if (commonHarvest.length > 0) {
    return {
      status: "Simultanée",
      commonMonths: formatMonthList(commonHarvest),
      detail:
        "Les espèces atteignent la maturité sur la même fenêtre : récolte combinée en un seul passage. Régler la moissonneuse sur la graine la plus fragile (vitesse batteur réduite, contre-batteur ouvert).",
    };
  }
  return {
    status: "Échelonnée",
    commonMonths: formatMonthList(assoc.calendar.harvest_months),
    detail:
      "Les dates de maturité sont légèrement décalées : privilégier une disposition en rangs ou bandes alternées pour récolter chaque espèce à son optimum sans perte par égrenage.",
  };
}

/** Triage : inutile pour un fourrage ou une compagne gélive, grilles pour céréale + légumineuse. */
function sortingFor(traits: AssociationTraits): TechnicalItinerary["sortingAndSeparation"] {
  if (traits.hasFrostKilledPartner || traits.isForage) {
    return {
      method: "Aucun triage nécessaire",
      sieveAdvice: "Récolte pure ou valorisation directe en mélange fourrager/méteil.",
      detail: traits.isForage
        ? "Le mélange est récolté et valorisé directement ensemble (ensilage, enrubannage ou foin) sans opération de séparation."
        : "La compagne n'est pas présente dans la trémie à la récolte : aucun surcoût de triage.",
    };
  }
  if (traits.hasCereal && traits.hasLegume) {
    return {
      method: "Nettoyeur-séparateur plan (grilles rondes + oblongues)",
      sieveAdvice:
        "Grille supérieure ronde 6–8 mm (retient pois/féverole) + grille inférieure oblongue 2,5–3,5 mm (laisse passer la céréale).",
      detail:
        "La différence de calibre et de forme entre la céréale et la légumineuse permet une séparation rapide (> 98 % de pureté) dès la sortie de moissonneuse ou à la ferme.",
    };
  }
  return {
    method: "Trieur rotatif / alvéolaire ou table densimétrique",
    sieveAdvice:
      "Ajuster le débit et la ventilation selon la différence de poids spécifique (PMG) des graines.",
    detail:
      "Prévoir un pré-nettoyage rapide pour abaisser l'humidité des impuretés vertes avant stockage ou séparation fine.",
  };
}

/**
 * Conseil de désherbage mécanique selon le sol : argile ≥ 38 % (sol lourd, risque de lissage) puis
 * pente ≥ 6 % (risque d'érosion). Valeurs par défaut quand le profil manque : 24 % d'argile, 2 % de pente.
 */
function weedingAdviceFor(profile: ParcelProfile | null): string {
  const clayPct = profile?.soil.texture.clay_pct ?? 24;
  const slopePct = profile?.relief_and_environment.slope_pct ?? 2;
  if (clayPct >= 38) {
    return "Sol argileux : intervenir à la herse étrille uniquement sur sol ressuyé (stade fil blanc) ; privilégier la houe rotative si croûte de battance.";
  }
  if (slopePct >= 6) {
    return "Parcelle en pente : limiter les passages mécaniques profonds pour éviter l'érosion ; privilégier un binage superficiel perpendiculaire à la pente si rangs espacés.";
  }
  return "Passage possible de herse étrille à l'aveugle (avant levée) puis au stade 3–4 feuilles de la céréale, complété par une houe rotative si besoin.";
}

/**
 * Génère un itinéraire technique détaillé pour une association de cultures :
 * densités de semis (% dose pure), compatibilité des récoltes, triage/séparation et désherbage mécanique.
 */
export function buildTechnicalItinerary(
  assoc: AssociationRecommendation,
  profile: ParcelProfile | null,
): TechnicalItinerary {
  const specs: SpeciesWithSpec[] = assoc.species.map((s) => ({
    member: s,
    spec: PLANT_BY_ID.get(s.id) ?? null,
  }));
  const traits = describeAssociation(specs);

  const seedingDensities: SeedingDensityItem[] = specs.map((x, idx) => ({
    speciesId: x.member.id,
    commonName: x.member.common_name,
    role: x.member.role,
    ...seedingAdvice(x, idx, traits),
  }));

  return {
    associationId: assoc.id,
    associationName: assoc.name,
    seedingDensities,
    sowingStrategy: sowingStrategyFor(seedingDensities),
    harvestCompatibility: harvestCompatibilityFor(assoc, specs, traits),
    sortingAndSeparation: sortingFor(traits),
    nonChemicalWeeding: {
      preSowing:
        "Réaliser 1 à 2 faux-semis superficiels (2–3 cm) 3 à 4 semaines avant le semis pour épuiser le stock d'adventices en surface.",
      // Champ partagé avec l'interface et le PDF : nom conservé
      mechanicalPasses: weedingAdviceFor(profile),
      biologicalSuppression:
        "La couverture multi-strates de l'association intercepte rapidement la lumière au sol, réduisant naturellement de 40 à 60 % la biomasse des adventices par rapport à une monoculture.",
    },
  };
}
