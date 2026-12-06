/**
 * Étape du parcours V5 à V10 (verdict, champ, duel, fiche, saison) et animation « avant / après »
 * de l'étape Sur mon champ. Un nouveau champ repart du verdict, sauf ouverture d'un champ suivi
 * (`garderEtape`), qui va directement à sa saison.
 */
import { useEffect, useRef, useState } from "react";
import type { EtapeParcours } from "../components/Parcours";

export function useEtapeParcours(parcelle: unknown) {
  const [etape, setEtape] = useState<EtapeParcours>("verdict");
  const [apres, setApres] = useState(true);
  const timer = useRef<number | null>(null);
  const garderEtape = useRef(false);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  // Sur mon champ : on montre d'abord le champ tel qu'il est, puis le mélange pousse
  const allerEtape = (e: EtapeParcours) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (e === "champ") {
      setApres(false);
      timer.current = window.setTimeout(() => setApres(true), 1400);
    } else setApres(true);
    setEtape(e);
  };
  // Choix manuel avant / après : l'animation en cours s'arrête
  const choisirApres = (v: boolean) => {
    if (timer.current) window.clearTimeout(timer.current);
    setApres(v);
  };
  useEffect(() => {
    if (garderEtape.current) {
      garderEtape.current = false;
      return;
    }
    setEtape("verdict");
  }, [parcelle]);
  return { etape, setEtape, apres, allerEtape, choisirApres, garderEtape };
}
