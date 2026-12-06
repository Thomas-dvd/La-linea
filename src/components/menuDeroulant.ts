import { useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

/**
 * Menus déroulants de l'en-tête (parcelles sauvegardées, choix de l'association).
 *
 * Le CSS les ouvre au survol et quand le focus est à l'intérieur (`:focus-within`). Le survol n'existe pas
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

  const items = (racine: HTMLElement) =>
    Array.from(racine.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));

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
        const liste = items(e.currentTarget);
        const i = liste.indexOf(document.activeElement as HTMLElement);
        let cible: HTMLElement | undefined;
        if (e.key === "Escape") {
          e.preventDefault();
          fermer();
          return;
        }
        if (e.key === "ArrowDown") cible = liste[(i + 1) % liste.length];
        else if (e.key === "ArrowUp") cible = liste[i <= 0 ? liste.length - 1 : i - 1];
        else if (e.key === "Home") cible = liste[0];
        else if (e.key === "End") cible = liste[liste.length - 1];
        if (cible) {
          e.preventDefault();
          cible.focus();
        }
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
