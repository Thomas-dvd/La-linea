import { useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

/*
 * Menus déroulants de l'interface : navigation au clavier commune (flèches, Début, Fin) et menu des
 * parcelles sauvegardées. Le menu d'association de l'en-tête (MenuAssociation) réutilise la navigation.
 */

/** Entrées actives d'un menu, dans l'ordre du document */
export function itemsDuMenu(racine: HTMLElement): HTMLElement[] {
  return Array.from(racine.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));
}

/**
 * Entrée à atteindre au clavier dans un menu de `n` entrées, depuis l'entrée `i` (-1 : le focus est sur
 * le bouton qui ouvre le menu). Flèches en boucle, Début et Fin ; null pour une autre touche ou un menu vide.
 */
export function indexClavier(touche: string, i: number, n: number): number | null {
  if (n <= 0) return null;
  if (touche === "ArrowDown") return (i + 1) % n;
  if (touche === "ArrowUp") return i <= 0 ? n - 1 : i - 1;
  if (touche === "Home") return 0;
  if (touche === "End") return n - 1;
  return null;
}

/** Déplace le focus dans la liste selon la touche pressée (et empêche alors le défilement de la page) */
export function deplacerFocus(e: { key: string; preventDefault: () => void }, liste: HTMLElement[]) {
  const j = indexClavier(e.key, liste.indexOf(document.activeElement as HTMLElement), liste.length);
  if (j == null) return;
  e.preventDefault();
  liste[j].focus();
}

/**
 * Menu déroulant des parcelles sauvegardées (barre latérale).
 *
 * Le CSS l'ouvre au survol et quand le focus est à l'intérieur (`:focus-within`). Le survol n'existe pas
 * au doigt, et Safari ne donne pas le focus à un bouton touché : ces aides donnent le focus au bouton au
 * clic (le menu s'ouvre aussi au toucher), gèrent les flèches, Début/Fin et Échap au clavier, et
 * suivent l'ouverture pour `aria-expanded`. Échap ou un choix rend le focus au bouton et masque le menu
 * (`data-ferme`) jusqu'au prochain clic, flèche ou départ de la souris.
 */
export function useMenuDeroulant() {
  const [ouvert, setOuvert] = useState(false);
  const [ferme, setFermeEtat] = useState(false);
  // copie synchrone : le focus rendu au bouton déclenche onFocus avant le nouveau rendu
  const fermeRef = useRef(false);
  const setFerme = (v: boolean) => {
    fermeRef.current = v;
    setFermeEtat(v);
  };
  const racineRef = useRef<HTMLElement | null>(null);

  return {
    ouvert,
    /** À poser sur l'élément qui contient le bouton et le menu */
    conteneur: {
      ref: (el: HTMLElement | null) => {
        racineRef.current = el;
      },
      "data-ferme": ferme ? "" : undefined,
      onFocus: () => {
        if (!fermeRef.current) setOuvert(true);
      },
      onBlur: (e: FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOuvert(false);
          setFerme(false);
        }
      },
      onMouseLeave: () => {
        if (ferme) setFerme(false);
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (fermeRef.current && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          // rouvrir au clavier depuis le bouton : le menu doit être visible avant d'y déplacer le focus
          flushSync(() => {
            setFerme(false);
            setOuvert(true);
          });
        }
        if (e.key === "Escape") {
          e.preventDefault();
          fermer();
          return;
        }
        deplacerFocus(e, itemsDuMenu(e.currentTarget));
      },
    },
    /** Au clic sur le bouton : lui donner le focus pour que le menu s'ouvre aussi au toucher */
    ouvrirAuClic: (e: { currentTarget: HTMLElement }) => {
      setFerme(false);
      setOuvert(true);
      e.currentTarget.focus();
    },
    fermer,
  };

  /** Referme le menu et rend le focus au bouton qui l'ouvre (le focus ne se perd pas sur la page) */
  function fermer() {
    setFerme(true);
    setOuvert(false);
    const bouton = racineRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    if (bouton) bouton.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  }
}
