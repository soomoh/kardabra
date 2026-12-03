// Dark or light before first paint, following the OS live. The tokens hang
// the dark palette on data-theme (src/tokens.css); this page has no toggle.
(function () {
  var dark = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
  }
  apply();
  dark.addEventListener('change', apply);
})();
