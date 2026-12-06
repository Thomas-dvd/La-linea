/**
 * Lance un chargement en arrière-plan après un délai, quand `actif` est vrai : sert à précharger
 * un module lourd (documentation, générateur PDF) pendant un moment calme. Un échec est ignoré,
 * le module sera redemandé à son ouverture.
 */
import { useEffect, useRef } from "react";

export function useChargementDiffere(charger: () => Promise<unknown>, delaiMs: number, actif = true) {
  // Dernières valeurs gardées en ref : seul un changement de `actif` relance le délai.
  const chargerRef = useRef(charger);
  const delaiRef = useRef(delaiMs);
  useEffect(() => {
    chargerRef.current = charger;
    delaiRef.current = delaiMs;
  });
  useEffect(() => {
    if (!actif) return;
    const timer = window.setTimeout(() => void chargerRef.current().catch(() => {}), delaiRef.current);
    return () => window.clearTimeout(timer);
  }, [actif]);
}
