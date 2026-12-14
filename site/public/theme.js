// Theme and scroll reveals for the front page; why each works as it does
// is in site.css (Motion).
(function () {
  var root = document.documentElement;
  var dark = matchMedia('(prefers-color-scheme: dark)');
  // The app window shows the app in the other theme from the page, so its
  // bar never matches the field behind it.
  function apply() {
    root.dataset.theme = dark.matches ? 'dark' : 'light';
    var win = document.querySelector('.win');
    if (win) win.dataset.theme = dark.matches ? 'light' : 'dark';
  }
  apply();
  dark.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', apply);
  if (!matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  root.classList.add('motion');
  document.addEventListener('DOMContentLoaded', function () {
    morph(document.querySelector('.morph'));
  });

  // Panels are hidden until they play, so any wait shows as blank page.
  // Whatever is on screen while the page opens plays with the opening.
  // Below the fold, a panel plays once its top is 15% up from the screen's
  // foot: in view, where the reader is looking (playing at the very edge
  // went unseen on a 4K screen), but before it leaves a blank band (waiting
  // for its middle did, user 2026-12-14). Checked on scroll rather than by
  // an IntersectionObserver band: a fast fling can jump a band without
  // crossing it, and a panel scrolled past must never stay hidden. The
  // page's end plays whatever is left on screen.
  var waiting = [];
  var queued = false;
  var opening = true;
  function check() {
    queued = false;
    var foot = innerHeight * (opening ? 1 : 0.85);
    var atEnd = innerHeight + scrollY >= root.scrollHeight - 2;
    waiting = waiting.filter(function (panel) {
      var box = panel.getBoundingClientRect();
      // The panel's resting place: its reveal starts it lower down.
      var top =
        box.top -
        parseFloat(getComputedStyle(panel).translate.split(' ')[1] || 0);
      if (top >= foot && !(atEnd && top < innerHeight)) {
        return true;
      }
      if (opening) panel.classList.add('early');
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
    // Fonts arriving can move a panel into view with no scroll at all; the
    // opening lasts until then, unless the reader scrolls first.
    addEventListener(
      'load',
      function () {
        check();
        opening = false;
      },
      { once: true },
    );
    addEventListener(
      'scroll',
      function () {
        opening = false;
      },
      { once: true, passive: true },
    );
    check();
  });
})();

// Due to paid, on one clock: the label fades out, then the shape and its
// colour change, then the new label fades in, so text never sits on a
// colour halfway between the two. Runs only while on screen and resumes
// where it stopped. The shape is a circle with 12 waves; the waves flatten
// to a round "paid".
function morph(box) {
  if (!box) return;
  var path = box.querySelector('path');
  var due = box.querySelector('.due');
  var paid = box.querySelector('.paid');
  function shape(depth) {
    var d = '';
    for (var i = 0; i <= 240; i++) {
      var t = (i / 240) * Math.PI * 2;
      var r = 100 * (1 - depth + depth * Math.cos(12 * t));
      d +=
        (i ? 'L' : 'M') +
        (100 + r * Math.cos(t)).toFixed(1) +
        ' ' +
        (100 + r * Math.sin(t)).toFixed(1);
    }
    return d + 'Z';
  }
  function ease(x) {
    return x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3);
  }
  function span(t, a, b) {
    return ease((t - a) / (b - a));
  }
  // ms: due held, due out, morph, paid in, paid held, paid out, morph back, due in
  var CYCLE = 7400;
  function frame(t) {
    var k = t < 3600 ? span(t, 2900, 3600) : 1 - span(t, 6400, 7100);
    var dueO = t < 5000 ? 1 - span(t, 2600, 2900) : span(t, 7100, 7400);
    var paidO = t < 5000 ? span(t, 3600, 3900) : 1 - span(t, 6100, 6400);
    path.setAttribute('d', shape(0.07 * (1 - k)));
    box.style.setProperty('--k', (k * 100).toFixed(1) + '%');
    due.style.opacity = dueO;
    paid.style.opacity = paidO;
    due.style.scale = 0.9 + 0.1 * dueO;
    paid.style.scale = 0.9 + 0.1 * paidO;
  }
  var elapsed = 0;
  var last = 0;
  var raf = 0;
  function tick(now) {
    elapsed = (elapsed + (last ? now - last : 0)) % CYCLE;
    last = now;
    frame(elapsed);
    raf = requestAnimationFrame(tick);
  }
  new IntersectionObserver(function (entries) {
    var on = entries[0].isIntersecting;
    if (on && !raf) {
      last = 0;
      raf = requestAnimationFrame(tick);
    } else if (!on && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }).observe(box);
}
