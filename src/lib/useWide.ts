import { useEffect, useState } from "react";

/** Vrai au-delà de la largeur mobile (panneau latéral affiché à côté de la carte). */
export function useWide(q = "(min-width: 761px)") {
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return wide;
}
