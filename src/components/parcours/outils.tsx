/**
 * Outils d'affichage partagés par le parcours et ses étapes : nombres et euros à la française,
 * compteur animé.
 */
import { useEffect, useRef, useState } from "react";
import { nombreFr } from "../../lib/format";

export const nf = (n: number, d = 0) => nombreFr(n, d, "0");
export const signe = (n: number) => (n >= 0 ? "+" : "−");
export const euros = (n: number) => {
  const r = Math.round(n);
  return `${signe(r)}${nf(Math.abs(r))} €`;
};

/** Chiffre qui défile jusqu'à sa nouvelle valeur (et s'affiche tout de suite si l'utilisateur préfère moins d'animation) */
export function Compteur({ valeur, suffixe = "", decimales = 0 }: Readonly<{ valeur: number; suffixe?: string; decimales?: number }>) {
  const [affiche, setAffiche] = useState(valeur);
  const depart = useRef(valeur);
  useEffect(() => {
    const calme = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // une valeur non numérique ne doit pas bloquer le compteur pour la suite
    if (!Number.isFinite(valeur)) return;
    const de = Number.isFinite(depart.current) ? depart.current : valeur;
    if (calme || de === valeur) {
      depart.current = valeur;
      setAffiche(valeur);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      const v = de + (valeur - de) * (1 - (1 - p) ** 3);
      depart.current = v;
      setAffiche(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [valeur]);
  return (
    <>
      {nf(affiche, decimales)}
      {suffixe}
    </>
  );
}

