/**
 * Passage animé de la carte en plein écran et retour à son emplacement dans la page :
 * la carte est détachée, animée de son cadre jusqu'à tout l'écran, puis recadrée.
 */
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type * as maplibregl from "maplibre-gl";

/** Position et taille d'un élément à l'écran, au format du style de la carte détachée. */
function cadreDe(el: HTMLElement): CSSProperties {
  const rect = el.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height, borderRadius: 20 };
}

export function useCarteAgrandie(mapRef: RefObject<maplibregl.Map | null>, recadrer: () => void) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDetached, setIsDetached] = useState(false);
  const [slotHeight, setSlotHeight] = useState<number | null>(null);
  const [cardStyle, setCardStyle] = useState<CSSProperties | undefined>(undefined);

  /** Annule l'animation en cours (minuterie et images d'animation). */
  const clearAnim = () => {
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  /** Détache la carte à sa place actuelle, puis l'anime jusqu'à tout l'écran. */
  const expandMap = () => {
    const el = cardRef.current;
    if (!el) return;
    clearAnim();

    setSlotHeight(el.getBoundingClientRect().height);
    setIsDetached(true);
    setIsExpanded(true);
    setCardStyle({ ...cadreDe(el), transition: "none" });

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        setCardStyle({ top: 0, left: 0, width: "100vw", height: "100vh", borderRadius: 0 });
        animTimerRef.current = window.setTimeout(() => {
          mapRef.current?.resize();
          recadrer();
        }, 350);
      });
    });
  };

  /** Ramène la carte à son emplacement, puis la rattache à la page. */
  const collapseMap = () => {
    const slot = slotRef.current;
    clearAnim();
    setIsExpanded(false);

    if (!slot) {
      setIsDetached(false);
      setSlotHeight(null);
      setCardStyle(undefined);
      return;
    }

    setCardStyle(cadreDe(slot));

    animTimerRef.current = window.setTimeout(() => {
      setIsDetached(false);
      setSlotHeight(null);
      setCardStyle(undefined);
      window.requestAnimationFrame(() => {
        mapRef.current?.resize();
        recadrer();
      });
    }, 350);
  };

  const toggleExpand = () => {
    if (isExpanded) {
      collapseMap();
    } else {
      expandMap();
    }
  };

  // Dernière version de collapseMap, lue par l'écouteur Échap sans relancer l'effet
  const collapseRef = useRef(collapseMap);
  useEffect(() => {
    collapseRef.current = collapseMap;
  });

  // En plein écran : page bloquée et touche Échap pour revenir
  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") collapseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isExpanded]);

  useEffect(() => clearAnim, []);

  return { slotRef, cardRef, isExpanded, isDetached, slotHeight, cardStyle, toggleExpand };
}
