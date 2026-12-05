import { CROP_BY_ID, CROPS } from "../crops.js";
import { evaluateCrop, recommendCatchCrops, recommendCrops, type CropRecommendation } from "./evaluate.js";
import type { ParcelProfile } from "./profile";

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
}

const CROP_IDS = CROPS.filter((c) => !c.components && c.id !== "jachere_mellifere").map((c) => c.id);
const CROP_HELP = CROP_IDS.map((id) => `${id} (${CROP_BY_ID[id].label})`).join(", ");
const PARCEL_HELP = "Nom ou identifiant de la parcelle, tel qu'indiqué dans le contexte (champ « parcelles_disponibles »). Facultatif s'il n'y a qu'une parcelle.";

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
];

/** Validation légère des profils reçus du navigateur (données non fiables). */
export function parseProfiles(raw: unknown): ProfileEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is ProfileEntry => {
      const p = (e as ProfileEntry)?.profil;
      return (
        !!p && typeof (e as ProfileEntry).nom === "string" &&
        typeof p === "object" && !!p.soil && !!p.climate?.temperatures && !!p.climate?.precipitation &&
        Array.isArray(p.climate.precipitation.monthly_mm) && Array.isArray(p.history?.rotation_history)
      );
    })
    .slice(0, 60);
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

function findParcel(profiles: ProfileEntry[], q?: string): ProfileEntry | string {
  if (!profiles.length) return "Aucune parcelle avec diagnostic : l'exploitant doit d'abord ajouter une parcelle depuis la carte.";
  if (!q) return profiles.length === 1 ? profiles[0] : `Préciser la parcelle parmi : ${profiles.map((p) => p.nom).join(", ")}`;
  const n = norm(q);
  return profiles.find((p) => p.id === q || norm(p.nom) === n) ?? profiles.find((p) => norm(p.nom).includes(n)) ?? `Parcelle « ${q} » introuvable. Parcelles : ${profiles.map((p) => p.nom).join(", ")}`;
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

export function runTool(name: string, args: Record<string, unknown>, profiles: ProfileEntry[]): unknown {
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  if (name === "comparer_parcelles") {
    const crop = str("culture");
    if (!crop || !CROP_BY_ID[crop]) return { erreur: "Culture inconnue." };
    if (!profiles.length) return { erreur: "Aucune parcelle avec diagnostic." };
    return profiles
      .map((p) => ({ parcelle: p.nom, ...compact(evaluateCrop(p.profil, crop, p.irrigable)!) }))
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
    irrigable: p.irrigable,
    meilleures_cultures: recommendCrops(p.profil, { irrigable: p.irrigable, limit: 3 }).map((r) => `${r.label} (${r.score}/100${r.ecocrop?.limiting ? `, limité par : ${r.ecocrop.limiting.toLowerCase()}` : ""})`),
  }));
}
