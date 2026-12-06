/**
 * Lecture d'une valeur saisie à la main dans la fiche parcelle.
 * Vide ou illisible : on garde la valeur d'origine. Hors des bornes physiques (pH 50, argile 150 %,
 * pluie négative) : la valeur est ramenée dans les bornes, sinon le calcul des associations déraille.
 */
export function lireSaisie(raw: string, fallback: number | null, min = -Infinity, max = Infinity): number | null {
  const trimmed = raw.trim().replace(/\s/g, "");
  if (!trimmed) return fallback;
  const n = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
