/**
 * Ramène la vue en haut à chaque changement d'écran (page, parcelle, association, onglet).
 * Sur téléphone c'est la fenêtre qui défile ; sur ordinateur, la colonne de contenu (.left-content).
 * Sans animation si l'utilisateur a demandé moins de mouvement.
 */
import { useEffect, useRef } from "react";

/** Conteneurs qui défilent eux-mêmes selon la mise en page */
const CONTENEURS = [".left-content", ".s2-page"];

export function remonterEnHaut(win: Window = window): void {
  const calme = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const behavior: ScrollBehavior = calme ? "auto" : "smooth";
  if (win.scrollY > 0) win.scrollTo({ top: 0, behavior });
  for (const sel of CONTENEURS) {
    win.document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior });
    });
  }
}

/** Remonte en haut quand l'une des clés change (pas au premier rendu) */
export function useRetourEnHaut(cles: readonly unknown[]): void {
  const premier = useRef(true);
  useEffect(() => {
    if (premier.current) {
      premier.current = false;
      return;
    }
    remonterEnHaut();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, cles);
}
