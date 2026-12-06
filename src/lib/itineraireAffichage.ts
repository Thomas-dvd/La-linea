/**
 * Libellés de semis d'une espèce de l'itinéraire technique (densité, dose, fenêtre, source),
 * partagés par la carte « Itinéraire technique » et le rapport PDF.
 */
import type { SeedingDensityItem } from "../../Recommendation";

export interface LibellesSemis {
  /** « 132–175 grains/m² », null si pas de référence sourcée. */
  densite: string | null;
  /** « 60–80 kg/ha, indicatif au PMG de référence de 45 g » ou « selon le PMG de votre lot ». */
  dose: string;
  fenetre: string;
  /** Origine de la référence en quelques mots (« Terres Inovia (féverole d'hiver) »). */
  sourceCourte: string;
  /** Texte complet de la source et des précautions de calcul. */
  source: string;
}

export const DOSE_SELON_PMG = "selon le PMG de votre lot";

/** Retire le « (PMG 45 g) » final déjà porté par le libellé de dose. */
const sansPmg = (kg: string) => kg.replace(/\s*\(PMG[^)]*\)\s*$/, "");

export function libellesSemis(d: SeedingDensityItem): LibellesSemis {
  const dose =
    d.kgPerHa && d.referencePmgG != null
      ? `${sansPmg(d.kgPerHa)}, indicatif au PMG de référence de ${d.referencePmgG} g`
      : DOSE_SELON_PMG;
  const [tete, ...reste] = d.seedSource.split(" : ");
  if (d.grainsPerM2 == null) {
    // Pas de référence : seul le conseil de calcul est utile à l'agriculteur
    const conseil = reste.join(" : ") || d.seedSource;
    return {
      densite: null,
      dose,
      fenetre: d.sowingWindow,
      sourceCourte: "pas de référence sourcée",
      source: conseil.charAt(0).toUpperCase() + conseil.slice(1),
    };
  }
  return { densite: d.grainsPerM2, dose, fenetre: d.sowingWindow, sourceCourte: tete, source: d.seedSource };
}
