/**
 * Accueil plein écran affiché une fois par session : une fois fermé, la session s'en souvient
 * (stockage de session, ignoré en navigation privée).
 */
import { useEffect, useState } from "react";

const CLE_ACCUEIL = "terra:onboarding-done:v1";

export function useAccueil() {
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return !sessionStorage.getItem(CLE_ACCUEIL);
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (!showOnboarding) {
      try {
        sessionStorage.setItem(CLE_ACCUEIL, "1");
      } catch {
        /* navigation privée : on ignore */
      }
    }
  }, [showOnboarding]);
  return [showOnboarding, setShowOnboarding] as const;
}
