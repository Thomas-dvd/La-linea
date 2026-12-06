/**
 * Lance un chargement en arrière-plan après un délai, quand `actif` est vrai : sert à précharger
 * un module lourd (documentation, générateur PDF) pendant un moment calme. Un échec est ignoré,
 * le module sera redemandé à son ouverture.
 */
import { useEffect } from "react";

export function useChargementDiffere(charger: () => Promise<unknown>, delaiMs: number, actif = true) {
  useEffect(() => {
    if (!actif) return;
    const timer = window.setTimeout(() => void charger().catch(() => {}), delaiMs);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actif]);
}
