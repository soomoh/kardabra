// Theme and scroll reveals for the front page; why each works as it does
// is in site.css (Motion).
(function () {
  var root = document.documentElement;
  var dark = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    root.dataset.theme = dark.matches ? 'dark' : 'light';
  }
  apply();
  dark.addEventListener('change', apply);
  if (!matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  root.classList.add('motion');

  // A panel plays once it is all but fully on screen (its bottom 15% up
  // from the screen's foot) or its middle reaches 60% down, whichever is
  // first: where the reader is looking, not at the edge of view. The
  // first test is what counts on a tall screen, the second on a phone.
  // Checked on scroll rather than by an IntersectionObserver band: a fast
  // fling can jump a band without crossing it, and a panel scrolled past
  // must never stay hidden. The page's end plays whatever is left on screen.
  var waiting = [];
  var queued = false;
  function check() {
    queued = false;
    var middle = innerHeight * 0.6;
    var foot = innerHeight * 0.85;
    var atEnd = innerHeight + scrollY >= root.scrollHeight - 2;
    waiting = waiting.filter(function (panel) {
      var box = panel.getBoundingClientRect();
      var inView = box.bottom <= foot || (box.top + box.bottom) / 2 <= middle;
      if (!inView && !(atEnd && box.top < innerHeight)) {
        return true;
      }
      panel.classList.add('in');
      return false;
    });
    if (!waiting.length) {
      removeEventListener('scroll', soon);
      removeEventListener('resize', soon);
    }
  }
  function soon() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(check);
  }
  document.addEventListener('DOMContentLoaded', function () {
    waiting = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
    addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    // Fonts arriving can move a panel into view with no scroll at all.
    addEventListener('load', soon, { once: true });
    check();
  });
})();
