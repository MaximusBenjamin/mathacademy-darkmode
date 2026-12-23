// Marks what theme.css cannot select by itself. The site gives most classes and
// ids numbers that change with its releases, so this goes by what an element
// looks like, never by such a name:
//   data-ma-bg      near-white surfaces: card | raised | icon | paper; and chosen
//   data-ma-line    soft | edge (light borders) | strong (dark ones, on a dark surface)
//   data-ma-shadow  light shadows
//   data-ma-text    text that would be hard to read, or whose meaning is its colour
//   data-ma-logo    the site's logo, with its address in --ma-logo
//   data-ma-type / data-ma-header   task cards (CSS cannot select on label text)
//   data-ma-maths   formulas sent as SVG: accent | author | plain
//   data-ma-ink / data-ma-box       coloured parts of formulas
// It runs from document_start. New nodes are handled in the next animation frame,
// which comes before they are painted. With the theme off it marks nothing.
(function () {
  'use strict';

  var html = document.documentElement;
  var READABLE = 4.5;

  // ---------- colours ----------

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

  // A computed colour -> [r, g, b, alpha] in 0..1, else null.
  var parsed = {};
  function parse(value) {
    if (value in parsed) return parsed[value];
    var n = (value.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
    var out = null;
    if (/^rgba?\(/.test(value)) out = [n[0] / 255, n[1] / 255, n[2] / 255, n.length > 3 ? n[3] : 1];
    else if (/^color\(srgb /.test(value)) out = [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    return (parsed[value] = out);
  }

  function luminance(rgb) {
    var c = rgb.slice(0, 3).map(function (v) {
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrast(a, b) {
    var x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function maxOf(c) { return Math.max(c[0], c[1], c[2]); }
  function minOf(c) { return Math.min(c[0], c[1], c[2]); }
  function spreadOf(c) { return maxOf(c) - minOf(c); }

  // Name of the palette accent closest in hue.
  function accentFor(rgb) {
    var r = rgb[0], g = rgb[1], b = rgb[2], max = maxOf(rgb), spread = spreadOf(rgb);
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

  // White and the site's light greys, but not its pale tints: those carry meaning
  // (right, wrong, selected, league colours).
  function nearWhite(c) {
    if (!c || c[3] < 0.5) return false;
    var min = minOf(c), spread = spreadOf(c);
    return (min >= 0.84 && spread <= 0.024) || (min >= 0.925 && spread <= 0.055);
  }

  function lightLine(c) {
    return !!c && c[3] >= 0.5 && minOf(c) >= 0.7 && spreadOf(c) <= 0.055;
  }

  // Not the theme's own borders, which are dark on purpose.
  function darkLine(c) {
    return !!c && c[3] >= 0.5 && maxOf(c) <= 0.35 && spreadOf(c) <= 0.055 &&
      !['crust', 'mantle', 'base', 'surface0', 'surface1', 'surface2'].some(function (n) {
        return tone(n).every(function (v, i) { return Math.abs(v - c[i]) < 0.003; });
      });
  }

  // Palette values of the moment, by name.
  var palette = {};
  function tone(name) {
    return palette[name] ||
      (palette[name] = rgbOf(getComputedStyle(html).getPropertyValue('--ctp-' + name).trim()) || [0, 0, 0]);
  }

  // ---------- which elements ----------

  // Pictures, graphs, drawings and videos stay as they are, and so do the parts
  // that carry their own theme.
  var SKIP = 'svg, img, picture, canvas, video, audio, iframe, object, embed, math, mjx-mstyle, script, style, link, ' +
    'noscript, template, br, #graph, .calcw, #mam-heatmap';
  // Maths: judged as one piece of text, its insides are left to recolour().
  var MATHS_BOX = '.mjpage, mjx-container, .mq-math-mode, [data-ma-maths]';
  // Tags whose text colour theme.css sets, hiding the site's own.
  var BLANKET = /^(body|div|span|td|p|li|h[1-4])$/;
  // The theme inverts these, so they need a dark page behind them.
  var INVERTED = 'img[src*="/graphics/"], img.logo, img[data-ma-logo]';

  function collect(e, into) {
    if (into.has(e) || e.matches(SKIP)) return;
    into.add(e);
    if (e.matches(MATHS_BOX)) return;
    for (var c = e.firstElementChild; c; c = c.nextElementSibling) collect(c, into);
  }

  function ownText(e) {
    if (e.matches(MATHS_BOX)) return true;
    for (var n = e.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 ? /\S/.test(n.data) : n.nodeType === 1 && n.hasAttribute('data-ma-maths')) return true;
    }
    return false;
  }

  // A white sheet that is mostly a picture or graph belongs to it.
  function framesDrawing(e) {
    var box = null;
    return Array.prototype.some.call(e.querySelectorAll('svg, canvas, img, object, embed'), function (d) {
      if (d.closest(MATHS_BOX) || d.matches(INVERTED)) return false;
      box = box || e.getBoundingClientRect();
      if (!box.width || !box.height) return !/\S/.test(e.textContent);
      var r = d.getBoundingClientRect();
      return r.width * r.height >= 0.6 * box.width * box.height;
    });
  }

  function small(cs, limit) {
    return parseFloat(cs.width) <= limit && parseFloat(cs.height) <= limit;
  }

  // ---------- marking ----------

  var MARKS = ['data-ma-bg', 'data-ma-line', 'data-ma-shadow', 'data-ma-text'];

  function marked(e) {
    return MARKS.some(function (a) { return e.hasAttribute(a); });
  }

  function surfaceFor(e, cs, bg) {
    var picture = /url\(/.test(cs.backgroundImage) && !/\S/.test(e.textContent);
    // A button drawn as a picture. Without a colour of its own it was made for a
    // white page as well.
    if (picture && small(cs, 64) && (nearWhite(bg) || (cs.cursor === 'pointer' && bg && bg[3] === 0))) return 'icon';
    if (chosenDot(e, cs, bg)) return 'chosen';
    if (picture || !nearWhite(bg)) return null;
    if (framesDrawing(e)) return null;
    return minOf(bg) >= 0.98 ? 'card' : 'raised';
  }

  // The round letter of the chosen answer: dark grey, so lost on a dark card.
  function chosenDot(e, cs, bg) {
    return !!bg && bg[3] === 1 && spreadOf(bg) < 0.03 && maxOf(bg) <= 0.35 && /\S/.test(e.textContent) &&
      small(cs, 48) && parseFloat(cs.borderTopLeftRadius) >= 0.4 * parseFloat(cs.height) && darkLine(bg);
  }

  var SURFACE = { card: 'mantle', raised: 'surface0', paper: 'white', chosen: 'blue' };

  function lineFor(cs) {
    var sides = ['Top', 'Right', 'Bottom', 'Left'].filter(function (s) {
      return parseFloat(cs['border' + s + 'Width']) > 0;
    });
    function all(test) {
      return sides.length > 0 && sides.every(function (s) {
        var c = cs['border' + s + 'Color'];
        return c !== cs.color && test(parse(c));
      });
    }
    return all(lightLine) ? 'soft' : all(darkLine) ? 'strong' : null;
  }

  function lightShadow(cs) {
    return cs.boxShadow !== 'none' && !/inset/.test(cs.boxShadow) &&
      (cs.boxShadow.match(/rgba?\([^)]*\)/g) || []).some(function (c) { return lightLine(parse(c)); });
  }

  // What a colour of the site's own says that plain text would not: right and
  // wrong, or "less important".
  function meaningOf(c) {
    if (!c) return null;
    var spread = spreadOf(c), max = maxOf(c);
    if (spread > 0.35) {
      var accent = accentFor(c);
      return accent === 'red' || accent === 'green' ? accent : null;
    }
    return spread < 0.03 && max >= 0.4 && max <= 0.8 ? 'subtext0' : null;
  }

  // Name of a palette colour that is readable on bg, as close to `now` as
  // possible; null if `now` will do.
  function textFor(now, meaning, bg) {
    if (meaning && contrast(tone(meaning), bg) >= READABLE) return meaning;
    if (contrast(now, bg) >= READABLE) return null;
    var names = ['text', 'crust', 'white', 'black'];
    if (spreadOf(now) > 0.35) names.unshift(accentFor(now));
    // One of black and white always reaches 4.5.
    return names.find(function (n) { return contrast(tone(n), bg) >= READABLE; }) || 'black';
  }

  function paint(list) {
    // Fades would show the way from the site's colour to ours, and give half-way
    // colours when read: hold them still for the moment.
    var still = list.filter(function (e) {
      return /[1-9]/.test(getComputedStyle(e).transitionDuration);
    });
    still.forEach(function (e) { e.setAttribute('data-ma-still', ''); });
    list.forEach(function (e) {
      if (marked(e)) MARKS.forEach(function (a) { e.removeAttribute(a); });
    });

    // Read everything first, then write: each switch costs a style calculation.
    var plain = tone('text');
    var surface = new Map();
    var facts = list.map(function (e) {
      var cs = getComputedStyle(e);
      var bg = parse(cs.backgroundColor);
      var name = surfaceFor(e, cs, bg);
      if (name) surface.set(e, name);
      var text = ownText(e);
      var now = text ? parse(cs.color) : null;
      var line = lineFor(cs), shadow = lightShadow(cs);
      return {
        e: e, surface: name, line: line, shadow: shadow, now: now,
        bare: name === 'icon' && bg[3] === 0,
        // An open list lies over the page with nothing but its line around it.
        floats: name === 'card' && line === 'soft' && cs.boxShadow === 'none' && /absolute|fixed/.test(cs.position),
        // Plain only because the theme says so for this tag.
        hidden: !!now && BLANKET.test(e.localName) && contrast(now, plain) < 1.02,
      };
    });

    // The site's own text colours, by taking the theme's away for a moment.
    var bared = new Set();
    facts.forEach(function (f) {
      if (!f.hidden) return;
      for (var p = f.e; p && !bared.has(p); p = p.parentElement) bared.add(p);
    });
    bared.forEach(function (e) { e.setAttribute('data-ma-read', ''); });
    facts.forEach(function (f) {
      if (f.hidden) f.meaning = meaningOf(parse(getComputedStyle(f.e).color));
    });
    bared.forEach(function (e) { e.removeAttribute('data-ma-read'); });

    // What will be behind an element once the marks are set.
    var behind = new Map();
    function backdrop(e) {
      if (!e) return tone('mantle');
      if (behind.has(e)) return behind.get(e);
      var name = surface.get(e);
      var c = name && name !== 'icon' ? tone(SURFACE[name]) : name ? null : parse(getComputedStyle(e).backgroundColor);
      var a = !c ? 0 : c.length > 3 ? c[3] : 1;
      var under = a >= 0.99 ? null : backdrop(e.parentElement);
      var out = !under ? c.slice(0, 3) : a <= 0.01 ? under : under.map(function (v, i) { return c[i] * a + v * (1 - a); });
      behind.set(e, out);
      return out;
    }
    facts.forEach(function (f) {
      if (f.now) f.text = textFor(f.now, f.meaning, backdrop(f.e));
    });

    facts.forEach(function (f) {
      // A picture without a background is as good as it was on anything but our dark grey.
      var under = f.bare && backdrop(f.e);
      if (f.surface && !(under && (luminance(under) > 0.1 || spreadOf(under) > 0.12))) f.e.setAttribute('data-ma-bg', f.surface);
      if (f.line === 'soft') f.e.setAttribute('data-ma-line', f.floats || contrast(backdrop(f.e), tone('surface0')) < 1.01 ? 'edge' : 'soft');
      else if (f.line && luminance(backdrop(f.e)) < 0.18) f.e.setAttribute('data-ma-line', f.line);
      if (f.shadow) f.e.setAttribute('data-ma-shadow', '');
      if (f.text) f.e.setAttribute('data-ma-text', f.text);
    });
    // <b>, <label> and the like inherit, so a mark further up can change them too.
    facts.forEach(function (f) {
      if (!f.now || f.text || BLANKET.test(f.e.localName) || !f.e.parentElement.closest('[data-ma-text]')) return;
      var name = textFor(parse(getComputedStyle(f.e).color) || f.now, null, backdrop(f.e));
      if (name) f.e.setAttribute('data-ma-text', name);
    });
    if (still.length) {
      getComputedStyle(html).color; // settle on the new colours first
      still.forEach(function (e) { e.removeAttribute('data-ma-still'); });
    }
    return backdrop;
  }

  // A graph drawn in dark ink straight onto a card we darkened keeps its paper.
  function keepPaper(roots, backdrop) {
    each(roots, 'svg, canvas', function (d) {
      if (d.closest(MATHS_BOX + ', #graph, .calcw, #mam-heatmap, svg svg') || d.hasAttribute('data-ma-bg')) return;
      var box = d.getBoundingClientRect();
      if (box.width < 80 || box.height < 80) return;
      var own = parse(getComputedStyle(d).backgroundColor);
      if ((own && own[3] > 0.5) || luminance(backdrop(d.parentElement)) > 0.18) return;
      if (d.localName === 'svg') {
        var shapes = Array.prototype.slice.call(d.querySelectorAll('path, line, polyline, polygon, rect, circle, ellipse, text'), 0, 200);
        var dark = 0, light = 0;
        shapes.forEach(function (s) {
          var cs = getComputedStyle(s);
          var ink = parse(cs.stroke) || parse(cs.fill);
          if (!ink || ink[3] < 0.5) return;
          if (luminance(ink) < 0.1) dark++;
          else if (luminance(ink) > 0.5) light++;
        });
        if (dark <= light) return;
      }
      d.setAttribute('data-ma-bg', 'paper');
    });
  }

  // ---------- logo ----------

  // By its class or its file; should both change, the picture that is a link in
  // the bar fixed to the top of the page.
  function isLogo(img) {
    if (img.matches('img.logo, img[src*="math-academy"][src*="logo"]')) return true;
    if (!img.closest('a')) return false;
    for (var p = img.parentElement; p && p !== document.body; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (cs.position === 'fixed') return parseFloat(cs.top) === 0 && p.getBoundingClientRect().height <= 90;
    }
    return false;
  }

  function stampLogo(img) {
    if (!img.src || !isLogo(img)) return;
    img.style.setProperty('--ma-logo', 'url("' + (img.currentSrc || img.src).replace(/["\\\n]/g, encodeURIComponent) + '")');
    img.setAttribute('data-ma-logo', '');
  }

  function unstampLogo(img) {
    img.style.removeProperty('--ma-logo');
    if (!img.getAttribute('style')) img.removeAttribute('style');
    img.removeAttribute('data-ma-logo');
  }

  // ---------- task cards ----------

  var TYPES = ['lesson', 'review', 'multistep', 'assessment', 'diagnostic'];

  function stamp(span) {
    var header = span.parentElement;
    if (header.querySelector(':scope > span') !== span) return;
    var card = header.parentElement;
    if (!header.matches('.taskHeader')) {
      if (card.querySelector(':scope > div') !== header) return;
      header.setAttribute('data-ma-header', '');
    }
    var t = span.textContent.trim().toLowerCase();
    if (TYPES.indexOf(t) !== -1) card.setAttribute('data-ma-type', t);
  }

  // ---------- coloured maths ----------

  // Lessons get their maths as SVG made on the server by MathJax. What tells it
  // from a drawing is the one group around it: everything in the text's colour, no
  // outline, and upside down, since fonts count upwards. Two of these will do, so
  // that a small change there does not lose us all maths.
  function isMaths(svg) {
    if (svg.closest('#graph, .calcw, #mam-heatmap')) return false;
    if (svg.closest('.mjpage, mjx-container')) return true;
    return Array.prototype.some.call(svg.children, function (g) {
      function own(name) { return /^currentcolor$/i.test(g.getAttribute(name) || ''); }
      return g.localName === 'g' && own('fill') && own('stroke') &&
        (g.getAttribute('stroke-width') === '0' ||
          /^(matrix\(1[ ,]+0[ ,]+0[ ,]+-1|scale\(1[ ,]+-1)/.test(g.getAttribute('transform') || '') ||
          /ex$/.test(svg.getAttribute('width') || ''));
    });
  }

  // Stamps new formulas. Their parents hold the text colour, so they need a look
  // too, and so does a white sheet that was taken for the paper of a drawing.
  function findMaths(roots, list) {
    var found = [];
    function stampMaths(svg) {
      if (svg.hasAttribute('data-ma-maths') || (svg.parentElement && svg.parentElement.closest('svg')) || !isMaths(svg)) return;
      svg.setAttribute('data-ma-maths', '');
      found.push(svg);
    }
    each(roots, 'svg', stampMaths);
    roots.forEach(function (r) {
      var svg = r.parentElement && r.parentElement.closest('svg');
      if (svg) stampMaths(svg);
    });
    found.forEach(function (svg) {
      var top = null;
      for (var p = svg.parentElement; p && p !== html && !list.has(p); p = p.parentElement) {
        if (p.matches(SKIP)) return;
        if (nearWhite(parse(getComputedStyle(p).backgroundColor))) top = p;
      }
      if (top) collect(top, list);
      else if (svg.parentElement) list.add(svg.parentElement);
    });
  }

  // The coloured parts, in SVG and in MathJax's own elements.
  var MATHS = ['fill', 'stroke'].map(function (a) {
    return '[data-ma-maths] [' + a + ']:not([' + a + '="currentColor"], [' + a + '="none"], [data-ma-ink])';
  }).join() + ', mjx-mstyle[style*="color"]';

  // Palette accent for a text colour too dark to read, else null. Luminance
  // 0.373 gives 4.5:1 on --ctp-surface0, the highlight box.
  function inkFor(value) {
    var rgb = rgbOf(value);
    if (!rgb || luminance(rgb) >= 0.373) return null;
    // Greys: near-black is the author's plain emphasis (gold, like fill="black").
    if (spreadOf(rgb) < 0.15) return maxOf(rgb) < 0.2 ? 'yellow' : 'subtext0';
    return accentFor(rgb);
  }

  // A highlight box this light would swallow the light text on it.
  function lightBox(value) {
    var rgb = rgbOf(value);
    return !!rgb && luminance(rgb) > 0.1;
  }

  function recolour(n) {
    if (n.localName === 'mjx-mstyle') return;
    if (n.localName === 'rect' && n.hasAttribute('fill') && n.getAttribute('stroke') === 'none') {
      if (lightBox(n.getAttribute('fill'))) n.setAttribute('data-ma-box', '');
      return;
    }
    var ink = inkFor(inkOf(n));
    if (ink) n.setAttribute('data-ma-ink', ink);
  }

  function inkOf(n) {
    var fill = n.getAttribute('fill');
    return fill && fill !== 'none' ? fill : n.getAttribute('stroke');
  }

  // Which colours a formula gets depends on what it stands on, and that changes:
  // accents on our dark surfaces, the author's own where it stays light, and one
  // plain colour where the accents would be hard to read (the blue of a choice).
  function tint(svg, backdrop) {
    var bg = backdrop(svg.parentElement), how = 'accent';
    if (luminance(bg) > 0.4) how = 'author';
    else if (Array.prototype.some.call(svg.querySelectorAll('[fill], [stroke]'), function (n) {
      if (n.localName === 'rect' && n.getAttribute('stroke') === 'none') return false;
      var name = n.getAttribute('data-ma-ink');
      var c = name ? tone(name) : rgbOf(inkOf(n));
      return !!c && contrast(c, bg) < READABLE;
    })) how = 'plain';
    if (svg.getAttribute('data-ma-maths') !== how) svg.setAttribute('data-ma-maths', how);
  }

  function tintStyled(n, backdrop) {
    n.removeAttribute('data-ma-ink');
    n.removeAttribute('data-ma-box');
    // On a box that stays light, the colours the author chose are the right ones.
    var bg = backdrop(n.parentElement);
    if (luminance(bg) > 0.4) return;
    var ink = inkFor(n.style.color), box = lightBox(n.style.backgroundColor);
    if (ink && contrast(tone(ink), box ? tone('surface0') : bg) < READABLE) ink = 'plain';
    if (ink) n.setAttribute('data-ma-ink', ink);
    if (box) n.setAttribute('data-ma-box', '');
  }

  // ---------- when ----------

  var on = false;
  var scheduled = false;
  var deep = new Set();    // check these and everything inside
  var shallow = new Set(); // check only these

  function each(roots, selector, fn) {
    roots.forEach(function (r) {
      if (r.matches(selector)) fn(r);
      Array.prototype.forEach.call(r.querySelectorAll(selector), fn);
    });
  }

  function queue(e, alone) {
    if (!on || !e) return;
    (alone ? shallow : deep).add(e);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(flush);
  }

  function large(e) { return e.getElementsByTagName('*').length > 60; }

  function queuePage() { queue(document.body); }

  function flush() {
    scheduled = false;
    var roots = [], list = new Set();
    function usable(e) {
      return e.isConnected && document.body && document.body.contains(e);
    }
    deep.forEach(function (e) {
      if (!usable(e)) return;
      for (var p = e.parentElement; p; p = p.parentElement) if (deep.has(p)) return; // comes with that one
      roots.push(e);
      if (!(e.parentElement && e.parentElement.closest(SKIP + ', ' + MATHS_BOX))) collect(e, list);
    });
    shallow.forEach(function (e) {
      if (usable(e) && !e.closest(SKIP) && !(e.parentElement && e.parentElement.closest(MATHS_BOX))) list.add(e);
    });
    deep.clear();
    shallow.clear();
    if (!on || !(roots.length || list.size)) return;

    findMaths(roots, list);
    each(roots, 'img', stampLogo);
    each(roots, '.taskHeader > span, [id^="task-"] > div > span', stamp);
    var backdrop = paint(Array.from(list));
    keepPaper(roots, backdrop);
    each(roots, MATHS, recolour);
    var formulas = new Set();
    function add(e) { formulas.add(e); }
    each(roots, '[data-ma-maths], mjx-mstyle[style*="color"]', add);
    list.forEach(function (e) {
      if (ownText(e)) Array.prototype.forEach.call(e.querySelectorAll(':scope > [data-ma-maths]'), add);
    });
    formulas.forEach(function (e) {
      if (e.localName === 'mjx-mstyle') tintStyled(e, backdrop); else tint(e, backdrop);
    });
  }

  // The parts of a style attribute that can change what we decided.
  function look(style) {
    return (String(style || '').match(/(?:^|;)\s*(?:background|color|border|box-shadow|display|visibility)[^;]*/gi) || []).join();
  }

  function onMutations(records) {
    records.forEach(function (r) {
      var t = r.target;
      if (r.type === 'childList') {
        Array.prototype.forEach.call(r.addedNodes, function (n) {
          if (n.nodeType === 3) { if (/\S/.test(n.data)) queue(t, large(t)); return; }
          if (n.nodeType !== 1) return;
          if (n.localName === 'style') queuePage();
          else if (t !== html || n === document.body) queue(n);
        });
      } else if (t === html || t.id === 'mam-heatmap') {
        return;
      } else if (r.attributeName === 'class') {
        if (r.oldValue !== t.getAttribute('class')) queue(t);
      } else if (look(r.oldValue) !== look(t.getAttribute('style'))) {
        queue(t);
      }
    });
  }

  // Styles that only apply under the pointer: look again at what it enters and leaves.
  var hovered = [];
  var reacted = new WeakSet();
  function onPointer(ev) {
    var chain = [];
    for (var e = ev.type === 'pointerover' ? ev.target : null; e && e !== document.body && e !== html; e = e.parentElement) {
      if (e.nodeType === 1) chain.push(e);
    }
    var entered = chain.filter(function (x) { return hovered.indexOf(x) === -1; });
    var left = hovered.filter(function (x) { return chain.indexOf(x) === -1; });
    hovered = chain;
    entered.concat(left).forEach(function (x) {
      // Only what reacts to the pointer or has a colour of its own, which can be
      // new. What we looked at because of that is looked at again when left.
      var cs = getComputedStyle(x), bg = parse(cs.backgroundColor);
      if (!marked(x) && cs.cursor !== 'pointer' && !(bg && bg[3] > 0) && !reacted.has(x)) return;
      reacted.add(x);
      queue(x, large(x));
    });
  }

  function onLoad(ev) {
    // A style sheet that arrives late can repaint anything.
    if (ev.target.localName === 'link') queuePage();
    else if (ev.target.localName === 'img' && document.body) stampLogo(ev.target); // its address can be new
  }

  function onFadeEnd(ev) {
    if (/color|background/.test(ev.propertyName)) queue(ev.target);
  }

  var observer = new MutationObserver(onMutations);

  function start() {
    if (on) return;
    on = true;
    observer.observe(html, {
      childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style'],
    });
    document.addEventListener('load', onLoad, true);
    document.addEventListener('transitionend', onFadeEnd, true);
    document.addEventListener('pointerover', onPointer, true);
    html.addEventListener('pointerleave', onPointer);
    queuePage();
  }

  function stop() {
    if (!on) return;
    on = false;
    observer.disconnect();
    document.removeEventListener('load', onLoad, true);
    document.removeEventListener('transitionend', onFadeEnd, true);
    document.removeEventListener('pointerover', onPointer, true);
    html.removeEventListener('pointerleave', onPointer);
    Array.prototype.forEach.call(document.querySelectorAll('img[data-ma-logo]'), unstampLogo);
    var all = MARKS.concat('data-ma-type', 'data-ma-header', 'data-ma-maths', 'data-ma-ink', 'data-ma-box');
    Array.prototype.forEach.call(document.querySelectorAll('[' + all.join('], [') + ']'), function (e) {
      all.forEach(function (a) { e.removeAttribute(a); });
    });
  }

  document.addEventListener('mam-settings', function (ev) {
    palette = {};
    if (!ev.detail.mamTheme) return stop();
    if (on) queuePage(); // another palette can need other text colours
    else start();
  });
  // Until the settings are read, assume the theme is on, as theme.css does.
  if (!window.__mamSettings || window.__mamSettings.mamTheme) start();
})();
