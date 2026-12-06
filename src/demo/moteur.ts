/**
 * Moteur de lecture des démos : logique pure, sans React ni navigateur (testée par moteur.test.ts).
 *
 * Une démo est une suite d'étapes. Chaque étape lance une action (recherche, clic sur la parcelle, page),
 * attend que l'application soit prête (données reçues), puis reste affichée `duree` millisecondes pour que
 * le public ait le temps de lire. Si l'application tarde (API lente), l'étape continue après `delaiMax`.
 */

/** Pages de l'application que la démo peut ouvrir (mêmes identifiants que le menu de App.tsx) */
export type PageDemo = "info" | "reco" | "compare" | "synthese" | "climate" | "subsidies" | "fiche";

/** Ce que la démo lit de l'application pour savoir si une étape est prête */
export interface EtatApp {
  parcelle: boolean;
  profilPret: boolean;
  /** Source « sol » arrivée (ou abandonnée) : la page Informations n'affiche plus « Chargement » pour le sol */
  solPret: boolean;
  /** Noms des associations classées, null tant que le calcul n'est pas fait */
  associations: string[] | null;
  choisie: string | null;
  pdfEnCours: boolean;
}

export type ActionDemo =
  | { type: "intro" }
  | { type: "recherche"; texte: string }
  | { type: "parcelle"; lon: number; lat: number }
  | { type: "page"; page: PageDemo; defiler?: boolean }
  | { type: "choix"; rang: number; prefere?: string }
  | { type: "pdf" }
  | { type: "fin" };

export interface EtapeDemo {
  /** Légende en surimpression (courte : une ou deux lignes) */
  legende: string;
  action: ActionDemo;
  /** Temps d'affichage une fois l'étape prête (ms) */
  duree: number;
  /** Attente maximale de l'état prêt avant de continuer quand même (ms) */
  delaiMax?: number;
}

export interface ScenarioDemo {
  id: string;
  titre: string;
  /** Présentation de l'agriculteur, affichée sur l'écran d'ouverture */
  personnage: string;
  /** Coordonnées de repli de la commune si la recherche ne répond pas */
  commune: { nom: string; lon: number; lat: number };
  etapes: EtapeDemo[];
}

/** Attente par défaut avant de passer outre une API lente */
export const DELAI_MAX_DEFAUT = 15000;

/** L'étape est-elle prête, d'après l'état de l'application ? (l'action elle-même doit être terminée) */
export function etapePrete(action: ActionDemo, app: EtatApp): boolean {
  switch (action.type) {
    case "parcelle":
      return app.parcelle;
    case "page":
      if (action.page === "info") return app.profilPret && app.solPret;
      return app.profilPret && app.associations !== null;
    case "choix":
      return app.choisie !== null;
    case "pdf":
      return !app.pdfEnCours;
    default:
      return true;
  }
}

/**
 * Rang de l'association à retenir : la première dont le nom contient `prefere` (sans tenir compte de la
 * casse) parmi les quatre premières, sinon `rang`. Permet de choisir le mélange qui parle au public local.
 */
export function rangChoisi(action: { rang: number; prefere?: string }, noms: string[]): number {
  if (action.prefere) {
    const motif = action.prefere.toLowerCase();
    const i = noms.slice(0, 4).findIndex((n) => n.toLowerCase().includes(motif));
    if (i >= 0) return i;
  }
  return Math.min(action.rang, Math.max(0, noms.length - 1));
}

/** État de lecture : index de l'étape, instants clés (ms), pause */
export interface Lecture {
  index: number;
  /** Début de l'étape en cours */
  debut: number;
  /** Instant où l'étape est devenue prête (ou a dépassé son délai), null tant qu'on attend */
  pretDepuis: number | null;
  /** Début de la pause en cours, null si la lecture tourne */
  pauseDepuis: number | null;
  termine: boolean;
}

export function demarrer(maintenant: number): Lecture {
  return { index: 0, debut: maintenant, pretDepuis: null, pauseDepuis: null, termine: false };
}

/**
 * Fait avancer la lecture à l'instant `maintenant`. `pret` dit si l'étape en cours est prête.
 * Renvoie le même objet si rien ne change (utile pour éviter un rendu).
 */
export function avancer(scenario: ScenarioDemo, l: Lecture, maintenant: number, pret: boolean): Lecture {
  if (l.termine || l.pauseDepuis !== null) return l;
  const etape = scenario.etapes[l.index];
  if (!etape) return { ...l, termine: true };
  if (l.pretDepuis === null) {
    const delai = etape.delaiMax ?? DELAI_MAX_DEFAUT;
    if (pret || maintenant - l.debut >= delai) return { ...l, pretDepuis: maintenant };
    return l;
  }
  if (maintenant - l.pretDepuis < etape.duree) return l;
  return etapeSuivante(scenario, l, maintenant);
}

/** Passe à l'étape suivante (bouton « Passer » ou fin du temps d'affichage) */
export function etapeSuivante(scenario: ScenarioDemo, l: Lecture, maintenant: number): Lecture {
  const index = l.index + 1;
  if (index >= scenario.etapes.length) return { ...l, termine: true, pauseDepuis: null };
  return { index, debut: maintenant, pretDepuis: null, pauseDepuis: null, termine: false };
}

export function mettreEnPause(l: Lecture, maintenant: number): Lecture {
  return l.pauseDepuis !== null || l.termine ? l : { ...l, pauseDepuis: maintenant };
}

/** Reprise : le temps passé en pause ne compte ni dans l'attente ni dans l'affichage */
export function reprendre(l: Lecture, maintenant: number): Lecture {
  if (l.pauseDepuis === null) return l;
  const d = maintenant - l.pauseDepuis;
  return { ...l, debut: l.debut + d, pretDepuis: l.pretDepuis === null ? null : l.pretDepuis + d, pauseDepuis: null };
}

/** Avancement global entre 0 et 1 (barre de progression), au prorata de la durée d'affichage des étapes */
export function progression(scenario: ScenarioDemo, l: Lecture, maintenant: number): number {
  const total = dureeTotale(scenario);
  if (l.termine || total === 0) return 1;
  const avant = scenario.etapes.slice(0, l.index).reduce((s, e) => s + e.duree, 0);
  const etape = scenario.etapes[l.index];
  const t = l.pauseDepuis ?? maintenant;
  const dans = l.pretDepuis === null ? 0 : Math.min(etape.duree, Math.max(0, t - l.pretDepuis));
  return Math.min(1, (avant + dans) / total);
}

/** Durée de lecture sans attente réseau (ms) */
export function dureeTotale(scenario: ScenarioDemo): number {
  return scenario.etapes.reduce((s, e) => s + e.duree, 0);
}

/**
 * Numéro de démo d'après l'adresse : « /demo1 », « /terra/demo2/ »… (null hors démo).
 * `base` est le chemin de base de l'application (« / » en local, « /terra/ » sous Helix).
 */
export function routeDemo(chemin: string, base = "/"): string | null {
  let c = chemin;
  if (base !== "/" && c.startsWith(base.replace(/\/$/, ""))) c = c.slice(base.replace(/\/$/, "").length);
  // TERRA est aussi servi sous /terra/ sur son propre domaine (réécriture vercel.json)
  c = c.replace(/^\/terra(?=\/)/, "");
  const m = c.match(/^\/demo(\d)\/?$/);
  return m ? `demo${m[1]}` : null;
}
