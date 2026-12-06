// Lecteur du pitch TERRA : flèches, espace, clic ou balayage pour avancer, F pour le plein écran.
// Script externe : la CSP du site interdit les scripts dans la page.
(function () {
  "use strict";
  const SEUIL_BALAYAGE = 40; // px horizontaux minimum pour compter un balayage
  const slides = Array.from(document.querySelectorAll(".slide"));
  const scene = document.querySelector(".scene");
  const compteur = document.querySelector(".compteur");
  let courante = 0;

  function afficher(n) {
    courante = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach((s, k) => s.classList.toggle("active", k === courante));
    compteur.textContent = `${courante + 1} / ${slides.length}`;
    const ancre = `#${courante + 1}`;
    if (location.hash !== ancre) history.replaceState(null, "", ancre);
  }

  function basculerPleinEcran() {
    const racine = document.documentElement;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {}); // refus du navigateur : on reste en plein écran
    } else if (typeof racine.requestFullscreen === "function") {
      racine.requestFullscreen().catch(() => {}); // refus du navigateur : on reste en fenêtre
    } // API absente (iPhone) : la touche F est sans effet
  }

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    // Entrée ou espace sur un bouton ou un lien : on laisse l'élément agir
    if ((k === "Enter" || k === " ") && e.target instanceof Element && e.target.closest("button, a")) return;
    if (["ArrowRight", " ", "PageDown", "Enter"].includes(k)) { e.preventDefault(); afficher(courante + 1); }
    else if (["ArrowLeft", "PageUp", "Backspace"].includes(k)) { e.preventDefault(); afficher(courante - 1); }
    else if (k === "Home") afficher(0);
    else if (k === "End") afficher(slides.length - 1);
    else if (k === "f" || k === "F") basculerPleinEcran();
  });

  // Balayage : vers la gauche = suivante, vers la droite = précédente.
  // Le clic que le navigateur émet juste après un balayage est ignoré.
  let debut = null;
  let balayageFait = false;
  scene.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    debut = { x: e.clientX, y: e.clientY };
    balayageFait = false;
  });
  scene.addEventListener("pointerup", (e) => {
    if (!e.isPrimary || debut === null) return;
    const dx = e.clientX - debut.x;
    const dy = e.clientY - debut.y;
    debut = null;
    if (Math.abs(dx) >= SEUIL_BALAYAGE && Math.abs(dx) > Math.abs(dy)) {
      balayageFait = true;
      afficher(dx < 0 ? courante + 1 : courante - 1);
    }
  });
  scene.addEventListener("pointercancel", () => { debut = null; });

  // Clic sur la slide : quart gauche = précédente, sinon suivante
  scene.addEventListener("click", (e) => {
    if (balayageFait) { balayageFait = false; return; }
    const cadre = scene.getBoundingClientRect();
    afficher(e.clientX - cadre.left < cadre.width * 0.25 ? courante - 1 : courante + 1);
  });
  document.querySelector(".prec").addEventListener("click", () => afficher(courante - 1));
  document.querySelector(".suiv").addEventListener("click", () => afficher(courante + 1));

  const depart = Number.parseInt(location.hash.slice(1) || "1", 10);
  afficher(Number.isNaN(depart) ? 0 : depart - 1);
})();
