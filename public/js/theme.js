// Preferencia visual de este navegador. Los datos del ASB nunca se guardan aquí.
// Sin preferencia guardada se usa el modo oscuro, el del estilo SANDEV.
(function () {
  var t = null;
  try { t = localStorage.getItem('asb-theme'); } catch (e) { /* almacenamiento no disponible */ }
  if (t !== 'light' && t !== 'dark') t = 'dark';
  document.documentElement.dataset.theme = t;
})();
