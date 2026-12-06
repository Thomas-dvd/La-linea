/**
 * Entretien du stockage du navigateur.
 *
 * Le cache réseau (clés « terra:cache: », format { t, v }) n'est jamais vidé par Soildata : il finit par
 * remplir le quota, et alors les parcelles sauvegardées et les suivis ne s'enregistrent plus.
 * Ces fonctions le gardent sous un budget et libèrent de la place quand une écriture échoue.
 */

const PREFIXE_CACHE = "terra:cache:";
const TRENTE_JOURS = 30 * 24 * 60 * 60 * 1000;
/** Budget du cache réseau, en caractères (le quota courant est d'environ 5 millions) */
const BUDGET_CACHE = 3_000_000;

interface EntreeCache {
  k: string;
  t: number;
  taille: number;
}

function entreesCache(): EntreeCache[] {
  const out: EntreeCache[] = [];
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(PREFIXE_CACHE)) continue;
    const brut = localStorage.getItem(k) ?? "";
    let t = 0;
    try {
      t = Number((JSON.parse(brut) as { t?: number } | null)?.t) || 0;
    } catch {
      /* entrée illisible : t = 0, elle part en premier */
    }
    out.push({ k, t, taille: k.length + brut.length });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Retire la part la plus ancienne du cache réseau (la moitié par défaut) */
export function purgerCacheReseau(part = 0.5) {
  try {
    const entrees = entreesCache();
    for (const { k } of entrees.slice(0, Math.ceil(entrees.length * part))) localStorage.removeItem(k);
  } catch {
    /* stockage indisponible */
  }
}

/** Au démarrage : retire les entrées de plus de 30 jours, puis les plus anciennes jusqu'au budget */
export function entretenirCache(maintenant = Date.now()) {
  try {
    let total = 0;
    const gardees: EntreeCache[] = [];
    for (const e of entreesCache()) {
      if (maintenant - e.t > TRENTE_JOURS) localStorage.removeItem(e.k);
      else {
        gardees.push(e);
        total += e.taille;
      }
    }
    for (const e of gardees) {
      if (total <= BUDGET_CACHE) break;
      localStorage.removeItem(e.k);
      total -= e.taille;
    }
  } catch {
    /* stockage indisponible */
  }
}

/** Écrit une valeur ; si le stockage est plein, libère le cache réseau et réessaie une fois */
export function ecrireStockage(cle: string, valeur: string): boolean {
  try {
    localStorage.setItem(cle, valeur);
    return true;
  } catch {
    purgerCacheReseau();
    try {
      localStorage.setItem(cle, valeur);
      return true;
    } catch {
      return false;
    }
  }
}

/** Retire une réponse mise en cache (par exemple une réponse d'API invalide) */
export function oublierReponse(url: string) {
  try {
    localStorage.removeItem(PREFIXE_CACHE + url);
  } catch {
    /* stockage indisponible */
  }
}
