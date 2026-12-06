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

function formatMonthList(months: number[]): string {
  if (!months.length) return "Selon stade";
  return months.map((m) => MONTH_LABELS[m - 1] ?? String(m)).join(", ");
}

/**
 * Génère un itinéraire technique détaillé pour une association de cultures :
 * densités de semis (% dose pure), compatibilité des récoltes, triage/séparation et désherbage mécanique.
 */
export function buildTechnicalItinerary(
  assoc: AssociationRecommendation,
  profile: ParcelProfile | null,
): TechnicalItinerary {
  const specs = assoc.species.map((s) => ({
    member: s,
    spec: PLANT_BY_ID.get(s.id) ?? null,
  }));

  const count = specs.length;
  const hasCereal = specs.some((x) => x.spec?.category === "cereale");
  const hasLegume = specs.some((x) => x.spec?.nitrogen_fixer);
  const hasOilseed = specs.some((x) => x.spec?.category === "oleagineux");
  const isForage = specs.every(
    (x) =>
      x.spec?.category === "couvert" ||
      x.spec?.category === "fourrage" ||
      x.spec?.id === "ray_grass" ||
      x.spec?.id === "dactyle",
  );

  // 1. Densités de semis recommandées (% de la dose pure)
  const seedingDensities: SeedingDensityItem[] = specs.map(({ member, spec }, idx) => {
    const roleLower = member.role.toLowerCase();
    let pureDosePct = count === 2 ? "55–65 %" : "35–45 %";
    let sowingDepthCm = "2–3 cm";
    let note = "Dose ajustée pour équilibrer la compétition lumière/nutriments.";

    if (
      roleLower.includes("gélive") ||
      roleLower.includes("couvre-sol") ||
      spec?.category === "couvert"
    ) {
      pureDosePct = "25–35 %";
      sowingDepthCm = "1–2 cm";
      note = "Dose modérée pour couvrir l'inter-rang sans étouffer la culture principale.";
    } else if (spec?.category === "cereale") {
      pureDosePct = hasLegume ? "60–70 %" : "65–75 %";
      sowingDepthCm = "2–3 cm";
      note = "Assure l'effet tuteur mécanique et l'étouffement précoce des adventices.";
    } else if (spec?.nitrogen_fixer) {
      pureDosePct = hasCereal ? "45–55 %" : "50–60 %";
      sowingDepthCm = spec.id === "feverole" || spec.id === "pois" ? "4–6 cm" : "1,5–2,5 cm";
      note = "Optimise la fixation symbiotique d'azote tout en limitant la verse.";
    } else if (spec?.category === "oleagineux") {
      pureDosePct = idx === 0 ? "80–90 %" : "40–50 %";
      sowingDepthCm = "1,5–2 cm";
      note = "Implantation homogène prioritaire pour passer l'hiver vigoureusement.";
    }

    return {
      speciesId: member.id,
      commonName: member.common_name,
      role: member.role,
      pureDosePct,
      sowingDepthCm,
      note,
    };
  });

  const depthsDiff =
    seedingDensities.some((d) => d.sowingDepthCm.startsWith("4")) &&
    seedingDensities.some(
      (d) => d.sowingDepthCm.startsWith("1") || d.sowingDepthCm.startsWith("2"),
    );

  const sowingStrategy = depthsDiff
    ? "Double passage ou semoir double trémie recommandé : semer la grosse graine en profondeur (4–6 cm) puis la petite graine en surface (1,5–3 cm) pour une levée synchrone."
    : "Semis simultané en un seul passage possible (mélange homogène dans la trémie ou rangs alternés) sur sol rappuyé.";

  // 2. Compatibilité des dates de récolte
  const harvestSets = specs
    .map((x) => x.spec?.harvest_months ?? [])
    .filter((arr) => arr.length > 0);
  // Intersection des mois de récolte : on part du premier ensemble (valeur initiale explicite)
  const commonHarvest =
    harvestSets.length > 0
      ? harvestSets.slice(1).reduce((acc, cur) => acc.filter((m) => cur.includes(m)), harvestSets[0])
      : [];

  const hasFrostKilledPartner = specs.some((x) =>
    x.member.role.toLowerCase().includes("gélive"),
  );
  const hasCover = specs.some((x) => x.spec?.category === "couvert");

  let harvestCompatibility: TechnicalItinerary["harvestCompatibility"];
  if (hasFrostKilledPartner || (hasOilseed && hasCover)) {
    harvestCompatibility = {
      status: "Compagne gélive / couvert",
      commonMonths: formatMonthList(assoc.calendar.harvest_months),
      detail:
        "La plante compagne est détruite par le gel hivernal ou reste basse en sous-étage : la récolte de la culture principale se fait normalement, sans sur-humidité ni gêne à la coupe.",
    };
  } else if (commonHarvest.length > 0) {
    harvestCompatibility = {
      status: "Simultanée",
      commonMonths: formatMonthList(commonHarvest),
      detail:
        "Les espèces atteignent la maturité sur la même fenêtre : récolte combinée en un seul passage. Régler la moissonneuse sur la graine la plus fragile (vitesse batteur réduite, contre-batteur ouvert).",
    };
  } else {
    harvestCompatibility = {
      status: "Échelonnée",
      commonMonths: formatMonthList(assoc.calendar.harvest_months),
      detail:
        "Les dates de maturité sont légèrement décalées : privilégier une disposition en rangs ou bandes alternées pour récolter chaque espèce à son optimum sans perte par égrenage.",
    };
  }

  // 3. Triage & séparation
  let sortingAndSeparation: TechnicalItinerary["sortingAndSeparation"];
  if (hasFrostKilledPartner || isForage) {
    sortingAndSeparation = {
      method: "Aucun triage nécessaire",
      sieveAdvice: "Récolte pure ou valorisation directe en mélange fourrager/méteil.",
      detail: isForage
        ? "Le mélange est récolté et valorisé directement ensemble (ensilage, enrubannage ou foin) sans opération de séparation."
        : "La compagne n'est pas présente dans la trémie à la récolte : aucun surcoût de triage.",
    };
  } else if (hasCereal && hasLegume) {
    sortingAndSeparation = {
      method: "Nettoyeur-séparateur plan (grilles rondes + oblongues)",
      sieveAdvice:
        "Grille supérieure ronde 6–8 mm (retient pois/féverole) + grille inférieure oblongue 2,5–3,5 mm (laisse passer la céréale).",
      detail:
        "La différence de calibre et de forme entre la céréale et la légumineuse permet une séparation rapide (> 98 % de pureté) dès la sortie de moissonneuse ou à la ferme.",
    };
  } else {
    sortingAndSeparation = {
      method: "Trieur rotatif / alvéolaire ou table densimétrique",
      sieveAdvice:
        "Ajuster le débit et la ventilation selon la différence de poids spécifique (PMG) des graines.",
      detail:
        "Prévoir un pré-nettoyage rapide pour abaisser l'humidité des impuretés vertes avant stockage ou séparation fine.",
    };
  }

  // 4. Gestion des adventices sans chimie
  const clayPct = profile?.soil.texture.clay_pct ?? 24;
  const slopePct = profile?.relief_and_environment.slope_pct ?? 2;
  const mechanicalPasses =
    clayPct >= 38
      ? "Sol argileux : intervenir à la herse étrille uniquement sur sol ressuyé (stade fil blanc) ; privilégier la houe rotative si croûte de battance."
      : slopePct >= 6
        ? "Parcelle en pente : limiter les passages mécaniques profonds pour éviter l'érosion ; privilégier un binage superficiel perpendiculaire à la pente si rangs espacés."
        : "Passage possible de herse étrille à l'aveugle (avant levée) puis au stade 3–4 feuilles de la céréale, complété par une houe rotative si besoin.";

  return {
    associationId: assoc.id,
    associationName: assoc.name,
    seedingDensities,
    sowingStrategy,
    harvestCompatibility,
    sortingAndSeparation,
    nonChemicalWeeding: {
      preSowing:
        "Réaliser 1 à 2 faux-semis superficiels (2–3 cm) 3 à 4 semaines avant le semis pour épuiser le stock d'adventices en surface.",
      mechanicalPasses,
      biologicalSuppression:
        "La couverture multi-strates de l'association intercepte rapidement la lumière au sol, réduisant naturellement de 40 à 60 % la biomasse des adventices par rapport à une monoculture.",
    },
  };
}
