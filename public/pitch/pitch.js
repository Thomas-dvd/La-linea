// Lecteur du pitch TERRA : flèches, espace ou clic pour avancer, F pour le plein écran.
// Script externe : la CSP du site interdit les scripts dans la page.
(function () {
  "use strict";
  const slides = Array.from(document.querySelectorAll(".slide"));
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
    const demande = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    demande.catch(() => {}); // refus du navigateur : on reste en fenêtre
  }

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (["ArrowRight", " ", "PageDown", "Enter"].includes(k)) { e.preventDefault(); afficher(courante + 1); }
    else if (["ArrowLeft", "PageUp", "Backspace"].includes(k)) { e.preventDefault(); afficher(courante - 1); }
    else if (k === "Home") afficher(0);
    else if (k === "End") afficher(slides.length - 1);
    else if (k === "f" || k === "F") basculerPleinEcran();
  });

  // Clic sur la slide : quart gauche = précédente, sinon suivante
  document.querySelector(".scene").addEventListener("click", (e) => {
    afficher(e.clientX < window.innerWidth * 0.25 ? courante - 1 : courante + 1);
  });
  document.querySelector(".prec").addEventListener("click", () => afficher(courante - 1));
  document.querySelector(".suiv").addEventListener("click", () => afficher(courante + 1));

  const depart = Number.parseInt(location.hash.slice(1) || "1", 10);
  afficher(Number.isNaN(depart) ? 0 : depart - 1);
})();
