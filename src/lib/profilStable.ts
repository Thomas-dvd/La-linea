import type { ParcelProfile } from "../../Recommendation";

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

/** Libère de la place en retirant la moitié la plus ancienne du cache réseau (clés « terra:cache: ») */
function purgerCacheReseau() {
  try {
    const cles = Object.keys(localStorage).filter((k) => k.startsWith("terra:cache:"));
    const datees = cles.map((k) => {
      let t = 0;
      try {
        const v: unknown = JSON.parse(localStorage.getItem(k) ?? "null");
        const o = v as { t?: number; at?: number; ts?: number; exp?: number; expires?: number } | null;
        t = Number(o?.t ?? o?.at ?? o?.ts ?? o?.exp ?? o?.expires ?? 0) || 0;
      } catch {
        /* entrée illisible : la retirer en premier */
      }
      return { k, t };
    });
    datees.sort((a, b) => a.t - b.t);
    for (const { k } of datees.slice(0, Math.ceil(datees.length / 2))) localStorage.removeItem(k);
  } catch {
    /* stockage indisponible */
  }
}

function ecrireTout(tout: Record<string, Entree>) {
  const ids = Object.keys(tout).sort((a, b) => tout[b].t - tout[a].t);
  const garde: Record<string, Entree> = {};
  for (const id of ids.slice(0, MAX_PARCELLES)) garde[id] = tout[id];
  const texte = JSON.stringify(garde);
  try {
    localStorage.setItem(CLE, texte);
  } catch {
    purgerCacheReseau();
    try {
      localStorage.setItem(CLE, texte);
    } catch {
      /* quota toujours dépassé : le profil reste en mémoire seulement */
    }
  }
}

/** Le meilleur profil déjà obtenu pour cette parcelle, ou null */
export function profilMemorise(id: string): ParcelProfile | null {
  const e = lireTout()[id];
  return e?.p ?? null;
}

/**
 * Compare le profil qui vient d'être calculé au profil mémorisé et renvoie le meilleur des deux.
 * Le nouveau profil n'est mémorisé que s'il est au moins aussi bon : un chargement dégradé ne remplace
 * jamais un chargement complet.
 */
export function stabiliserProfil(id: string, frais: ParcelProfile): ParcelProfile {
  const tout = lireTout();
  const ancien = tout[id];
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
