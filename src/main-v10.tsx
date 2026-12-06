// Point d'entrée de la variante « v10 » de TERRA (même application, autre présentation).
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
import "./site2.css";
import "./v4.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App variant="v10" />
  </StrictMode>,
);
