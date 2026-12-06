/**
 * Itinéraire technique d'une association : doses de semis de chaque espèce (% de la dose pure,
 * grains/m² et kg/ha), fenêtres de semis par région, compatibilité des récoltes, triage et
 * désherbage mécanique.
 *
 * Conversion : dose (kg/ha) = densité (grains/m²) × PMG (g) / 100 (Arvalis ; Chambre d'agriculture
 * de Normandie, « Semis des céréales »). Le PMG réel du lot (indiqué sur le sac, GNIS/SEMAE) prime
 * toujours sur le PMG de référence.
 */
import plantsData from "./data/plants.json";
import type { AssociationRecommendation, ParcelProfile, PlantSpec } from "./types";

const PLANT_BY_ID = new Map<string, PlantSpec>((plantsData as PlantSpec[]).map((p) => [p.id, p]));

/** Densité de semis de référence en culture pure et PMG de référence, avec la source. */
interface SeedReference {
  /** Densité en culture pure, grains/m² [min, max]. */
  grainsPerM2: [number, number];
  /** Variante pour sols argileux ou caillouteux, si la source en donne une. */
  grainsPerM2Clay?: [number, number];
  /** PMG de référence (g), null si aucune source fiable : utiliser le PMG du lot. */
  pmgG: number | null;
  source: string;
}

/**
 * Seules les espèces dont la densité et le PMG sont sourcés figurent ici. Pour les autres,
 * l'itinéraire n'affiche pas de grains/m² ni de kg/ha inventés.
 */
const SEED_REFERENCES: Record<string, SeedReference> = {
  feverole: {
    grainsPerM2: [20, 25],
    grainsPerM2Clay: [30, 30],
    pmgG: 525,
    source:
      "Terres Inovia (féverole d'hiver) : 20 à 25 grains/m² en sol limoneux, 30 en sol argileux ou caillouteux ; PMG 450 à 570 g, référence 525 g (105 à 130 kg/ha en limon).",
  },
  ble_tendre: {
    grainsPerM2: [220, 250],
    pmgG: 45,
    source:
      "Arvalis / Chambre d'agriculture : 220 à 250 grains/m² pour un semis de fin octobre (pertes à la levée de 20 % comprises), davantage pour un semis tardif ; PMG de référence 45 g (exemple Arvalis : 250 grains/m² × 45 g = 112 kg/ha).",
  },
  orge: {
    grainsPerM2: [180, 240],
    pmgG: null,
    source: "Arvalis / Chambre d'agriculture : 180 à 240 grains/m² aux dates de semis classiques (orge d'hiver).",
  },
};

/** Le texte de sol désigne-t-il un sol argileux ? (null si inconnu) */
function isClaySoil(profile: ParcelProfile | null): boolean | null {
  const cls = profile?.soil.texture.texture_class?.toLowerCase();
  if (!cls) return null;
  return cls.includes("argil");
}

/** « 60–70 % » → [0,60, 0,70] ; null si le format n'est pas reconnu. */
function parsePctRange(pct: string): [number, number] | null {
  const nums = pct.match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(",", ".")));
  if (!nums || nums.length === 0) return null;
  const lo = nums[0] / 100;
  const hi = (nums[1] ?? nums[0]) / 100;
  return [lo, hi];
}

const fmtInt = (n: number) => Math.round(n).toLocaleString("fr-FR");
/** Arrondi d'une dose en kg/ha : au kg sous 20 kg, sinon aux 5 kg. */
const roundKg = (n: number) => (n < 20 ? Math.round(n) : Math.round(n / 5) * 5);

/** Densité (grains/m²), dose (kg/ha) et source pour la part de dose pure donnée. */
function seedQuantities(
  speciesId: string,
  pureDosePct: string,
  profile: ParcelProfile | null,
): Pick<SeedingDensityItem, "grainsPerM2" | "kgPerHa" | "referencePmgG" | "seedSource"> {
  const ref = SEED_REFERENCES[speciesId];
  const pct = parsePctRange(pureDosePct);
  if (!ref || !pct) {
    return {
      grainsPerM2: null,
      kgPerHa: null,
      referencePmgG: null,
      seedSource: "Pas de référence sourcée dans le moteur : demander la densité au semencier, puis kg/ha = grains/m² × PMG du lot / 100.",
    };
  }
  const clay = isClaySoil(profile);
  let base = ref.grainsPerM2;
  let soilNote = "";
  if (ref.grainsPerM2Clay) {
    if (clay === true) {
      base = ref.grainsPerM2Clay;
      soilNote = " Sol argileux : densité haute retenue.";
    } else if (clay == null) {
      base = [ref.grainsPerM2[0], ref.grainsPerM2Clay[1]];
      soilNote = " Texture du sol inconnue : fourchette limon à argile.";
    }
  }
  const gLo = base[0] * pct[0];
  const gHi = base[1] * pct[1];
  const grains = `${fmtInt(gLo)}–${fmtInt(gHi)} grains/m²`;
  const kg =
    ref.pmgG == null
      ? null
      : `${fmtInt(roundKg((gLo * ref.pmgG) / 100))}–${fmtInt(roundKg((gHi * ref.pmgG) / 100))} kg/ha (PMG ${ref.pmgG} g)`;
  return {
    grainsPerM2: grains,
    kgPerHa: kg,
    referencePmgG: ref.pmgG,
    seedSource: `${ref.source}${soilNote}${ref.pmgG == null ? " PMG de référence non sourcé : calculer la dose en kg/ha avec le PMG du lot." : " Recalculer avec le PMG du lot."}`,
  };
}

/** Latitude approximative de la Loire (Nantes 47,2° N, Tours 47,4° N, Orléans 47,9° N). */
const LOIRE_LAT_APPROX = 47.5;

/** Association semée à l'automne (culture principale d'hiver). */
function isWinterSown(specs: SpeciesWithSpec[]): boolean {
  return specs[0]?.spec?.season === "hiver";
}

/**
 * Fenêtre de semis d'une espèce. Pois et féverole d'hiver : repères Terres Inovia, plus tardifs que
 * les céréales (« ne pas semer trop tôt » : gel et maladies). Ailleurs, calendrier du catalogue.
 */
function sowingWindowFor(x: SpeciesWithSpec, winterSown: boolean, profile: ParcelProfile | null): string {
  const id = x.spec?.id ?? x.member.id;
  if (winterSown && (id === "feverole" || id === "pois")) {
    const north =
      "fin octobre à mi-novembre au nord de la Loire (Terres Inovia, ne pas semer trop tôt)";
    const south =
      "novembre à fin décembre au sud de la Loire (Terres Inovia : 1er novembre au 20 décembre ; semis possibles jusqu'à fin décembre selon la Chambre d'agriculture du Tarn)";
    const lat = profile?.parcel.lat;
    if (lat == null) return `Latitude inconnue : ${north} ; ${south}.`;
    return `${lat >= LOIRE_LAT_APPROX ? north : south} (repère de latitude approximatif).`;
  }
  const months = x.spec?.sowing_months ?? [];
  return `Calendrier générique du catalogue : ${formatMonthList(months)} ; ajuster au bulletin régional.`;
}

const MONTH_LABELS = [
  "Jan", "Fév", "Mar", "Avr", "Mai", "Juin",
  "Juil", "Août", "Sep", "Oct", "Nov", "Déc",
];

export interface SeedingDensityItem {
  speciesId: string;
  commonName: string;
  role: string;
  pureDosePct: string;
  /** Densité dans le mélange (grains/m²), null si pas de référence sourcée. */
  grainsPerM2: string | null;
  /** Dose dans le mélange (kg/ha) au PMG de référence, null si PMG non sourcé. */
  kgPerHa: string | null;
  referencePmgG: number | null;
  seedSource: string;
  sowingWindow: string;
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

/** Légumineuses à grosse graine, séparables de la céréale par une grille à trous ronds. */
const LARGE_SEED_LEGUMES = new Set(["feverole", "pois", "pois_chiche", "lupin_blanc", "soja"]);

/**
 * Triage : inutile pour un fourrage ou une compagne gélive. Céréale + grosse légumineuse : grille à
 * trous ronds qui retient la légumineuse et laisse passer la céréale, puis grille oblongue qui
 * retient la céréale et évacue les impuretés fines. Céréale + petite graine ronde (lentille,
 * vesce) : trieur alvéolaire, qui sépare les graines courtes et rondes des grains longs.
 */
function sortingFor(traits: AssociationTraits, specs: SpeciesWithSpec[] = []): TechnicalItinerary["sortingAndSeparation"] {
  const hasLargeLegume = specs.some((x) => LARGE_SEED_LEGUMES.has(x.spec?.id ?? ""));
  if (!traits.hasFrostKilledPartner && !traits.isForage && traits.hasCereal && traits.hasLegume && !hasLargeLegume) {
    return {
      method: "Trieur alvéolaire (graines rondes / grains longs)",
      sieveAdvice:
        "Alvéoles calibrées sur la petite légumineuse : elle est soulevée par les alvéoles, la céréale (grain long) reste dans l'auge. Pré-nettoyage au séparateur à grilles avant passage.",
      detail:
        "Lentille ou vesce et céréale ont des largeurs proches : une simple grille ronde sépare mal. Régler le trieur sur un échantillon du lot et contrôler la pureté avant livraison.",
    };
  }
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
        "Grille supérieure à trous ronds, choisie juste sous le calibre de la légumineuse : elle retient pois ou féverole et laisse passer la céréale. Grille inférieure oblongue, choisie juste sous l'épaisseur du grain de céréale : elle retient la céréale et évacue graines d'adventices et brisures.",
      detail:
        "La différence de calibre entre la céréale et la grosse légumineuse permet une séparation à la ferme ou chez l'organisme stockeur. Choisir les grilles sur un échantillon du lot et contrôler la pureté obtenue (exigences de l'acheteur).",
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
  const measuredClay = profile?.soil.texture.clay_pct;
  const measuredSlope = profile?.relief_and_environment.slope_pct;
  const clayPct = measuredClay ?? 24;
  const slopePct = measuredSlope ?? 2;
  // Toute valeur supposée est signalée : le conseil ne doit pas passer pour une mesure
  const assumed: string[] = [];
  if (measuredClay == null) assumed.push("argile non mesurée, 24 % supposés");
  if (measuredSlope == null) assumed.push("pente non mesurée, 2 % supposés");
  const caveat = assumed.length > 0 ? ` (Valeurs supposées : ${assumed.join(" ; ")}. À vérifier sur la parcelle.)` : "";

  if (clayPct >= 38) {
    return `Sol argileux : intervenir à la herse étrille uniquement sur sol ressuyé (stade fil blanc) ; privilégier la houe rotative si croûte de battance.${caveat}`;
  }
  if (slopePct >= 6) {
    return `Parcelle en pente : limiter les passages mécaniques profonds pour éviter l'érosion ; privilégier un binage superficiel perpendiculaire à la pente si rangs espacés.${caveat}`;
  }
  return `Passage possible de herse étrille à l'aveugle (avant levée) puis au stade 3–4 feuilles de la céréale, complété par une houe rotative si besoin.${caveat}`;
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

  const winterSown = isWinterSown(specs);
  const seedingDensities: SeedingDensityItem[] = specs.map((x, idx) => {
    const advice = seedingAdvice(x, idx, traits);
    return {
      speciesId: x.member.id,
      commonName: x.member.common_name,
      role: x.member.role,
      ...advice,
      ...seedQuantities(x.member.id, advice.pureDosePct, profile),
      sowingWindow: sowingWindowFor(x, winterSown, profile),
    };
  });

  return {
    associationId: assoc.id,
    associationName: assoc.name,
    seedingDensities,
    sowingStrategy: sowingStrategyFor(seedingDensities),
    harvestCompatibility: harvestCompatibilityFor(assoc, specs, traits),
    sortingAndSeparation: sortingFor(traits, specs),
    nonChemicalWeeding: {
      preSowing:
        "Réaliser 1 à 2 faux-semis superficiels (2–3 cm) 3 à 4 semaines avant le semis pour épuiser le stock d'adventices en surface.",
      // Champ partagé avec l'interface et le PDF : nom conservé
      mechanicalPasses: weedingAdviceFor(profile),
      biologicalSuppression:
        "La couverture multi-strates de l'association intercepte rapidement la lumière au sol et réduit la biomasse des adventices par rapport à une culture pure ; l'effet dépend de la vigueur d'implantation.",
    },
  };
}
