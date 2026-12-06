/**
 * Textes de l'écran « Sécheresse » : accord de « seul » et phrase de conclusion selon les pertes réelles.
 */

/** Cultures de référence au féminin (orge, avoine…), pour écrire « orge seule » et non « orge seul » */
const FEMININS = ["orge", "avoine", "féverole", "lentille", "vesce", "luzerne", "moutarde", "phacélie", "cameline", "betterave", "pomme de terre"];

/** « seul » ou « seule » selon le nom de la culture */
export function seul(nom: string): string {
  const n = nom.trim().toLowerCase();
  return FEMININS.some((f) => n === f || n.startsWith(`${f} `)) ? "seule" : "seul";
}

/** Perte en %, arrondie comme à l'écran (−46 %) : 100 − valeur de l'année / valeur en année normale */
export function pertePct(valeur: number, normale: number): number {
  return normale > 0 ? 100 - Math.round((valeur / normale) * 100) : 0;
}

/**
 * Conclusion d'une année sèche ou très sèche. « Les espèces qui tiennent mieux compensent les autres »
 * n'est écrit que si le mélange perd moins, en pourcentage, que la culture seule.
 */
export function phraseSecheresse(o: {
  annee: string;
  mixte: number;
  mono: number;
  normaleMixte: number;
  normaleMono: number;
  reference: string;
}): string {
  const ref = `${o.reference.toLowerCase()} ${seul(o.reference)}`;
  const perteMixte = pertePct(o.mixte, o.normaleMixte);
  const perteMono = pertePct(o.mono, o.normaleMono);
  const debut = `En ${o.annee.toLowerCase()}, la culture mixte garde ${o.mixte} contre ${o.mono} pour ${ref} (indice, base 100 = ${ref} en année normale)`;
  if (perteMixte < perteMono) return `${debut} : dans la simulation, les espèces qui tiennent mieux compensent en partie les autres.`;
  const autant = perteMixte === perteMono ? "autant" : "davantage";
  if (o.mixte > o.mono) {
    return `${debut}. Le mélange reste au-dessus grâce au rendement combiné, mais perd ${autant} en année sèche (−${perteMixte} % contre −${perteMono} %).`;
  }
  return `${debut} : en année sèche, le mélange perd ${autant} que ${ref} (−${perteMixte} % contre −${perteMono} %).`;
}
