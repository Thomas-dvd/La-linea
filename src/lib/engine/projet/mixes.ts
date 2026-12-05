import { ASSOCIATIONS, type Association } from "../associations";
import { CROP_BY_ID } from "../crops";

/**
 * Composition agronomique des cultures associées de plein champ, pour les simuler espèce par espèce.
 *
 * `ry` est le rendement relatif de chaque espèce dans le mélange par rapport à sa culture pure
 * (sa part du LER). Pour blé + pois, blé dur + pois, orge + pois et triticale + féverole, les valeurs
 * sont celles du référentiel économique (`crops.ts`, Bedoussac et al. 2015, Pelzer et al. 2012).
 * Pour les autres, le LER moyen publié est réparti entre les espèces selon leur part de semis
 * habituelle : c'est une estimation, signalée comme telle dans l'interface.
 *
 * `cropId: null` : espèce non récoltée ou non valorisée en grain (compagne gélive, vesce fourragère).
 */
export interface MixMember {
  name: string;
  cropId: string | null;
  ry: number;
}

export interface MixSpec {
  id: string;
  members: MixMember[];
  /** Les parts du LER sont-elles issues d'essais publiés (true) ou réparties par estimation (false) ? */
  measuredShares: boolean;
  /** Prairie ou fourrage pluriannuel : reste en place plusieurs campagnes */
  perennialYears?: number;
  /** Économie d'azote minéral permise par la légumineuse associée (kg N/ha) */
  nSavingKg: number;
}

export const MIX_SPECS: MixSpec[] = [
  { id: "ble_pois", measuredShares: true, nSavingKg: 50, members: [{ name: "Blé tendre", cropId: "ble_tendre", ry: 0.72 }, { name: "Pois d'hiver", cropId: "pois", ry: 0.5 }] },
  { id: "ble_dur_pois", measuredShares: true, nSavingKg: 50, members: [{ name: "Blé dur", cropId: "ble_dur", ry: 0.75 }, { name: "Pois d'hiver", cropId: "pois", ry: 0.45 }] },
  { id: "orge_pois", measuredShares: true, nSavingKg: 40, members: [{ name: "Orge de printemps", cropId: "orge_printemps", ry: 0.65 }, { name: "Pois de printemps", cropId: "pois", ry: 0.6 }] },
  { id: "triticale_feverole", measuredShares: true, nSavingKg: 40, members: [{ name: "Triticale", cropId: "triticale", ry: 0.7 }, { name: "Féverole", cropId: "feverole", ry: 0.5 }] },
  { id: "colza_compagnes", measuredShares: false, nSavingKg: 30, members: [{ name: "Colza", cropId: "colza", ry: 1.0 }, { name: "Légumineuses gélives", cropId: null, ry: 0 }] },
  { id: "mais_soja", measuredShares: false, nSavingKg: 20, members: [{ name: "Maïs", cropId: "mais_grain", ry: 0.65 }, { name: "Soja", cropId: "soja", ry: 0.5 }] },
  { id: "ble_feverole", measuredShares: false, nSavingKg: 50, members: [{ name: "Blé tendre", cropId: "ble_tendre", ry: 0.72 }, { name: "Féverole d'hiver", cropId: "feverole", ry: 0.52 }] },
  { id: "ble_dur_pois_chiche", measuredShares: false, nSavingKg: 40, members: [{ name: "Blé dur", cropId: "ble_dur", ry: 0.75 }, { name: "Pois chiche", cropId: "pois_chiche", ry: 0.48 }] },
  { id: "ble_lentille", measuredShares: false, nSavingKg: 40, members: [{ name: "Blé tendre", cropId: "ble_tendre", ry: 0.7 }, { name: "Lentille", cropId: "lentille", ry: 0.51 }] },
  { id: "epeautre_lentille", measuredShares: false, nSavingKg: 30, members: [{ name: "Épeautre", cropId: "epeautre", ry: 0.72 }, { name: "Lentille", cropId: "lentille", ry: 0.5 }] },
  { id: "seigle_pois", measuredShares: false, nSavingKg: 40, members: [{ name: "Seigle", cropId: "seigle", ry: 0.72 }, { name: "Pois d'hiver", cropId: "pois", ry: 0.5 }] },
  { id: "seigle_vesce", measuredShares: false, nSavingKg: 40, members: [{ name: "Seigle", cropId: "seigle", ry: 0.75 }, { name: "Vesce", cropId: null, ry: 0 }] },
  { id: "avoine_vesce", measuredShares: false, nSavingKg: 40, members: [{ name: "Avoine", cropId: "avoine", ry: 0.75 }, { name: "Vesce", cropId: null, ry: 0 }] },
  { id: "avoine_lupin", measuredShares: false, nSavingKg: 40, members: [{ name: "Avoine", cropId: "avoine", ry: 0.65 }, { name: "Lupin blanc", cropId: "lupin", ry: 0.57 }] },
  { id: "tournesol_soja", measuredShares: false, nSavingKg: 20, members: [{ name: "Tournesol", cropId: "tournesol", ry: 0.62 }, { name: "Soja", cropId: "soja", ry: 0.56 }] },
  { id: "sorgho_soja", measuredShares: false, nSavingKg: 20, members: [{ name: "Sorgho", cropId: "sorgho", ry: 0.65 }, { name: "Soja", cropId: "soja", ry: 0.55 }] },
  { id: "luzerne_dactyle", measuredShares: false, nSavingKg: 0, perennialYears: 3, members: [{ name: "Luzerne", cropId: "luzerne", ry: 0.8 }, { name: "Dactyle", cropId: "prairie_temporaire", ry: 0.47 }] },
  // La prairie temporaire du référentiel est déjà un mélange graminée + trèfle : pas de LER ajouté
  { id: "ray_grass_trefle_violet", measuredShares: false, nSavingKg: 0, perennialYears: 4, members: [{ name: "Ray-grass + trèfle violet", cropId: "prairie_temporaire", ry: 1.0 }] },
];

export const MIX_BY_ID: Record<string, MixSpec> = Object.fromEntries(MIX_SPECS.map((m) => [m.id, m]));

export function associationOf(id: string): Association | undefined {
  return ASSOCIATIONS.find((a) => a.id === id);
}

/** Cultures pérennes : restent en place plusieurs campagnes sans pénalité de rotation. */
export const PERENNIAL_CROPS: Record<string, number> = { luzerne: 3, prairie_temporaire: 4 };

/** Vérifie que chaque espèce simulée existe bien dans le référentiel des cultures. */
export function mixCropIds(m: MixSpec): string[] {
  return m.members.map((x) => x.cropId).filter((id): id is string => !!id && !!CROP_BY_ID[id]);
}

/**
 * Aptitude d'un mélange à partir des aptitudes de ses espèces (méthode de Thomas, `Recommendation/matcher.ts`) :
 * 0,65 × moyenne + 0,35 × espèce la plus faible, plafonnée juste au-dessus du maillon faible
 * quand une espèce est inadaptée (≤ 42/100). Un mélange ne vaut pas mieux que son espèce la moins adaptée.
 */
export function mixSuitability(memberScores: number[]): number {
  if (!memberScores.length) return 0;
  const mean = memberScores.reduce((a, b) => a + b, 0) / memberScores.length;
  const min = Math.min(...memberScores);
  let s = 0.65 * mean + 0.35 * min;
  if (min <= 42) s = Math.min(s, min + 8);
  return Math.round(Math.max(0, Math.min(100, s)));
}
