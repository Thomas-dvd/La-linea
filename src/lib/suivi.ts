import { buildTechnicalItinerary, PLANTS, type AssociationRecommendation, type ParcelProfile } from "../../Recommendation";
import type { SavedParcel } from "../components/SavedParcelsCard";
import { ficheAssociation, MONTHS } from "./implantation";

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
}

const KEY = "terra:suivi:v1";

export function chargerSuivis(): Record<string, Suivi> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Suivi>;
  } catch {
    return {};
  }
}

export function enregistrerSuivis(s: Record<string, Suivi>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage plein ou désactivé : le suivi reste en mémoire */
  }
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

/** Les étapes de la saison, dans l'ordre, calées sur le calendrier de l'association. */
export function etapesSaison(assoc: AssociationRecommendation, parcelHa: number, profile: ParcelProfile | null): EtapeSaison[] {
  const fiche = ficheAssociation(assoc, parcelHa);
  const itin = buildTechnicalItinerary(assoc, profile);
  const semis = fiche.fenetreSemis.length ? fiche.fenetreSemis : [9, 10];
  const recolte = fiche.fenetreRecolte.length ? fiche.fenetreRecolte : [7];
  const s0 = semis[0];
  const automne = s0 >= 8 && s0 <= 11;
  const fixatrices = assoc.species.filter((s) => PLANT_BY_ID.get(s.id)?.nitrogen_fixer).map((s) => s.common_name);
  const semences = fiche.rows
    .filter((r) => r.quantite !== "—")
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
  const off = (m: number) => (m - debut + 12) % 12;
  const cur = off(moisCourant);
  const semis = etapes.find((e) => e.id === "semis");
  const rienFait = !etapes.some((e) => faites[e.id]);
  const finSemis = semis ? Math.max(...semis.mois.map(off)) : 0;
  const campagneSuivante = rienFait && cur > finSemis;
  let premiere = true;
  return etapes.map((e) => {
    if (faites[e.id]) return "faite";
    const start = Math.min(...e.mois.map(off));
    const end = Math.max(...e.mois.map(off));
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
