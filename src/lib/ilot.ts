/**
 * Îlot de parcelles : quand plusieurs parcelles sont sélectionnées ensemble, elles sont étudiées
 * comme un seul champ (un seul profil, une seule recommandation).
 */
import type { RpgFeature } from "./data/rpg";
import type { ParcelGeometry } from "./types";
import { surfaceParcelleHa } from "./geo";

/**
 * Réunit les parcelles sélectionnées en une seule entité (MultiPolygon) : surface additionnée,
 * identifiants joints par « + ». La culture déclarée retenue est celle de la première parcelle.
 * Renvoie null sans parcelle, et la parcelle elle-même quand il n'y en a qu'une.
 */
export function combinerParcelles(parcels: RpgFeature[]): RpgFeature | null {
  if (parcels.length === 0) return null;
  if (parcels.length === 1) return parcels[0];

  const coords: GeoJSON.Polygon["coordinates"][] = [];
  let totalHa = 0;
  for (const p of parcels) {
    totalHa += surfaceParcelleHa(p);
    if (p.geometry.type === "Polygon") coords.push(p.geometry.coordinates);
    else coords.push(...p.geometry.coordinates);
  }

  const geometry: ParcelGeometry = { type: "MultiPolygon", coordinates: coords };

  return {
    type: "Feature",
    geometry,
    properties: {
      id_parcel: parcels.map((p) => p.properties.id_parcel).join("+"),
      surf_parc: Math.round(totalHa * 100) / 100,
      code_cultu: parcels[0].properties.code_cultu,
      code_group: parcels[0].properties.code_group,
      source: `Îlot de ${parcels.length} parcelles`,
    },
  };
}
