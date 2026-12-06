/**
 * Suit la largeur de l'écran : vrai sur téléphone (760 px ou moins), mis à jour quand la fenêtre change.
 */
import { useEffect, useState } from "react";

const REQUETE = "(max-width: 760px)";

export function useEcranEtroit(): boolean {
  const [ecranEtroit, setEcranEtroit] = useState(() => window.matchMedia?.(REQUETE).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(REQUETE);
    if (!mq) return;
    const suivre = () => setEcranEtroit(mq.matches);
    mq.addEventListener("change", suivre);
    return () => mq.removeEventListener("change", suivre);
  }, []);
  return ecranEtroit;
}
