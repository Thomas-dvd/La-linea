// Point d'entrée de la page principale de TERRA.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource/open-sauce-sans/400.css";
import "@fontsource/open-sauce-sans/500.css";
import "@fontsource/open-sauce-sans/600.css";
import "@fontsource/open-sauce-sans/700.css";
import "./styles.css";
import "./theme.css";
import "./shell.css";

// Après une mise en ligne, un onglet resté ouvert réclame d'anciens fichiers (PDF, carte, documentation)
// qui n'existent plus : on recharge une seule fois la page pour récupérer la nouvelle version.
// La marque en session évite une boucle de rechargements si le fichier manque vraiment.
const MARQUE_RECHARGEMENT = "terra-rechargement-version";
window.addEventListener("vite:preloadError", (evenement) => {
  if (sessionStorage.getItem(MARQUE_RECHARGEMENT)) return;
  sessionStorage.setItem(MARQUE_RECHARGEMENT, "1");
  evenement.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () => {
  // Chargement réussi : la prochaine mise en ligne pourra de nouveau déclencher un rechargement
  window.setTimeout(() => sessionStorage.removeItem(MARQUE_RECHARGEMENT), 10_000);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
