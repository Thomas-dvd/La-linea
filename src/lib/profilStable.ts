/**
 * Profil de parcelle stable d'une visite à l'autre : les services de sol et de climat répondent parfois
 * partiellement, on garde en mémoire le profil le plus complet obtenu pour chaque parcelle.
 */
import type { ParcelProfile } from "../../Recommendation";
import { ecrireStockage } from "./stockage";

/**
 * Profil stable par parcelle.
 *
 * Le profil d'une parcelle vient de services publics gratuits (sol, climat, relief). Quand l'un ne répond
 * pas, Soildata prend une source de repli (NASA POWER, puis données de démonstration) et le gain affiché
 * change d'un chargement à l'autre. On garde donc, pour chaque parcelle, le meilleur profil déjà obtenu,
 * et on le réutilise : le même champ donne toujours la même réponse.
 */

const CLE = "terra:profil:v1";
const MAX_PARCELLES = 40;
/** Qualité d'un profil sans aucune source de repli : inutile de rappeler les services */
export const QUALITE_MAX = 3;

interface Entree {
  t: number;
  q: number;
  p: ParcelProfile;
}

type Meta = { sources?: Record<string, string | null>; errors?: Record<string, string> };

/** 3 = toutes les sources réelles ; on retire 1 par source de secours et 0,5 si le climat vient de NASA POWER */
export function qualiteProfil(p: ParcelProfile): number {
  const meta = (p as unknown as { metadata?: Meta }).metadata;
  const erreurs = Object.keys(meta?.errors ?? {}).length;
  const climat = meta?.sources?.climate ?? "";
  return QUALITE_MAX - erreurs - (/nasa/i.test(climat) ? 0.5 : 0);
}

/** True si le profil s'appuie au moins en partie sur des données de secours ou une source de repli */
export function profilApproche(p: ParcelProfile | null): boolean {
  return !!p && qualiteProfil(p) < QUALITE_MAX;
}

function lireTout(): Record<string, Entree> {
  try {
    const brut: unknown = JSON.parse(localStorage.getItem(CLE) ?? "{}");
    return brut && typeof brut === "object" && !Array.isArray(brut) ? (brut as Record<string, Entree>) : {};
  } catch {
    return {};
  }
}

function ecrireTout(tout: Record<string, Entree>) {
  const ids = Object.keys(tout)
    .filter((id) => entreeLisible(tout[id]))
    .sort((a, b) => tout[b].t - tout[a].t);
  const garde: Record<string, Entree> = {};
  for (const id of ids.slice(0, MAX_PARCELLES)) garde[id] = tout[id];
  const texte = JSON.stringify(garde);
  // si le quota reste dépassé, le profil reste en mémoire seulement
  ecrireStockage(CLE, texte);
}

/** Entrée mémorisée exploitable : un profil abîmé (stockage modifié, ancienne version) ferait planter le calcul */
function entreeLisible(e: unknown): e is Entree {
  if (!e || typeof e !== "object") return false;
  const { t, q, p } = e as Partial<Entree>;
  const objet = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
  return (
    typeof t === "number" &&
    typeof q === "number" &&
    Number.isFinite(q) &&
    objet(p) &&
    objet(p!.parcel) &&
    objet(p!.soil) &&
    objet(p!.climate) &&
    objet(p!.relief_and_environment)
  );
}

/** Le meilleur profil déjà obtenu pour cette parcelle, ou null */
export function profilMemorise(id: string): ParcelProfile | null {
  const e = lireTout()[id];
  return entreeLisible(e) ? e.p : null;
}

/**
 * Compare le profil qui vient d'être calculé au profil mémorisé et renvoie le meilleur des deux.
 * Le nouveau profil n'est mémorisé que s'il est au moins aussi bon : un chargement dégradé ne remplace
 * jamais un chargement complet.
 */
export function stabiliserProfil(id: string, frais: ParcelProfile): ParcelProfile {
  const tout = lireTout();
  const ancien = entreeLisible(tout[id]) ? tout[id] : undefined;
  const q = qualiteProfil(frais);
  if (ancien && ancien.q > q) return ancien.p;
  if (ancien && ancien.q === q) {
    // même qualité : on garde le premier, pour que le chiffre ne bouge pas
    tout[id] = { ...ancien, t: Date.now() };
    ecrireTout(tout);
    return ancien.p;
  }
  tout[id] = { t: Date.now(), q, p: frais };
  ecrireTout(tout);
  return frais;
}
