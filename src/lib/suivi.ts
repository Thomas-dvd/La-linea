/**
 * Suivi des parcelles dans la saison : champs suivis stockés dans le navigateur, étapes de culture
 * (semis, entretien, récolte) déduites de la fiche d'implantation, et état de chaque étape.
 */
import { buildTechnicalItinerary, PLANTS, type AssociationRecommendation, type ParcelProfile } from "../../Recommendation";
import type { SavedParcel } from "../components/SavedParcelsCard";
import { ficheAssociation, MONTHS } from "./implantation";
import { ecrireStockage } from "./stockage";

/**
 * Suivi de saison d'une culture mixte sur un champ : les étapes de l'année, ce qui est fait,
 * et le rendement obtenu. Stocké dans le navigateur, sans compte.
 */
export interface Suivi {
  parcel: SavedParcel;
  assocId: string;
  assocName: string;
  /** Date de début du suivi (ISO) */
  depuis: string;
  /** Étapes faites : id → date ISO */
  faites: Record<string, string>;
  /** Rendement total obtenu (q/ha) */
  rendementQha: number | null;
  /** Association telle qu'elle était au départ du suivi (le classement peut changer ensuite) */
  assoc?: AssociationRecommendation;
  /** Début de la campagne en cours (ISO) ; par défaut, le début du suivi */
  campagne?: string;
  /** Rendements des saisons précédentes */
  historique?: { annee: number; rendementQha: number | null }[];
}

const KEY = "terra:suivi:v1";

export function chargerSuivis(): Record<string, Suivi> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    // On ne garde que les suivis complets : une entrée abîmée ne doit pas casser l'écran
    return Object.fromEntries(
      Object.entries(data as Record<string, Partial<Suivi>>).filter(
        ([, s]) =>
          !!s &&
          typeof s.assocId === "string" &&
          typeof s.assocName === "string" &&
          typeof s.depuis === "string" &&
          !!s.faites &&
          typeof s.faites === "object" &&
          typeof s.parcel?.id === "string" &&
          !!s.parcel.feature?.geometry &&
          (s.assoc == null ||
            (typeof s.assoc.id === "string" &&
              Array.isArray(s.assoc.species) &&
              typeof s.assoc.estimated_ler?.min === "number" &&
              typeof s.assoc.estimated_ler?.max === "number" &&
              !!s.assoc.synergy_breakdown &&
              typeof s.assoc.synergy_breakdown === "object")) &&
          (s.historique == null ||
            (Array.isArray(s.historique) &&
              s.historique.every(
                (h) =>
                  !!h &&
                  typeof h.annee === "number" &&
                  (h.rendementQha === null || typeof h.rendementQha === "number"),
              ))) &&
          Number.isFinite(Date.parse(s.campagne ?? s.depuis)),
      ),
    ) as Record<string, Suivi>;
  } catch {
    return {};
  }
}

export function enregistrerSuivis(s: Record<string, Suivi>) {
  // stockage plein ou désactivé : le suivi reste en mémoire
  ecrireStockage(KEY, JSON.stringify(s));
}

export interface EtapeSaison {
  id: string;
  titre: string;
  detail: string;
  /** Mois où l'étape se fait (1 à 12) */
  mois: number[];
  /** Étape qui demande une saisie (rendement) */
  saisie?: boolean;
}

const PLANT_BY_ID = new Map(PLANTS.map((p) => [p.id, p]));
const mod = (m: number) => ((m - 1 + 12) % 12) + 1;
/** Nombre de mois pour aller de a à b en avançant dans l'année (0 à 11). */
const ecart = (a: number, b: number) => (b - a + 12) % 12;

/** Découpe des mois en plages consécutives, décembre → janvier compris : [3,4,10,11] → [[3,4],[10,11]]. */
export function plages(mois: number[]): number[][] {
  const set = new Set(mois);
  if (!set.size) return [];
  if (set.size === 12) return [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]];
  const debuts = [...set].filter((m) => !set.has(mod(m - 1)));
  return debuts
    .sort((a, b) => a - b)
    .map((d) => {
      const run = [d];
      while (set.has(mod(run[run.length - 1] + 1))) run.push(mod(run[run.length - 1] + 1));
      return run;
    });
}

/**
 * La plage qui contient le mois de référence, sinon la prochaine à venir.
 * (Le blé ne lit pas le calendrier, l'agriculteur si : on lui donne une seule date, pas quatre.)
 */
function prochainePlage(runs: number[][], moisRef: number): number[] {
  return (
    runs.find((r) => r.includes(moisRef)) ??
    [...runs].sort((a, b) => ecart(moisRef, a[0]) - ecart(moisRef, b[0]))[0]
  );
}

/** Les étapes de la saison, dans l'ordre, calées sur le calendrier de l'association. */
export function etapesSaison(
  assoc: AssociationRecommendation,
  parcelHa: number,
  profile: ParcelProfile | null,
  /** Mois de début de la campagne : choisit entre semis de printemps et d'automne quand les deux existent */
  moisRef: number,
): EtapeSaison[] {
  const fiche = ficheAssociation(assoc, parcelHa);
  const itin = buildTechnicalItinerary(assoc, profile);
  const semis = prochainePlage(plages(fiche.fenetreSemis.length ? fiche.fenetreSemis : [9, 10]), moisRef);
  const finSemis = semis[semis.length - 1];
  // La récolte qui suit ce semis (et pas celle d'une autre période de l'année)
  const recolte = prochainePlage(plages(fiche.fenetreRecolte.length ? fiche.fenetreRecolte : [7]), mod(finSemis + 1));
  const s0 = semis[0];
  const automne = s0 >= 8 && s0 <= 11;
  const fixatrices = assoc.species.filter((s) => PLANT_BY_ID.get(s.id)?.nitrogen_fixer).map((s) => s.common_name);
  const semences = fiche.rows
    .filter((r) => r.quantite !== "n.d.")
    .map((r) => `${r.name} : ${r.quantite}`)
    .join(" · ");

  const etapes: EtapeSaison[] = [
    {
      id: "commande",
      titre: "Commander les semences",
      detail: semences ? `Pour ce champ : ${semences}.` : "Commandez les semences de chaque espèce du mélange.",
      mois: [mod(s0 - 1)],
    },
    { id: "sol", titre: "Préparer le sol", detail: fiche.etapes[0] ?? "", mois: [semis[0]] },
    { id: "semis", titre: "Semer", detail: fiche.etapes[1] ?? itin.sowingStrategy, mois: semis },
    {
      id: "desherbage",
      titre: "Désherber sans chimie",
      detail: itin.nonChemicalWeeding.mechanicalPasses,
      mois: automne ? [mod(semis[semis.length - 1] + 1), 3] : [mod(semis[semis.length - 1] + 1), mod(semis[semis.length - 1] + 2)],
    },
  ];
  if (fixatrices.length) {
    etapes.push({
      id: "azote",
      titre: "Ajuster l'azote",
      detail: `${fixatrices.join(" et ")} fixe${fixatrices.length > 1 ? "nt" : ""} l'azote de l'air : réduisez ou supprimez l'apport d'engrais azoté.`,
      mois: automne ? [2, 3] : [mod(semis[semis.length - 1] + 1)],
    });
  }
  if (fiche.couvert) {
    etapes.push({
      id: "destruction",
      titre: "Détruire le couvert",
      detail: "Broyage, roulage par gel ou déchaumage, au moins 4 à 6 semaines avant la culture suivante.",
      mois: recolte,
    });
  } else {
    etapes.push(
      { id: "recolte", titre: "Récolter", detail: itin.harvestCompatibility.detail, mois: recolte },
      {
        id: "tri",
        titre: "Trier les graines",
        detail: `${itin.sortingAndSeparation.method}. ${itin.sortingAndSeparation.sieveAdvice}`,
        mois: [recolte[recolte.length - 1]],
      },
      {
        id: "rendement",
        titre: "Noter mon rendement",
        detail: "Comparez ce que vous avez récolté avec la prévision de TERRA.",
        mois: [recolte[recolte.length - 1]],
        saisie: true,
      },
    );
  }
  return etapes;
}

export type EtatEtape = "faite" | "maintenant" | "bientot" | "plus-tard" | "en-retard";

/**
 * Position de chaque étape par rapport au mois courant. La saison démarre au mois de la commande :
 * si rien n'est fait et que la fenêtre de semis est passée, tout est reporté à la campagne suivante.
 */
export function etatsEtapes(etapes: EtapeSaison[], faites: Record<string, string>, moisCourant: number): EtatEtape[] {
  const debut = etapes[0].mois[0];
  const off = (m: number) => ecart(debut, m);
  // Les étapes se suivent : un mois qui tombe avant l'étape précédente appartient à l'année suivante
  // (une récolte en juillet après une commande en juillet est douze mois plus tard, pas « maintenant »)
  let precedent = 0;
  const plagesEtapes = etapes.map((e) => {
    const ms = e.mois.map(off).map((o) => (o < precedent ? o + 12 : o));
    const start = Math.min(...ms);
    precedent = start;
    return { start, end: Math.max(...ms) };
  });
  const iSemis = etapes.findIndex((e) => e.id === "semis");
  const semis = iSemis >= 0 ? plagesEtapes[iSemis] : null;
  let cur = off(moisCourant);
  // Semis fait : on est dans la seconde partie de la campagne si le mois courant précède le semis
  if (semis && faites[etapes[iSemis].id] && cur < semis.start) cur += 12;
  const rienFait = !etapes.some((e) => faites[e.id]);
  const finSemis = semis ? semis.end : 0;
  const campagneSuivante = rienFait && cur > finSemis;
  let premiere = true;
  return etapes.map((e, i) => {
    if (faites[e.id]) return "faite";
    const { start, end } = plagesEtapes[i];
    let etat: EtatEtape;
    if (campagneSuivante) etat = premiere ? "bientot" : "plus-tard";
    else if (cur >= start && cur <= end) etat = "maintenant";
    else if (cur > end) etat = "en-retard";
    else etat = premiere ? "bientot" : "plus-tard";
    premiere = false;
    return etat;
  });
}

export const moisLabel = (mois: number[]) => {
  const noms = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  if (!mois.length) return "";
  if (mois.length === 1) return noms[mois[0] - 1];
  const suivis = mois.every((m, i) => i === 0 || m === (mois[i - 1] % 12) + 1);
  if (suivis) return `${noms[mois[0] - 1]} à ${noms[mois[mois.length - 1] - 1]}`;
  return mois.map((m) => noms[m - 1]).join(" et ");
};

export { MONTHS };
