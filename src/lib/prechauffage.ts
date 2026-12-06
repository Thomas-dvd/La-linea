/**
 * Préchauffage des connexions vers les services interrogés au clic sur une parcelle (sol, climat, commune).
 *
 * Dès qu'un lieu est choisi, le navigateur ouvre la connexion (DNS, TCP, TLS) pendant que la carte se
 * déplace : la première requête du clic n'a plus à l'attendre. Chrome ferme une connexion préouverte
 * inutilisée au bout d'une dizaine de secondes, d'où le renouvellement à chaque recherche.
 */
const ORIGINES = ["https://rest.isric.org", "https://archive-api.open-meteo.com", "https://geo.api.gouv.fr"];
const DELAI_MIN_MS = 5000;
let dernier = 0;

export function prechaufferConnexions(): void {
  if (typeof document === "undefined") return;
  const maintenant = Date.now();
  if (maintenant - dernier < DELAI_MIN_MS) return;
  dernier = maintenant;
  for (const ancien of document.head.querySelectorAll("link[data-prechauffage]")) ancien.remove();
  for (const origine of ORIGINES) {
    const lien = document.createElement("link");
    lien.rel = "preconnect";
    lien.href = origine;
    // Requêtes fetch en mode CORS sans cookie : même groupe de connexions que « anonymous »
    lien.crossOrigin = "anonymous";
    lien.dataset.prechauffage = "";
    document.head.appendChild(lien);
  }
}
