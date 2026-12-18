// Preferencia visual de este navegador. Los datos del ASB nunca se guardan aquí.
(function () {
  var t = null;
  try { t = localStorage.getItem('asb-theme'); } catch (e) { /* almacenamiento no disponible */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();
