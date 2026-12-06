/**
 * Lecture des parcelles sauvegardées dans le navigateur, robuste aux données abîmées.
 */
import type { SavedParcel } from "../components/SavedParcelsCard";

export const CLE_PARCELLES_SAUVEES = "terra:saved-parcels:v1";

function estParcelleLisible(p: unknown): p is SavedParcel {
  if (!p || typeof p !== "object") return false;
  const s = p as Partial<SavedParcel>;
  const g = s.feature?.geometry as { type?: unknown; coordinates?: unknown } | undefined;
  return (
    typeof s.id === "string" &&
    typeof s.label === "string" &&
    typeof s.surfaceHa === "number" &&
    Number.isFinite(s.surfaceHa) &&
    typeof s.lon === "number" &&
    Number.isFinite(s.lon) &&
    typeof s.lat === "number" &&
    Number.isFinite(s.lat) &&
    !!g &&
    (g.type === "Polygon" || g.type === "MultiPolygon") &&
    Array.isArray(g.coordinates) &&
    !!s.feature?.properties &&
    typeof s.feature.properties === "object"
  );
}

/**
 * Lit la liste des parcelles sauvegardées depuis le texte stocké.
 * Données d'une ancienne version, modifiées à la main ou tronquées : on ne garde que les entrées
 * complètes (une surface manquante faisait planter l'en-tête sur `toFixed`), sans doublon d'identifiant.
 */
export function lireParcellesSauvees(brut: string | null): SavedParcel[] {
  let data: unknown;
  try {
    data = brut ? JSON.parse(brut) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const vus = new Set<string>();
  return data.filter((p): p is SavedParcel => {
    if (!estParcelleLisible(p) || vus.has(p.id)) return false;
    vus.add(p.id);
    return true;
  });
}

export function chargerParcellesSauvees(): SavedParcel[] {
  try {
    return lireParcellesSauvees(localStorage.getItem(CLE_PARCELLES_SAUVEES));
  } catch {
    return [];
  }
}
