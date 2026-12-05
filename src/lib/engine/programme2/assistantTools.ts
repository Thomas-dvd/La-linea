import { CROP_BY_ID, CROPS, cropFromRpgCode } from "../crops.js";
import { evaluateCrop, recommendCatchCrops, recommendCrops, type CropRecommendation } from "./evaluate.js";
import type { ParcelProfile } from "./profile";
import { simulatePlan, type SimulationArgs, type SimulationInput } from "./simulation.js";
import { checkPac } from "../pac.js";
import { CATCH_CROPS } from "./faoData.js";
import { compareImpact, farmImpactSummary, type FarmImpactEntry, type ImpactComparison } from "./impact.js";

/**
 * Outils mis à disposition de l'assistant IA : il n'invente pas de recommandations,
 * il interroge le Programme 2 sur les profils des parcelles de l'exploitant et explique les résultats.
 * Format « function calling » (OpenAI Chat Completions).
 */

export interface ProfileEntry {
  id: string;
  nom: string;
  irrigable: boolean;
  profil: ParcelProfile;
  /** Parcelle ouverte à l'écran en ce moment : c'est d'elle que parle l'exploitant par défaut */
  ouverte?: boolean;
  /** Parcelle consultée sur la carte, pas (encore) dans l'exploitation */
  horsExploitation?: boolean;
}

const CROP_IDS = CROPS.filter((c) => !c.components && c.id !== "jachere_mellifere").map((c) => c.id);
const CROP_HELP = CROP_IDS.map((id) => `${id} (${CROP_BY_ID[id].label})`).join(", ");
const PARCEL_HELP = "Nom ou identifiant de la parcelle, tel qu'indiqué dans le contexte (champ « parcelles_disponibles »). Facultatif s'il n'y a qu'une parcelle ; par défaut, la parcelle ouverte sur la carte.";

export const TOOL_DEFS = [
  {
    type: "function" as const,
    function: {
      name: "classer_cultures",
      description:
        "Classe les cultures adaptées à une parcelle (FAO EcoCrop : température, pH, texture, drainage, gel ; besoins en eau FAO-56 et pertes de rendement FAO-33 ; rotation). Renvoie pour chacune la note, le facteur limitant, le besoin d'irrigation et les actions concrètes. À utiliser avant tout conseil de choix de culture.",
      parameters: {
        type: "object",
        properties: {
          parcelle: { type: "string", description: PARCEL_HELP },
          irrigue: { type: "boolean", description: "Évaluer avec irrigation (par défaut : selon la parcelle)" },
          nombre: { type: "integer", description: "Nombre de cultures à renvoyer (1–18, défaut 6)" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "evaluer_culture",
      description:
        "Évaluation détaillée d'une culture sur une parcelle : chaque facteur FAO avec ses seuils, bilan hydrique mois par mois (Kc, ET0, ETc, pluie efficace, déficit), irrigation nette en mm et m³/ha, rotation, actions et sources.",
      parameters: {
        type: "object",
        properties: {
          parcelle: { type: "string", description: PARCEL_HELP },
          culture: { type: "string", enum: CROP_IDS, description: `Culture : ${CROP_HELP}` },
          irrigue: { type: "boolean" },
        },
        required: ["culture"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "couverts_interculture",
      description:
        "Couverts d'interculture adaptés à la parcelle avant la culture suivante (moutarde, radis, avoine, seigle, ray-grass, trèfle incarnat, sarrasin) : note et justification agronomique.",
      parameters: {
        type: "object",
        properties: {
          parcelle: { type: "string", description: PARCEL_HELP },
          culture_suivante: { type: "string", enum: CROP_IDS },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "comparer_parcelles",
      description: "Compare une même culture sur toutes les parcelles de l'exploitation, pour choisir où la placer.",
      parameters: {
        type: "object",
        properties: { culture: { type: "string", enum: CROP_IDS } },
        required: ["culture"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "simuler_assolement",
      description:
        "Calcule le meilleur assolement de l'exploitation (même moteur que la page Simulation : marge, eau, électricité, stress-tests sécheresse et prix) et le compare à l'assolement actuel. Permet de tester des variantes : objectif, part maximale par culture, volume d'eau disponible, cultures exclues ou imposées sur une parcelle, baisse ou hausse de prix. À utiliser pour toute question « et si… » sur le plan de cultures de l'exploitation.",
      parameters: {
        type: "object",
        properties: {
          objectif: { type: "string", enum: ["marge", "diversite", "resilience"], description: "marge = gagner le plus ; diversite = varier sans trop perdre ; resilience = meilleur pire cas (sécheresse, prix)" },
          part_max_culture_pct: { type: "number", description: "Part maximale d'une même culture, en % de la surface" },
          eau_max_m3: { type: ["number", "null"], description: "Volume d'irrigation disponible sur l'exploitation (m³), null = sans limite" },
          cultures_exclues: { type: "array", items: { type: "string", enum: CROP_IDS } },
          cultures_autorisees: { type: "array", items: { type: "string", enum: CROP_IDS }, description: "Restreindre aux cultures possibles (débouchés, matériel)" },
          imposer: {
            type: "array",
            description: "Cultures imposées par l'exploitant sur certaines parcelles",
            items: { type: "object", properties: { parcelle: { type: "string" }, culture: { type: "string", enum: CROP_IDS } }, required: ["parcelle", "culture"], additionalProperties: false },
          },
          prix: { type: "object", description: "Multiplicateur de prix par culture, ex. {\"ble_tendre\": 0.8} pour −20 %", additionalProperties: { type: "number" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "chiffrer_impact",
      description:
        "Chiffre l'impact environnemental d'un changement par rapport à la situation actuelle : eau d'irrigation économisée (m³) ou déficit évité (mm), engrais azoté économisé (kg N, références Agreste et Terres Inovia), émissions évitées (kg CO2e, ADEME et GIEC), nitrates piégés par un couvert, mois de sol couvert l'hiver, nouvelle famille dans la rotation. Soit pour une parcelle et une culture (et un couvert éventuel), soit pour tout le plan proposé par la simulation. À utiliser pour toute question sur l'environnement, l'eau, l'azote, le climat ou les économies d'intrants.",
      parameters: {
        type: "object",
        properties: {
          portee: { type: "string", enum: ["parcelle", "exploitation"], description: "parcelle = une culture sur une parcelle ; exploitation = tout le plan proposé par la simulation" },
          parcelle: { type: "string", description: PARCEL_HELP },
          culture: { type: "string", enum: CROP_IDS, description: "Culture envisagée (portée parcelle)" },
          couvert: { type: "string", enum: CATCH_CROPS.map((c) => c.id), description: "Couvert d'interculture semé avant la culture (facultatif)" },
          variantes: { type: "object", description: "Paramètres de simuler_assolement pour le plan proposé (portée exploitation)", additionalProperties: true },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "verifier_pac",
      description:
        "Vérifie la conformité PAC (campagne 2026, France) de l'assolement actuel ou du plan proposé par la simulation : BCAE 7 (rotation, diversification), BCAE 8, BCAE 6 (couverture des sols) et points de l'éco-régime (niveau standard ou supérieur). Chaque règle a un statut, un constat chiffré, un conseil et sa source réglementaire. À utiliser pour toute question sur la PAC, les aides, l'éco-régime ou la conformité d'un changement de cultures.",
      parameters: {
        type: "object",
        properties: {
          plan: { type: "string", enum: ["actuel", "propose"], description: "actuel = cultures en place ; propose = plan calculé par la simulation (mêmes variantes que simuler_assolement)" },
          variantes: { type: "object", description: "Paramètres de simuler_assolement pour le plan proposé (objectif, imposer, cultures_exclues…)", additionalProperties: true },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "bilan_exploitation",
      description:
        "Fait le point sur toute l'exploitation en un appel : pour chaque parcelle, la culture en place et sa note, la meilleure alternative, le déficit d'eau et le couvert d'interculture conseillé ; puis l'écart entre l'assolement actuel et le plan optimisé. À utiliser quand l'exploitant demande un bilan, des priorités ou « par où commencer ».",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
];

/** Validation légère des profils reçus du navigateur (données non fiables). */
export function parseProfiles(raw: unknown): ProfileEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((e): ProfileEntry => ({ ...(e as ProfileEntry), ouverte: (e as ProfileEntry)?.ouverte === true, horsExploitation: (e as ProfileEntry)?.horsExploitation === true }))
    .filter((e): e is ProfileEntry => {
      const p = (e as ProfileEntry)?.profil;
      return (
        !!p && typeof (e as ProfileEntry).nom === "string" &&
        typeof p === "object" && !!p.soil && typeof p.soil.texture === "object" && !!p.climate?.temperatures && !!p.climate?.precipitation &&
        Array.isArray(p.climate.temperatures.monthly_mean_c) && typeof p.climate.frost === "object" && !!p.climate.frost &&
        typeof p.climate.evapotranspiration === "object" && !!p.climate.evapotranspiration && Number.isFinite(p.parcel?.lat) &&
        Array.isArray(p.climate.precipitation.monthly_mm) && Array.isArray(p.history?.rotation_history)
      );
    })
    .slice(0, 60);
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

function findParcel(profiles: ProfileEntry[], q?: string): ProfileEntry | string {
  if (!profiles.length) return "Aucune parcelle avec diagnostic : l'exploitant doit d'abord ajouter une parcelle depuis la carte.";
  if (!q || !norm(q)) {
    const opened = profiles.find((p) => p.ouverte);
    if (opened) return opened;
    return profiles.length === 1 ? profiles[0] : `Préciser la parcelle parmi : ${profiles.map((p) => p.nom).join(", ")}`;
  }
  const n = norm(q);
  const exact = profiles.find((p) => p.id === q || norm(p.nom) === n);
  if (exact) return exact;
  const partial = profiles.filter((p) => norm(p.nom).includes(n));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return `Plusieurs parcelles correspondent à « ${q} » : ${partial.map((p) => p.nom).join(", ")}. Préciser laquelle.`;
  return `Parcelle « ${q} » introuvable. Parcelles : ${profiles.map((p) => p.nom).join(", ")}`;
}

/** Version compacte d'une recommandation pour le modèle (moins de jetons). */
function compact(r: CropRecommendation) {
  return {
    culture: r.cropId,
    libelle: r.label,
    note: r.score,
    verdict: r.verdict,
    facteur_limitant: r.ecocrop?.limiting ?? null,
    irrigation_nette_mm: r.water?.irrigationMm ?? null,
    pic_de_besoin: r.water?.peakMonth ?? null,
    rotation: r.rotation.notes,
    marge_brute_reference_eur_ha: r.referenceMarginPerHa,
    actions: r.actions,
  };
}

/** Culture en place d'après le profil (premier élément de l'historique). */
const currentCrop = (p: ParcelProfile) => cropFromRpgCode(p.history.rotation_history[0]?.code_cultu);

/** Bilan de l'exploitation : une ligne par parcelle, puis l'écart avec le plan optimisé. */
function farmBriefing(profiles: ProfileEntry[], sim: SimulationInput | null) {
  const farm = profiles.filter((p) => !p.horsExploitation);
  if (!farm.length) return { erreur: "Aucune parcelle de l'exploitation avec diagnostic : ajoutez des parcelles depuis la carte." };
  const parcelles = farm.slice(0, 30).map((p) => {
    const best = recommendCrops(p.profil, { irrigable: p.irrigable, limit: 3 });
    const cur = currentCrop(p.profil);
    const curEval = cur && !cur.components ? evaluateCrop(p.profil, cur.id, p.irrigable) : null;
    const next = best[0];
    return {
      parcelle: p.nom,
      irrigable: p.irrigable,
      culture_en_place: cur?.label ?? null,
      note_culture_en_place: curEval?.score ?? null,
      facteur_limitant_en_place: curEval?.ecocrop?.limiting ?? null,
      deficit_eau_en_place_mm: curEval?.water?.irrigationMm ?? null,
      meilleures_cultures_suivantes: best.map((r) => ({ culture: r.label, note: r.score, facteur_limitant: r.ecocrop?.limiting ?? null })),
      couvert_conseille: next ? recommendCatchCrops(p.profil, next.cropId)[0]?.label ?? null : null,
      actions_prioritaires: next?.actions.slice(0, 2) ?? [],
    };
  });
  let plan: unknown = "Simulation indisponible : ouvrez la page Simulation une fois pour charger les données économiques.";
  if (sim) {
    try {
      const r = simulatePlan(sim, {});
      plan = { objectif: r.objectif, ecart_vs_actuel: r.ecart_vs_actuel, plan_propose: r.plan_propose && { marge_totale_eur: r.plan_propose.marge_totale_eur, parts_pct: r.plan_propose.parts_pct, pire_cas_eur: r.plan_propose.pire_cas_eur }, remarques: r.remarques };
    } catch {
      plan = "Simulation impossible avec ces données.";
    }
  }
  return { parcelles, assolement: plan };
}

/**
 * Conformité PAC d'un assolement : cultures de l'année N (actuelles ou proposées) et précédents connus
 * (N-1 = culture en place pour un plan proposé, précédent réel sinon).
 */
function pacCheck(sim: SimulationInput | null, plan: "actuel" | "propose", variantes: SimulationArgs) {
  if (!sim) return { erreur: "Pas de données d'exploitation : ajoutez et diagnostiquez vos parcelles." };
  let crops: (string | undefined)[];
  if (plan === "propose") {
    const r = simulatePlan(sim, variantes);
    if (!r.plan_propose) return { erreur: r.message };
    crops = r.plan_propose.parcelles.map((p) => p.culture_id);
  } else {
    crops = sim.contexts.map((c) => c.currentCropId);
    const missing = sim.contexts.filter((c) => !c.currentCropId).map((c) => c.name);
    if (missing.length) return { erreur: `Culture en place non renseignée pour : ${missing.join(", ")}. L'exploitant peut la saisir dans « Mon exploitation ».` };
  }
  const res = checkPac({
    parcels: sim.contexts.map((c, i) => ({
      id: c.parcelId,
      name: c.name,
      areaHa: c.areaHa,
      cropId: crops[i]!,
      previousCropIds: (plan === "propose" ? [c.currentCropId, c.actualPreviousCropId] : [c.actualPreviousCropId]).filter((x): x is string => !!x),
    })),
  });
  return {
    plan,
    campagne: res.campagne,
    eco_regime: { niveau: res.ecoRegime.niveau, points: res.ecoRegime.points, detail: res.ecoRegime.detail.filter((d) => d.surfaceHa > 0 || d.points > 0), bonus: res.ecoRegime.bonus, remarques: res.ecoRegime.remarques, source: res.ecoRegime.source },
    regles: res.regles,
    avertissements: res.avertissements,
    rappel: "Contrôle indicatif : la déclaration PAC fait foi (Telepac, DDT). Les cultures secondaires et l'historique au-delà de N-2 ne sont pas connus de TERRA.",
  };
}

/** Indicateurs d'impact compacts pour le modèle. */
function compactImpact(r: ImpactComparison) {
  return {
    actuel: r.current?.label ?? null,
    propose: r.proposed.label,
    couvert: r.catchCrop?.label ?? null,
    surface_ha: +r.areaHa.toFixed(2),
    indicateurs: r.indicators.map((i) => ({ indicateur: i.label, par_ha: i.perHa, unite: i.unit, total: i.total, unite_total: i.totalUnit, estimation: i.estimate, explication: i.explanation, sources: i.sources })),
    limites: r.caveats,
  };
}

/** Impact environnemental : une culture sur une parcelle, ou tout le plan proposé par la simulation. */
function impactTool(args: Record<string, unknown>, profiles: ProfileEntry[], sim: SimulationInput | null) {
  if (args.portee === "exploitation") {
    if (!sim) return { erreur: "Pas de données d'exploitation : ajoutez et diagnostiquez vos parcelles." };
    const r = simulatePlan(sim, (args.variantes ?? {}) as SimulationArgs);
    if (!r.plan_propose) return { erreur: r.message };
    const entries: FarmImpactEntry[] = [];
    const skipped: string[] = [];
    r.plan_propose.parcelles.forEach((p, i) => {
      const c = sim.contexts[i];
      const prof = profiles.find((x) => x.id === c.parcelId);
      if (!prof) return skipped.push(p.parcelle);
      // Eau : celle que le plan prévoit réellement (irrigué ou non, dose du plan), pour que les deux outils concordent
      const cur = r.assolement_actuel?.parcelles[i];
      entries.push({
        name: p.parcelle, profil: prof.profil, areaHa: c.areaHa, currentCropId: c.currentCropId ?? null, proposedCropId: p.culture_id, irrigable: c.irrigable,
        proposedIrrigationMm: p.irriguee ? p.eau_m3_ha / 10 : 0,
        currentIrrigationMm: cur ? (cur.irriguee ? cur.eau_m3_ha / 10 : 0) : undefined,
      });
    });
    if (!entries.length) return { erreur: "Aucun profil de parcelle disponible pour chiffrer l'impact." };
    const f = farmImpactSummary(entries);
    // Réponse compacte : explications et sources une seule fois, au plus 10 parcelles détaillées
    const first = f.parcels[0]?.impact;
    const MAX = 10;
    return {
      synthese: f.sentence,
      totaux: f.totals,
      methode: first ? first.indicators.map((i) => ({ indicateur: i.label, sources: i.sources })) : [],
      parcelles: f.parcels.slice(0, MAX).map((p) => ({
        parcelle: p.name, actuel: p.impact.current?.label ?? null, propose: p.impact.proposed.label,
        indicateurs: p.impact.indicators.map((i) => ({ indicateur: i.label, par_ha: i.perHa, unite: i.unit, total: i.total })),
      })),
      ...(f.parcels.length > MAX ? { autres_parcelles: f.parcels.length - MAX } : {}),
      notes: [...f.notes, ...(skipped.length ? [`Sans profil (non chiffrées) : ${skipped.join(", ")}`] : [])],
      plan: r.plan_propose.parts_pct,
    };
  }
  const parcel = findParcel(profiles, typeof args.parcelle === "string" ? args.parcelle : undefined);
  if (typeof parcel === "string") return { erreur: parcel };
  const crop = typeof args.culture === "string" && CROP_BY_ID[args.culture] ? args.culture : recommendCrops(parcel.profil, { irrigable: parcel.irrigable, limit: 1 })[0]?.cropId;
  if (!crop) return { erreur: "Culture à évaluer inconnue." };
  const cover = typeof args.couvert === "string" && CATCH_CROPS.some((c) => c.id === args.couvert) ? args.couvert : undefined;
  return {
    parcelle: parcel.nom,
    ...compactImpact(compareImpact(parcel.profil, currentCrop(parcel.profil)?.id ?? null, crop, { irrigable: parcel.irrigable, catchCropId: cover })),
  };
}

export function runTool(name: string, args: Record<string, unknown>, profiles: ProfileEntry[], sim: SimulationInput | null = null): unknown {
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  if (name === "simuler_assolement") {
    if (!sim) return { erreur: "Pas de données de simulation : l'exploitant doit avoir des parcelles diagnostiquées dans son exploitation." };
    return simulatePlan(sim, args as SimulationArgs);
  }
  if (name === "bilan_exploitation") return farmBriefing(profiles, sim);
  if (name === "chiffrer_impact") return impactTool(args, profiles, sim);
  if (name === "verifier_pac") return pacCheck(sim, args.plan === "propose" ? "propose" : "actuel", (args.variantes ?? {}) as SimulationArgs);
  if (name === "comparer_parcelles") {
    const crop = str("culture");
    if (!crop || !CROP_BY_ID[crop]) return { erreur: "Culture inconnue." };
    if (CROP_BY_ID[crop].components) return { erreur: "Association de cultures : utiliser la page Cultures associées." };
    if (!profiles.length) return { erreur: "Aucune parcelle avec diagnostic." };
    return profiles
      .flatMap((p) => {
        const r = evaluateCrop(p.profil, crop, p.irrigable);
        if (!r) return [];
        const { actions: _a, rotation: _r, ...rest } = compact(r) as ReturnType<typeof compact> & { actions?: unknown; rotation?: unknown };
        return [{ parcelle: p.horsExploitation ? `${p.nom} (consultée sur la carte, hors exploitation)` : p.nom, ...rest }];
      })
      .sort((a, b) => b.note - a.note);
  }
  const parcel = findParcel(profiles, str("parcelle"));
  if (typeof parcel === "string") return { erreur: parcel };
  const irrigable = typeof args.irrigue === "boolean" ? args.irrigue : parcel.irrigable;
  if (name === "classer_cultures") {
    const n = Math.max(1, Math.min(18, Number(args.nombre) || 6));
    return { parcelle: parcel.nom, irrigue: irrigable, cultures: recommendCrops(parcel.profil, { irrigable, limit: n }).map(compact) };
  }
  if (name === "evaluer_culture") {
    const crop = str("culture");
    const r = crop ? evaluateCrop(parcel.profil, crop, irrigable) : null;
    if (!r) return { erreur: "Culture inconnue ou non évaluable (associations : évaluer chaque composante)." };
    return { parcelle: parcel.nom, irrigue: irrigable, ...r };
  }
  if (name === "couverts_interculture") {
    const next = str("culture_suivante");
    return { parcelle: parcel.nom, culture_suivante: next ?? null, couverts: recommendCatchCrops(parcel.profil, next && CROP_BY_ID[next] ? next : undefined).slice(0, 5) };
  }
  return { erreur: `Outil inconnu : ${name}` };
}

/** Synthèse injectée dans le contexte : les 3 meilleures cultures par parcelle. */
export function programme2Summary(profiles: ProfileEntry[]) {
  return profiles.slice(0, 20).map((p) => ({
    parcelle: p.nom,
    ...(p.ouverte && { ouverte_sur_la_carte: true }),
    ...(p.horsExploitation && { hors_exploitation: true }),
    irrigable: p.irrigable,
    meilleures_cultures: recommendCrops(p.profil, { irrigable: p.irrigable, limit: 3 }).map((r) => `${r.label} (${r.score}/100${r.ecocrop?.limiting ? `, limité par : ${r.ecocrop.limiting.toLowerCase()}` : ""})`),
  }));
}
