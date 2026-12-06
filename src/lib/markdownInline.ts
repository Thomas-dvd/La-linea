/**
 * Découpage du Markdown en ligne de la documentation : liens [texte](url), gras **...** et italique *...*.
 * Petit analyseur à une passe, sans expression régulière : chaque caractère est examiné un nombre borné
 * de fois (positions suivantes précalculées), le temps reste linéaire même sur une ligne mal formée.
 */

export type Morceau =
  | { type: "texte"; texte: string }
  | { type: "lien"; texte: string; url: string }
  | { type: "gras"; texte: string }
  | { type: "italique"; texte: string };

/** Pour chaque position p, indice du premier caractère retenu par `cherche` à partir de p (ou text.length). */
function prochains(text: string, cherche: (c: string) => boolean): Int32Array {
  const suivant = new Int32Array(text.length + 1);
  suivant[text.length] = text.length;
  for (let p = text.length - 1; p >= 0; p--) {
    suivant[p] = cherche(text[p]) ? p : suivant[p + 1];
  }
  return suivant;
}

/** Blanc au sens de \s des expressions régulières JavaScript (espaces insécables compris). */
const BLANC = /^\s$/;

/** Ajoute du texte brut, fusionné avec le morceau de texte précédent s'il y en a un. */
function ajouterTexte(out: Morceau[], texte: string): void {
  if (!texte) return;
  const dernier = out.at(-1);
  if (dernier?.type === "texte") dernier.texte += texte;
  else out.push({ type: "texte", texte });
}

/** Fin de l'adresse d'un lien commençant en `debut` (« http:// » ou « https:// » suivi d'au moins un caractère hors « ) » et blancs), ou -1. */
function finAdresse(text: string, debut: number, finUrl: Int32Array): number {
  const schema = text.startsWith("https://", debut) ? 8 : text.startsWith("http://", debut) ? 7 : 0;
  if (!schema) return -1;
  const fin = finUrl[debut + schema];
  return fin > debut + schema && text[fin] === ")" ? fin : -1;
}

/**
 * Liens [texte](http(s)://adresse) : texte sans « ] » ni retour à la ligne, adresse sans « ) » ni blanc.
 * Les liens passent d'abord : une étoile mal appariée autour d'un lien ne doit pas l'avaler dans un italique.
 */
function decouperLiens(text: string): Morceau[] {
  const out: Morceau[] = [];
  const crochet = prochains(text, (c) => c === "]" || c === "\n");
  const finUrl = prochains(text, (c) => c === ")" || BLANC.test(c));
  // Adresse déjà examinée pour un « ] » donné : plusieurs « [ » peuvent partager le même
  const adresses = new Map<number, number>();
  let dernier = 0;
  let i = 0;
  while (i < text.length) {
    const ferme = text[i] === "[" ? crochet[i + 1] : -1;
    if (ferme > i + 1 && text[ferme] === "]" && text[ferme + 1] === "(") {
      if (!adresses.has(ferme)) adresses.set(ferme, finAdresse(text, ferme + 2, finUrl));
      const fin = adresses.get(ferme) ?? -1;
      if (fin > 0) {
        ajouterTexte(out, text.slice(dernier, i));
        out.push({ type: "lien", texte: text.slice(i + 1, ferme), url: text.slice(ferme + 2, fin) });
        i = fin + 1;
        dernier = i;
        continue;
      }
    }
    i++;
  }
  ajouterTexte(out, text.slice(dernier));
  return out;
}

/**
 * Gras **...** puis italique *...* (contenu non vide, sans étoile ; sans retour à la ligne si `uneLigne`).
 * Avec `grasPermis` à faux, seul l'italique est reconnu.
 */
function decouperEmphase(text: string, grasPermis: boolean, uneLigne: boolean): Morceau[] {
  const out: Morceau[] = [];
  const etoile = prochains(text, (c) => c === "*");
  const ligne = uneLigne ? prochains(text, (c) => c === "\n") : null;
  // Contenu text[debut..fin) valide : non vide et, si demandé, sans retour à la ligne
  const valide = (debut: number, fin: number) => fin > debut && fin < text.length && (!ligne || ligne[debut] >= fin);
  let dernier = 0;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "*") {
      i = etoile[i];
      continue;
    }
    if (grasPermis && text[i + 1] === "*") {
      const fin = etoile[i + 2];
      if (valide(i + 2, fin) && text[fin + 1] === "*") {
        ajouterTexte(out, text.slice(dernier, i));
        out.push({ type: "gras", texte: text.slice(i + 2, fin) });
        i = fin + 2;
        dernier = i;
        continue;
      }
    }
    const fin = etoile[i + 1];
    if (valide(i + 1, fin)) {
      ajouterTexte(out, text.slice(dernier, i));
      out.push({ type: "italique", texte: text.slice(i + 1, fin) });
      i = fin + 1;
      dernier = i;
      continue;
    }
    i++;
  }
  ajouterTexte(out, text.slice(dernier));
  return out;
}

/** Ligne de documentation : liens, puis gras et italique dans le texte situé entre les liens. */
export function decouperInline(text: string): Morceau[] {
  return decouperLiens(text).flatMap((m) => (m.type === "texte" ? decouperEmphase(m.texte, true, true) : [m]));
}

/** Italique seul (texte d'un lien ou d'un passage en gras). */
export function decouperItalique(text: string): Morceau[] {
  return decouperEmphase(text, false, false);
}
