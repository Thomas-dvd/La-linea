// Plein écran au clic ou avec la touche F (script externe : la CSP interdit les scripts dans la page)
function basculerPleinEcran() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
document.addEventListener("keydown", (e) => {
  if (e.key === "f" || e.key === "F") basculerPleinEcran();
});
document.querySelector("img")?.addEventListener("click", basculerPleinEcran);
