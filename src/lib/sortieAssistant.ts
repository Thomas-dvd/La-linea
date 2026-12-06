/**
 * Décodage de la réponse de l'assistant. Le service /api/copilot encode `&`, `<` et `>` en entités HTML
 * (voir encoderSortie dans api/copilot.ts) ; on les décode ici, puis le texte est affiché comme du texte
 * par React, jamais interprété comme du HTML.
 */
export function decoderSortie(texte: string): string {
  return texte.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
