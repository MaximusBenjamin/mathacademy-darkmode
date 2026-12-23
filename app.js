// Stamps attributes theme.css cannot work out itself: data-ma-type on task cards
// (CSS cannot select on label text) and data-ma-ink / data-ma-box on coloured
// maths (CSS cannot tell a dark colour from a light one).
(function () {
  'use strict';

  var TYPES = ['lesson', 'review', 'multistep', 'assessment', 'diagnostic'];

  function stamp() {
    var headers = document.querySelectorAll('.taskHeader');
    for (var i = 0; i < headers.length; i++) {
      var span = headers[i].querySelector(':scope > span');
      if (!span) continue;
      var t = span.textContent.trim().toLowerCase();
      if (TYPES.indexOf(t) !== -1) headers[i].parentElement.setAttribute('data-ma-type', t);
    }
  }

  // ---------- coloured maths ----------

  // Only maths: server-rendered SVG (.mjpage) and client-side MathJax. Diagrams
  // and the mastery map keep the colours they were sent with.
  var MATHS = '.mjpage [fill]:not([fill="currentColor"]):not([data-ma-ink]),' +
    '.mjpage [stroke]:not([stroke="currentColor"]):not([stroke="none"]):not([data-ma-ink]),' +
    'mjx-mstyle[style*="color"]';

  var canvas = document.createElement('canvas').getContext('2d');

  // Any CSS colour (name, #hex, rgb()) -> [r, g, b] in 0..1, else null.
  function rgbOf(value) {
    if (!value || /^(none|currentcolor|inherit|transparent)$/i.test(value)) return null;
    canvas.fillStyle = '#010203';
    canvas.fillStyle = value;
    var hex = canvas.fillStyle; // stays at the marker if value was not a colour
    if (hex === '#010203' || hex.charAt(0) !== '#') return null;
    return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16) / 255; });
  }

  function luminance(rgb) {
    var c = rgb.map(function (v) {
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  // Palette accent for a text colour too dark to read, else null. Luminance
  // 0.373 gives 4.5:1 on --ctp-surface0, the highlight box.
  function inkFor(value) {
    var rgb = rgbOf(value);
    if (!rgb || luminance(rgb) >= 0.373) return null;
    var max = Math.max.apply(null, rgb);
    var spread = max - Math.min.apply(null, rgb);
    // Greys: near-black is the author's plain emphasis (gold, like fill="black").
    if (spread < 0.15) return max < 0.2 ? 'yellow' : 'subtext0';
    var r = rgb[0], g = rgb[1], b = rgb[2];
    var hue = 60 * (max === r ? (g - b) / spread : max === g ? 2 + (b - r) / spread : 4 + (r - g) / spread);
    hue = (hue + 360) % 360;
    if (hue < 15 || hue >= 340) return 'red';
    if (hue < 45) return 'peach';
    if (hue < 70) return 'yellow';
    if (hue < 165) return 'green';
    if (hue < 200) return 'teal';
    if (hue < 250) return 'blue';
    return 'mauve';
  }

  // A highlight box this light would swallow the light text on it.
  function lightBox(value) {
    var rgb = rgbOf(value);
    return !!rgb && luminance(rgb) > 0.1;
  }

  function recolour() {
    var nodes = document.querySelectorAll(MATHS);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var ink = null, box = false;
      if (n.localName === 'mjx-mstyle') {
        ink = inkFor(n.style.color);
        box = lightBox(n.style.backgroundColor);
      } else if (n.localName === 'rect' && n.hasAttribute('fill') && n.getAttribute('stroke') === 'none') {
        box = lightBox(n.getAttribute('fill'));
      } else {
        var fill = n.getAttribute('fill');
        ink = inkFor(fill && fill !== 'none' ? fill : n.getAttribute('stroke'));
      }
      if (ink) n.setAttribute('data-ma-ink', ink);
      if (box) n.setAttribute('data-ma-box', '');
    }
  }

  function run() {
    stamp();
    recolour();
  }

  run();
  if (document.body) {
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
  }
})();
