/**
 * Formatage des nombres en français.
 *
 * `toLocaleString` affiche « -0 » pour une petite valeur négative arrondie à zéro (-0,3 € devient « -0 € »),
 * « ∞ » pour Infinity et « NaN » pour un calcul impossible. Ces aides évitent les trois.
 */

/** Arrondi à `d` décimales, sans zéro négatif ; null si la valeur n'est pas un nombre fini */
export function arrondi(n: number | null | undefined, d = 0): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** d;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
}

/** Nombre en français (« 1 234,5 ») ; `vide` si la valeur manque ou n'est pas finie */
export function nombreFr(n: number | null | undefined, d = 0, vide = "n.d.", minD = 0): string {
  const r = arrondi(n, d);
  return r == null ? vide : r.toLocaleString("fr-FR", { maximumFractionDigits: d, minimumFractionDigits: Math.min(minD, d) });
}

/** Signe affiché devant une valeur arrondie : « + » pour zéro, « − » seulement si l'arrondi reste négatif */
export function signeFr(n: number | null | undefined, d = 0): string {
  const r = arrondi(n, d);
  return r != null && r < 0 ? "−" : "+";
}
