// Lecteur de slides TERRA : navigation clavier et clic, plein écran, notes, minuteur.
(function () {
  "use strict";
  var stage = document.querySelector(".stage");
  if (!stage) return; // page d'accueil : rien à piloter
  var slides = Array.prototype.slice.call(stage.querySelectorAll(".slide"));
  var cible = parseInt(document.body.getAttribute("data-duree") || "0", 10); // durée visée en secondes
  var i = 0;

  // Éléments d'interface créés ici (aucun script en ligne, CSP stricte)
  function el(cls, parent) { var d = document.createElement("div"); d.className = cls; (parent || document.body).appendChild(d); return d; }
  var barre = el("progress");
  var compteur = el("counter");
  var minuteur = el("timer");
  var notes = el("notes-panel");
  var aide = el("aide");
  aide.textContent = "← → espace : naviguer · F : plein écran · N : notes · T : minuteur";
  setTimeout(function () { aide.style.display = "none"; }, 6000);

  // Mise à l'échelle de la scène 1920 x 1080 sur l'écran
  function echelle() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.setProperty("--scale", String(s));
  }
  window.addEventListener("resize", echelle);
  echelle();

  function afficher(n) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach(function (s, k) { s.classList.toggle("active", k === i); });
    barre.style.width = ((i + 1) / slides.length) * 100 + "%";
    compteur.textContent = i + 1 + " / " + slides.length;
    var n2 = slides[i].querySelector(".notes");
    notes.innerHTML = "<b>" + (i + 1) + ". </b>" + (n2 ? n2.innerHTML : "");
    if (location.hash !== "#" + (i + 1)) history.replaceState(null, "", "#" + (i + 1));
  }

  // Minuteur de répétition
  var debut = 0, tic = null;
  function format(s) { var m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }
  function majMinuteur() {
    var s = Math.floor((Date.now() - debut) / 1000);
    minuteur.textContent = format(s) + (cible ? " / " + format(cible) : "");
    minuteur.classList.toggle("over", cible > 0 && s > cible);
  }
  function basculerMinuteur() {
    if (tic) { clearInterval(tic); tic = null; minuteur.classList.remove("on"); return; }
    debut = Date.now(); majMinuteur(); tic = setInterval(majMinuteur, 250); minuteur.classList.add("on");
  }

  function pleinEcran() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(function () {});
  }

  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key;
    if (k === "ArrowRight" || k === " " || k === "PageDown" || k === "Enter") { e.preventDefault(); afficher(i + 1); }
    else if (k === "ArrowLeft" || k === "PageUp" || k === "Backspace") { e.preventDefault(); afficher(i - 1); }
    else if (k === "Home") afficher(0);
    else if (k === "End") afficher(slides.length - 1);
    else if (k === "f" || k === "F") pleinEcran();
    else if (k === "n" || k === "N") notes.classList.toggle("on");
    else if (k === "t" || k === "T") basculerMinuteur();
  });

  // Clic : moitié gauche = précédente, sinon suivante (les liens restent cliquables)
  document.addEventListener("click", function (e) {
    if (e.target.closest("a, button, .notes-panel")) return;
    if (e.clientX < window.innerWidth * 0.25) afficher(i - 1); else afficher(i + 1);
  });

  var depart = parseInt((location.hash || "#1").slice(1), 10);
  afficher(isNaN(depart) ? 0 : depart - 1);
})();
