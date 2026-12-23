// Runs the extension in a headless browser on the pages in test/pages.
//   node test/run.js [suite...] [--shots <folder>] [--ext <extension folder>] [--img <folder with real pictures of the site>]
// No packages needed. BROWSER=<path> picks the browser: Brave, Chromium or Chrome
// for Testing (plain Chrome does not load extensions from the command line).
// Every request is answered from here; nothing reaches the site.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? path.resolve(process.argv[i + 1]) : null; };
const EXT = arg('--ext') || path.join(__dirname, '..');
const SHOTS = arg('--shots');
const IMG = arg('--img'); // only for screenshots worth looking at
const BROWSER = process.env.BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const PAGES = path.join(__dirname, 'pages');
const read = (f) => fs.readFileSync(path.join(PAGES, f), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the pages, under three sets of names ----------

// What the numbered names were called until December 2026.
const OLD = {
  i1131: 'topRibbon', i1128: 'topBarContainer', c514: 'headerLink', c516: 'headerMenuItem', i1209: 'userMenu-username',
  c277: 'coursesMenu-categoryHeader', c281: 'coursesMenu-courseSequence', i243: 'coursesMenu-underDevelopment',
  i191: 'mainContainer', i1023: 'sidebar', i232: 'courseNameLink', i233: 'coursePercentComplete', i1125: 'todaysGoalHeader',
  i1139: 'totalXP', i272: 'dailyGoalProgressBar', i271: 'dailyGoalPoints', i1118: 'thisWeekHeader', i1119: 'thisWeekTotalXP',
  c1254: 'yAxisGridLine', c302: 'dayActivity', c303: 'dayOfWeek', i631: 'leaderboardTimeRemaining',
  c588: 'leaderboardTextPromotionZone', c587: 'leaderboardTextDemotionZone', c590: 'leaderboardUserCurrent',
  i634: 'leagueLevels', c597: 'leagueLevelPercentile', i531: 'incompleteTasks', c1111: 'taskUnlocked', c1086: 'taskHeader',
  c1099: 'taskPointsUnlocked', c1098: 'taskPointsLocked', c1080: 'taskCourseNameUnlocked', c1096: 'taskNameUnlocked',
  c1081: 'taskDetails', c1100: 'taskPrerequisite', c1075: 'taskButtons', c1108: 'taskTopicLink', c765: 'pointsGained',
  c766: 'pointsLost', c222: 'completedTaskPointsSlash', c1106: 'taskDate', i1020: 'sequenceUnits',
  c976: 'sequenceCoursePercentComplete', c274: 'courseUnitProgressBar', i882: 'progressDetails',
  i358: 'estimatedCompletionDetails', i473: 'helpMenu', c525: 'helpMenu-item', i406: 'flagContentDialog-submitButton',
  i403: 'flagContentDialog-cancelButton', i1076: 'supportDialog-closeButton', i1236: 'xpGoalsDialog-submitButton',
  i1234: 'xpGoalsDialog-cancelButton', i223: 'courseDialog-submitButton', i219: 'courseDialog-cancelButton',
  // lesson page
  c2060: 'mjpage', c2070: 'selectList', c2071: 'selectListFrame', c2072: 'selectListOptions', c2073: 'selectListOption', c644: 'mathIcon',
};
const NUMBERED = /\b[ci]\d+\b/g;
function random(seed) {
  let x = seed;
  const seen = {}, used = new Set();
  const next = () => (x = (x * 1103515245 + 12345) % 2147483648);
  return (name) => {
    while (!seen[name]) {
      const n = name[0] + (3000 + (next() % 90000));
      if (!used.has(n)) { used.add(n); seen[name] = n; }
    }
    return seen[name];
  };
}
const NAMES = { old: (n) => OLD[n] || n, current: (n) => n, random1: random(7), random2: random(20261223) };

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Like the site's logo: solid white, with a dark blue and a mid blue bar.
const logoPng = (() => {
  const zlib = require('zlib'), w = 61, h = 34;
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.from([0, ...Array.from({ length: w }, (_, x) =>
    y < 5 || y > 28 || x < 8 || x > 52 || (x > 27 && x < 33) ? [255, 255, 255] : x < 30 ? [30, 25, 78] : [74, 144, 226]).flat()])));
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
})();
const state = { page: 'dashboard', names: 'current', empty: false, api: 200, bareApi: false };
const log = [];

function answer(url, headers) {
  const u = new URL(url);
  if (u.host !== 'mathacademy.com') return null;
  const rename = (s) => s.replace(NUMBERED, NAMES[state.names]);
  if (u.pathname === '/css/page.css') return ['text/css', rename(read(state.page + '.css'))];
  const real = IMG && u.pathname.startsWith('/img/') && path.join(IMG, path.basename(u.pathname));
  if (real && fs.existsSync(real)) return [real.endsWith('svg') ? 'image/svg+xml' : 'image/png', fs.readFileSync(real)];
  if (/^\/img\/(math-academy-350-logo|p7)\.png$/.test(u.pathname)) return ['image/png', logoPng];
  if (u.pathname.startsWith('/img/')) return ['image/png', png];
  if (u.pathname.startsWith('/api/previous-tasks/')) {
    log.push(headers['X-Client-API-Version'] || headers['x-client-api-version'] || 'no version');
    if (state.api !== 200) return ['application/json', '{}', state.api];
    const before = Date.parse(decodeURIComponent(u.pathname.split('/')[3]));
    const tasks = [];
    for (let i = 0; i < 8; i++) {
      const d = new Date(); d.setDate(d.getDate() - i); d.setHours(0, 1, 0, 0);
      const p = (n) => String(n).padStart(2, '0');
      if (d.getTime() < before) tasks.push({ id: 100 + i, pointsAwarded: 20, completed: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:01:00.000Z` });
    }
    return ['application/json', JSON.stringify({ result: 'ok', error: null, data: { tasks } })];
  }
  if (u.pathname === '/learn' || u.pathname === '/page') {
    let html = rename(read(state.page + '.html'));
    if (state.logo) html = html.replace('class="logo" src="/img/math-academy-350-logo.png"', state.logo);
    if (state.empty) html = html.replace(/(<div id="(?:i531|incompleteTasks)">)[\s\S]*?(<\/div>\n<div id="i166">)/, '$1$2');
    return ['text/html; charset=utf-8', html];
  }
  return ['text/plain', 'not here', 404];
}

// ---------- browser ----------

const open = [];
async function launch(extension) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mam-test-'));
  const browser = spawn(BROWSER, ['--headless=new', '--user-data-dir=' + profile, '--remote-debugging-port=0',
    ...(extension ? ['--load-extension=' + EXT, '--disable-extensions-except=' + EXT] : ['--disable-extensions']),
    '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-first-run',
    '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND', '--window-size=1200,1000', 'about:blank'], { stdio: 'ignore' });
  open.push({ browser, profile });
  const waiting = new Map(), events = [];
  const file = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await sleep(100);
  const [port, where] = fs.readFileSync(file, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${where}`);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    waiting.set(++id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const w = waiting.get(d.id); waiting.delete(d.id);
      if (d.error) w.reject(new Error(w.method + ': ' + d.error.message)); else w.resolve(d.result);
    } else events.forEach((f) => f(d));
  };
  return { send, events };
}

let main; // the browser with the extension
async function openTab({ send, events } = main) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const tab = (method, params) => send(method, params, sessionId);
  let loaded = () => {};
  const consoleText = [];
  events.push((d) => {
    if (d.sessionId !== sessionId) return;
    if (d.method === 'Page.loadEventFired') loaded();
    if (d.method === 'Runtime.exceptionThrown') consoleText.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Fetch.requestPaused') {
      const { requestId, request } = d.params;
      const a = answer(request.url, request.headers);
      if (!a) return tab(/^https?:/.test(request.url) ? 'Fetch.failRequest' : 'Fetch.continueRequest', { requestId, ...(/^https?:/.test(request.url) ? { errorReason: 'Failed' } : {}) });
      tab('Fetch.fulfillRequest', { requestId, responseCode: a[2] || 200, responseHeaders: [{ name: 'content-type', value: a[0] }], body: Buffer.from(a[1]).toString('base64') });
    }
  });
  await tab('Page.enable'); await tab('Runtime.enable'); await tab('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] });
  const ev = async (fn, ...args) => {
    const r = await tab('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const goto = async (url, wait = 400) => {
    const done = new Promise((r) => { loaded = r; });
    await tab('Page.navigate', { url });
    await done; await sleep(wait);
  };
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    const { data } = await tab('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
  };
  const close = () => send('Target.closeTarget', { targetId });
  return { tab, ev, goto, shot, close, consoleText };
}

// The extension's own storage, set through its options page.
let settingsTab, extId;
async function settings(over) {
  if (!settingsTab) {
    const { targetInfos } = await main.send('Target.getTargets');
    extId = extId || (targetInfos.find((t) => t.url.startsWith('chrome-extension://')) || {}).url?.split('/')[2];
    if (!extId) { // same rule Chromium uses for unpacked extensions
      const hex = require('crypto').createHash('sha256').update(fs.realpathSync(EXT)).digest('hex').slice(0, 32);
      extId = [...hex].map((h) => String.fromCharCode(97 + parseInt(h, 16))).join('');
    }
    settingsTab = await openTab();
    await settingsTab.goto(`chrome-extension://${extId}/options.html`);
  }
  await settingsTab.ev((s) => chrome.storage.sync.clear().then(() => chrome.storage.sync.set(s)), over);
}

// ---------- what the tests look at (runs in the page; shares no code with app.js) ----------

const IN_PAGE = `(() => {
  // Computed colours are rgb(), rgba() or color(srgb ...). To 0..255, alpha too.
  const rgba = (v) => {
    const n = v.match(/-?[\\d.]+(e-?\\d+)?/g).map(Number);
    if (/^rgba?\\(/.test(v)) return [n[0], n[1], n[2], n.length > 3 ? n[3] * 255 : 255];
    if (/^color\\(srgb /.test(v)) return [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] * 255 : 255];
    throw new Error('unknown colour ' + v);
  };
  const lum = (c) => { const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const behind = (e) => {
    const layers = [];
    for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); layers.push(c); if (c[3] > 250) break; }
    let out = [255, 255, 255];
    for (const c of layers.reverse()) out = out.map((v, i) => c[i] * c[3] / 255 + v * (1 - c[3] / 255));
    return out;
  };
  const name = (e) => e.localName + (e.id ? '#' + e.id : '') + (e.className && e.className.trim ? '.' + e.className.trim().replace(/\\s+/g, '.') : '');
  const seen = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  window.T = {
    // Time for the page to react, and then frames in which the extension has worked.
    settle: async (ms = 60) => { await new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); },
    ratio: (e) => ratio(rgba(getComputedStyle(e).color), behind(e)),
    behind, lum, rgba,
    // Every visible text under 4.5, and every visible white surface not marked data-keep.
    faults() {
      const dim = [], white = [];
      let texts = 0, worst = 99;
      for (const e of document.body.querySelectorAll('*')) {
        if (e.closest('svg, script, style, option, #mam-heatmap') || !seen(e)) continue;
        if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || e.matches('input, .mjpage')) {
          const r = window.T.ratio(e); texts++; worst = Math.min(worst, r);
          if (r < 4.5) dim.push(name(e) + ' ' + r.toFixed(2));
        }
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3] > 127 && Math.min(...c.slice(0, 3)) > 225 && !e.closest('[data-keep]') && !e.matches('[data-ma-bg="paper"]')) {
          if (!(e.getBoundingClientRect().width <= 20 && !e.textContent.trim())) white.push(name(e));
        }
      }
      for (const m of window.T.maths()) {
        texts++; if (m.keep && !m.plain) continue; // the author's colours on a tint of the site's
        worst = Math.min(worst, m.ratio);
        if (m.ratio < 4.5) dim.push('maths in ' + m.where + ' ' + m.colour + ' ' + m.ratio.toFixed(2));
      }
      return { texts, worst: +worst.toFixed(2), dim, white };
    },
    // Every visible glyph, line and fraction bar of formulas sent as SVG, against what is behind it.
    maths() {
      return [...document.querySelectorAll('svg:has(use)')].filter((s) => seen(s)).flatMap((s) => {
        const box = s.querySelector('rect[fill="lightgray"]');
        const bg = box ? rgba(getComputedStyle(box).fill) : behind(s.parentElement);
        const at = s.closest('[data-t]');
        return [...s.querySelectorAll('use, line, rect:not([fill])')].map((g) => {
          const c = getComputedStyle(g)[g.localName === 'line' ? 'stroke' : 'fill'];
          return { where: at ? at.dataset.t : name(s.parentElement), colour: c, ratio: ratio(rgba(c), bg), keep: !!s.closest('[data-keep]'),
            plain: g.parentElement.closest('[fill]').getAttribute('fill') === 'currentColor' };
        });
      });
    },
    // Show every popup, menu and dialog the way the site does: by inline style.
    showAll() {
      for (const e of document.body.querySelectorAll('*')) {
        if (e.closest('#mam-heatmap, input')) continue;
        const s = getComputedStyle(e);
        if (s.visibility === 'hidden') e.style.visibility = 'visible';
        if (s.display === 'none' && !/^(script|style|link|img|input|option)$/.test(e.localName)) e.style.display = 'block';
      }
    },
    // Everything a page is made of, to compare two loads.
    portrait() {
      return [...document.querySelectorAll('html, body, body *')].filter((e) => !e.closest('#mam-heatmap, #mam-fonts')).map((e) => {
        const s = getComputedStyle(e);
        return name(e) + ' ' + [...e.attributes].filter((a) => !(e === document.documentElement && a.name.startsWith('data-mam-'))).map((a) => a.name + '=' + a.value).join(' ') +
          ' | ' + [...s].map((p) => s.getPropertyValue(p)).join(';');
      });
    },
  };
})()`;

// Notes what is white in each frame, from the first one on. A new ResizeObserver
// reports in the same frame, after every animation callback and just before painting.
const WATCH_FRAMES = `(() => {
  window.frames_ = [];
  const look = () => {
    requestAnimationFrame(look);
    const o = new ResizeObserver(() => {
      o.disconnect();
      if (!document.body) return;
      const white = [...document.body.querySelectorAll('div, td')].filter((e) => {
        const s = getComputedStyle(e), r = e.getBoundingClientRect();
        return s.visibility !== 'hidden' && r.width > 30 && r.height > 5 && !e.closest('[data-keep], #mam-heatmap') &&
          (s.backgroundColor.match(/\\d+/g) || []).slice(0, 3).every((v) => v > 225) && !/, 0\\)/.test(s.backgroundColor);
      });
      window.frames_.push([document.body.querySelectorAll('*').length, white.length, white.slice(0, 3).map((e) => e.id || e.className).join(), getComputedStyle(document.body).backgroundColor]);
    });
    o.observe(document.documentElement);
  };
  requestAnimationFrame(look);
})()`;

// ---------- tests ----------

let failed = 0;
function check(what, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'ok    ' : 'FAIL  ') + what + (detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}

const LEARN = 'https://mathacademy.com/learn', PAGE = 'https://mathacademy.com/page';
const MACCHIATO = { mamPalette: 'macchiato' };
const LOOKS = [MACCHIATO, { mamPalette: 'macchiato', mamText: 'white' }, { mamPalette: 'macchiato', mamText: 'warm' }, { mamPalette: 'fusion' }, { mamPalette: 'fusion', mamText: 'white' }, { mamPalette: 'fusion', mamText: 'warm' }];
const lookName = (l) => l.mamPalette + '/' + (l.mamText || 'catppuccin');

async function load(page, names, more = {}) {
  Object.assign(state, { page, names, empty: false, api: 200, logo: null }, more);
  const t = await openTab(more.browser);
  await t.tab('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_FRAMES });
  await t.goto(page === 'dashboard' ? LEARN : PAGE);
  await t.ev(`() => { ${IN_PAGE} }`);
  return t;
}

async function readable(palette) {
  for (const look of LOOKS.filter((l) => l.mamPalette === palette)) {
    await settings(look);
    for (const page of ['dashboard', 'lesson']) {
      for (const names of Object.keys(NAMES)) {
        const t = await load(page, names);
        const closed = await t.ev(() => T.faults());
        if (!look.mamText) await t.shot(`${page}-${names}-${look.mamPalette}`);
        await t.ev(() => { T.showAll(); return T.settle(200); });
        const all = await t.ev(() => T.faults());
        const bad = [...new Set([...closed.dim, ...closed.white, ...all.dim, ...all.white])];
        check(`readable: ${page}, ${names} names, ${lookName(look)}`, !bad.length && all.texts > 25,
          `${all.texts} texts, worst ${Math.min(closed.worst, all.worst)}` + (bad.length ? ' ' + JSON.stringify(bad) : ''));
        if (t.consoleText.length) check('no errors in the page', false, t.consoleText);
        await t.close();
      }
    }
  }
}

// The three sets of names must look the same, not only be readable.
async function sameLook() {
  await settings({ mamPalette: 'fusion' });
  const f = await load('dashboard', 'current');
  check('the theme\'s own borders stay as they are', await f.ev(() => ['courseFrame', 'task-9004'].map((i) => getComputedStyle(document.getElementById(i)).borderTopColor).join()) === 'rgb(56, 56, 56),rgb(56, 56, 56)');
  await f.close();
  await settings(MACCHIATO);
  const seen = {};
  for (const names of Object.keys(NAMES)) {
    const t = await load('dashboard', names);
    seen[names] = await t.ev(() => {
      const css = (sel, p) => { const e = document.querySelector(sel); return e ? getComputedStyle(e)[p] : 'missing'; };
      const cards = [...document.querySelectorAll('[id^="task-"]')];
      return {
        types: cards.map((c) => c.getAttribute('data-ma-type')), edges: cards.map((c) => getComputedStyle(c).borderLeftColor + getComputedStyle(c).borderLeftWidth),
        cards: cards.map((c) => getComputedStyle(c).backgroundColor), labels: cards.map((c) => getComputedStyle(c.querySelector('span')).color),
        locks: cards.map((c) => getComputedStyle(c.querySelector('img')).display), ticks: cards.map((c) => getComputedStyle(c.querySelector('span'), '::after').content),
        points: [...document.querySelectorAll('.taskPoints')].map((e) => getComputedStyle(e).color),
        bar: getComputedStyle(document.getElementById('wrap').previousElementSibling).backgroundColor,
        percent: css('#courseProgress div', 'backgroundColor'), course: css('#courseName a', 'color'), total: css('#overallXPFrame div:last-child', 'color'),
        today: css('#dailyGoalProgressBarFrame div', 'backgroundColor'), day: css('#day3', 'backgroundColor'),
        row: css('#leaderboardTableFrame tr:nth-child(3) td', 'backgroundColor'), rank1: css('#leaderboardTableFrame tr:nth-child(1) td', 'color'), rank5: css('#leaderboardTableFrame tr:nth-child(5) td', 'color'),
        silver: getComputedStyle(document.querySelectorAll('.leagueLevelColorFrame div')[6]).backgroundColor,
        heatmapIn: document.querySelector('#mam-heatmap')?.nextElementSibling?.id,
      };
    });
    await t.close();
  }
  for (const names of Object.keys(NAMES)) {
    const diff = Object.keys(seen.old).filter((k) => JSON.stringify(seen.old[k]) !== JSON.stringify(seen[names][k]));
    check(`same look as with the old names: ${names}`, !diff.length, diff.map((k) => [k, seen.old[k], seen[names][k]]));
  }
  const edge = ['rgb(138, 173, 244)4px', 'rgb(166, 218, 149)4px', 'rgb(245, 169, 127)4px', 'rgb(54, 58, 79)4px', 'rgb(138, 173, 244)4px', 'rgb(166, 218, 149)4px'];
  check('left edge in the colour of the task type', seen.current.edges.join() === edge.join() && seen.old.edges.join() === edge.join(), seen.current.edges);
  check('league colour that is almost white is kept', seen.current.silver === 'rgb(228, 230, 236)', seen.current.silver);
  check('points gained green, lost red', seen.current.points.join() === 'rgb(166, 218, 149),rgb(237, 135, 150)', seen.current.points);
}

async function lessonParts() {
  await settings(MACCHIATO);
  const t = await load('lesson', 'random1');
  const style = (sel, p) => t.ev((s, q) => getComputedStyle(document.querySelector(s))[q], sel, p);
  const mark = (n) => t.ev((s) => document.querySelector(`[data-t="${s}"]`).getAttribute('data-ma-bg'), n);
  check('step becomes a dark card', await mark('step') === 'card');
  check('pale callout becomes a raised card', await style('[data-t=callout]', 'backgroundColor') === 'rgb(54, 58, 79)');
  check('graph keeps its white sheet', await style('[data-t=board]', 'backgroundColor') === 'rgb(255, 255, 255)');
  check('black table lines stay visible', await style('.c2018, table[class] td', 'borderTopColor') === 'rgb(110, 115, 141)');
  check('edge of an answer field is easy to see, green when right', [await style('[data-t=field]', 'borderTopColor'), await style('[data-t=field2]', 'borderTopColor'), await style('[data-t=fieldRight]', 'borderTopColor')].join() === 'rgb(110, 115, 141),rgb(110, 115, 141),rgb(0, 128, 0)');
  check('photo frame untouched', await mark('photoFrame') === null);
  check('dark drawing and canvas on a dark card get paper', await mark('bareDrawing') === 'paper' && await mark('canvas') === 'paper');
  check('picture buttons are inverted on dark grey, not on answer colours', [await mark('icon'), await mark('arrow'), await mark('arrowOnGreen'), await mark('arrowOnBlue')].join() === 'icon,icon,,');
  const answers = await t.ev(() => ['right', 'wrong', 'selected', 'chosen'].map((n) => { const e = document.querySelector(`[data-t=${n}]`); return getComputedStyle(n === 'chosen' ? e.firstElementChild : e).backgroundColor; }));
  check('answer colours unchanged, the letter of the chosen one in blue', answers.join() === 'rgb(212, 237, 218),rgb(242, 222, 222),rgb(5, 119, 199),rgb(138, 173, 244)', answers);
  check('right/wrong lines unchanged', await style('[data-t=rightLine]', 'borderTopColor') === 'rgb(0, 128, 0)' && await style('[data-t=wrong]', 'borderTopColor') === 'rgb(255, 0, 0)');
  check('Correct is green, Incorrect red, side notes muted', [await style('[data-t=correct]', 'color'), await style('[data-t=incorrect]', 'color'), await style('[data-t=muted]', 'color')].join() === 'rgb(166, 218, 149),rgb(237, 135, 150),rgb(165, 173, 203)');
  check('lesson maths: red, blue, gold on a dark card, author\'s black on a light box',
    (await t.ev(() => [...document.querySelectorAll('[data-t=maths] rect')].map((r) => getComputedStyle(r).fill).concat(getComputedStyle(document.querySelector('[data-t=right] rect')).fill))).join() ===
    'rgb(202, 211, 245),rgb(237, 135, 150),rgb(138, 173, 244),rgb(238, 212, 159),rgb(0, 0, 0)');

  check('client-side maths: blue on its highlight box', (await t.ev(() => [...document.querySelectorAll('mjx-mstyle')].map((e) => getComputedStyle(e).color + getComputedStyle(e).backgroundColor))).join() ===
    'rgb(138, 173, 244)rgb(54, 58, 79),rgb(138, 173, 244)rgb(54, 58, 79)');

  // Things that change after loading.
  const after = await t.ev(async () => {
    const wait = T.settle;
    const q = (n) => document.querySelector(`[data-t="${n}"]`);
    const cls = (n, i) => q(n).classList[i];
    const out = {};
    const choice = q('choice');
    choice.classList.add(cls('right', 1)); await wait(60);
    out.becameRight = [getComputedStyle(choice).backgroundColor, T.ratio(choice.lastElementChild) >= 4.5];
    choice.classList.remove(choice.classList[1]); await wait(60);
    out.andBack = [getComputedStyle(choice).backgroundColor, T.ratio(choice.lastElementChild) >= 4.5];
    const box = document.createElement('div'); box.style.cssText = 'background: #fff; color: #333'; box.innerHTML = '<span>new feedback</span>';
    q('step').appendChild(box); await wait(60);
    out.added = [getComputedStyle(box).backgroundColor, T.ratio(box.firstChild) >= 4.5];
    box.style.background = 'rgb(255, 230, 230)'; await wait(60);
    out.recoloured = [getComputedStyle(box).backgroundColor, T.ratio(box.firstChild) >= 4.5];
    const fade = q('fading');
    out.fading = getComputedStyle(fade).backgroundColor;
    fade.style.opacity = '0.5'; await wait(500);
    out.fadeAllowed = getComputedStyle(fade).opacity;
    return out;
  });
  check('a choice that turns right shows it, and goes dark again', JSON.stringify([after.becameRight, after.andBack]) === '[["rgb(212, 237, 218)",true],["rgb(30, 32, 48)",true]]', after);
  check('added feedback is dark, then a new inline colour is respected', JSON.stringify([after.added, after.recoloured]) === '[["rgb(30, 32, 48)",true],["rgb(255, 230, 230)",true]]');
  check('a box with a fade is dark and still fades', after.fading === 'rgb(30, 32, 48)' && after.fadeAllowed === '0.5');

  // White only under the pointer.
  const at = await t.ev(() => { const e = document.querySelector('[data-t=rightLine]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + 20, r.top + 10]; });
  await t.tab('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] }); await t.ev(() => T.settle(150));
  const hover = await t.ev(() => { const e = document.querySelector('[data-t=rightLine]'); return [e.matches(':hover'), getComputedStyle(e).backgroundColor, T.ratio(e.firstElementChild) >= 4.5]; });
  check('white under the pointer is dark too', JSON.stringify(hover) === '[true,"rgb(30, 32, 48)",true]', hover);
  await t.tab('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await t.ev(() => T.settle(150));
  check('and is left as it was after', await mark('rightLine') === null);
  await t.close();
}

// Coloured maths and answer dropdowns, by the names of then, of now and of tomorrow.
async function questions() {
  const ACCENTS = {
    macchiato: { red: 'rgb(237, 135, 150)', blue: 'rgb(138, 173, 244)', green: 'rgb(166, 218, 149)', orange: 'rgb(255, 165, 0)', purple: 'rgb(198, 160, 246)', black: 'rgb(238, 212, 159)' },
    fusion: null, // read from the theme below
  };
  for (const palette of ['macchiato', 'fusion']) {
    await settings({ mamPalette: palette });
    for (const names of ['old', 'current', 'random1']) {
      const is = `${names} names, ${palette}`;
      const t = await load('lesson', names);
      const want = ACCENTS[palette] || await t.ev(() => {
        const p = document.createElement('i'); document.body.appendChild(p);
        const v = (n) => { p.style.color = `var(--ctp-${n})`; return getComputedStyle(p).color; };
        const o = { red: v('red'), blue: v('blue'), green: v('green'), orange: 'rgb(255, 165, 0)', purple: v('mauve'), black: v('yellow') };
        p.remove(); return o;
      });
      const inks = (where) => t.ev((w) => Object.fromEntries(['red', 'blue', 'green', 'orange', 'purple', 'black'].map((c) => [c, getComputedStyle(document.querySelector(`[data-t=${w}] g[fill="${c}"] use`)).fill])), where);
      const lowest = (where) => t.ev((w) => Math.min(...T.maths().filter((m) => m.where === w).map((m) => +m.ratio.toFixed(2))), where);
      const got = await inks('colours');
      check(`coloured maths in palette colours: ${is}`, JSON.stringify(got) === JSON.stringify(want), got);
      const low = {};
      for (const w of ['colours', 'boxed', 'struck', 'matrix', 'selectedMaths']) low[w] = await lowest(w);
      check(`  each colour, box, strike and matrix at 4.5:1 or more: ${is}`, Object.values(low).every((v) => v >= 4.5), low);
      check(`  the author's colours on a right answer, a drawing left alone: ${is}`, (await inks('rightMaths')).blue === 'rgb(0, 0, 255)' &&
        await t.ev(() => { const r = document.querySelector('[data-t=figure] rect'); return getComputedStyle(r).fill + getComputedStyle(r).stroke; }) === 'rgb(0, 0, 255)rgb(128, 0, 128)' &&
        await t.ev(() => !document.querySelector('[data-t=matrix] [data-ma-bg]')));

      const state = () => t.ev(() => {
        const o = {};
        for (const n of ['closed', 'closedBlue', 'closedRight', 'closedWrong', 'closedOff', 'list', 'option0', 'option1', 'option2', 'option3', 'option4', 'sheet', 'only']) {
          const e = document.querySelector(`[data-t=${n}]`), m = T.maths().filter((x) => x.where === n);
          o[n] = [Math.max(...T.behind(e.firstElementChild && n.startsWith('closed') ? e.firstElementChild : e)) < 226 ? 'dark' : 'WHITE',
            Math.min(...m.map((x) => x.ratio), ...([...e.childNodes].some((c) => c.nodeType === 3 && c.data.trim()) ? [T.ratio(e)] : [])).toFixed(2)];
        }
        return o;
      });
      const ok = (s) => Object.values(s).every(([bg, r]) => bg === 'dark' && r >= 4.5);
      const rest = await state();
      check(`dropdown, closed and open list: ${is}`, ok(rest), rest);
      const lines = await t.ev(() => ['closedRight', 'closedWrong', 'closedOff'].map((n) => getComputedStyle(document.querySelector(`[data-t=${n}] > div`)).borderTopColor));
      check(`  right, wrong and not yet keep their edge: ${is}`, lines.join() === 'rgb(0, 128, 0),rgb(255, 0, 0),rgb(254, 212, 10)', lines);
      if (names !== 'current') await t.shot(`dropdown-${names}-${palette}`);
      const bad = [];
      for (const n of ['closed', 'closedBlue', 'closedRight', 'option0', 'option1', 'option2', 'option3', 'option4', 'only']) {
        const at = await t.ev((s) => { const e = document.querySelector(`[data-t=${s}]`); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + 12, r.top + r.height / 2]; }, n);
        await t.tab('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] }); await t.ev(() => T.settle());
        const on = await t.ev((s, x, y) => document.querySelector(`[data-t=${s}]`).contains(document.elementFromPoint(x, y)), n, ...at);
        const s = await state();
        if (!on || !ok(s)) bad.push([n, on, Object.entries(s).filter(([, [bg, r]]) => bg !== 'dark' || r < 4.5)]);
        if (n === 'option3' && names === 'random1') await t.shot(`dropdown-hover-${palette}`);
      }
      check(`  under the pointer, one by one: ${is}`, !bad.length, bad.length ? bad : undefined);
      await t.tab('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await t.ev(() => T.settle());
      check(`  and as before after it: ${is}`, JSON.stringify(await state()) === JSON.stringify(rest));

      // Choosing: the site moves the mark and writes the choice into the closed box.
      const chosen = await t.ev(async () => {
        const q = (n) => document.querySelector(`[data-t=${n}]`);
        const wait = () => T.settle();
        q('option1').classList.remove('selected'); q('option3').classList.add('selected');
        q('closed').firstElementChild.innerHTML = q('option3').innerHTML; await wait();
        const low = (n) => Math.min(...T.maths().filter((x) => x.where === n).map((x) => x.ratio));
        const out = [low('option1'), low('option3'), low('closed')];
        const list = q('list'); list.style.visibility = 'hidden'; await wait(); list.style.visibility = 'visible'; await wait();
        const late = document.createElement('div'); late.style.background = '#fff'; late.dataset.t = 'late'; late.innerHTML = q('option2').innerHTML;
        q('line').appendChild(late); await wait();
        // A list that was made while hidden, with nothing but maths in it.
        const attic = document.createElement('div'); attic.style.display = 'none';
        attic.innerHTML = '<div style="background: #fff" data-t="attic">' + q('option0').innerHTML + '</div>';
        q('line').appendChild(attic); await wait(); attic.style.display = 'block'; await wait();
        out.push(low('option0'), low('late'), low('attic'));
        return out.map((v) => +v.toFixed(2)).concat([late, attic.firstChild].map((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)' ? 'WHITE' : 'dark').join());
      });
      check(`  after choosing and in new questions: ${is}`, chosen[6] === 'dark,dark' && chosen.slice(0, 6).every((v) => v >= 4.5), chosen);
      await t.close();
    }
  }
  // Same place and size as without the theme's marks, apart from the font.
  await settings(MACCHIATO);
  const t = await load('lesson', 'random1');
  const sizes = () => t.ev(() => ['closed', 'closedBlue', 'list', 'option2', 'sheet'].map((n) => { const e = document.querySelector(`[data-t=${n}]`), s = getComputedStyle(e); return [n, s.position, s.zIndex, s.top, s.left, s.display].join(' ') + ' ' + [...e.querySelectorAll('svg')].map((g) => getComputedStyle(g).verticalAlign + g.getAttribute('height')).length; }).join('; '));
  const on = await sizes();
  await settings({ ...MACCHIATO, mamTheme: false }); await sleep(200);
  const off = await sizes();
  check('dropdown: placed as the site places it', on.replace(/[\d.]+px/g, '') === off.replace(/[\d.]+px/g, ''), on);
  await t.close();
}

// Every symbol button shows its own symbol, with the theme on and off.
async function symbols() {
  for (const [look, names] of [[MACCHIATO, 'current'], [{ mamPalette: 'fusion' }, 'random1'], [MACCHIATO, 'old'], [{ mamTheme: false }, 'current']]) {
    await settings(look);
    const t = await load('symbols', names);
    const is = `${names} names, ${look.mamTheme === false ? 'theme off' : look.mamPalette}`;
    const wrong = await t.ev(() => [...document.querySelectorAll('div[class$="Icon"]')].map((e, i) => {
      const s = getComputedStyle(e);
      return [e.className.split(' ')[1], s.backgroundPosition.replace(/0%/g, '0px'), `${-43 * (i % 8)}px ${-31 * Math.floor(i / 8)}px`, s.backgroundSize];
    }).filter(([, is, should, size]) => is !== should.replace('-0px', '0px') || size !== '340px 554px'));
    const count = await t.ev(() => document.querySelectorAll('div[class$="Icon"]').length);
    check(`symbol buttons: each its own symbol: ${is}`, count === 137 && !wrong.length, `${count - wrong.length} of ${count}` + (wrong.length ? ' wrong: ' + JSON.stringify(wrong.slice(0, 3)) : ''));
    await t.shot(`symbols-${names}-${look.mamTheme === false ? 'off' : look.mamPalette}`);
    if (look.mamTheme !== false) check(`  light on dark, with a quiet edge: ${is}`, await t.ev(() => [...document.querySelectorAll('.piIcon, .squareIcon')].every((e) => {
      const s = getComputedStyle(e); return /^invert\(1\)/.test(s.filter) && s.backgroundColor === 'rgba(0, 0, 0, 0)' && s.borderTopColor === 'rgba(0, 0, 0, 0.2)';
    })));
    if (names === 'current') {
      // The day the site repairs it: by name, or by a number on the button.
      const now = await t.ev(() => {
        const css = document.createElement('style');
        css.textContent = 'div.piIcon { background-position: -1px -2px; } .c9 { background-position: -3px -4px; }';
        document.head.prepend(css);
        document.querySelector('.inftyIcon').classList.add('c9');
        return ['.piIcon', '.inftyIcon'].map((s) => getComputedStyle(document.querySelector(s)).backgroundPosition);
      });
      check(`  the site's own position wins: ${is}`, now.join() === '-1px -2px,-3px -4px', now);
    }
    await t.close();
  }
}

// Fusion Gray unless somebody chose otherwise.
async function palettes() {
  const FUSION = 'rgb(42, 42, 42)', MAC = 'rgb(30, 32, 48)';
  const look = (t) => t.ev(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.getElementById('courseFrame')).backgroundColor].join());
  for (const [what, stored, want] of [
    ['nothing stored', {}, FUSION], ['macchiato stored', MACCHIATO, MAC], ['fusion stored', { mamPalette: 'fusion' }, FUSION],
    ['other settings stored, no palette', { mamText: 'warm', mamHeatmapSide: 'left', mamThLow: 2 }, FUSION],
  ]) {
    await settings(stored);
    const t = await load('dashboard', 'current');
    const got = await look(t);
    // Every frame with a page in it, from the first.
    const seen = await t.ev(() => [...new Set(window.frames_.map((f) => f[3]).filter(Boolean))]);
    check(`palette: ${what}`, got === [want, want].join(), got);
    check(`  in that palette from the first frame: ${what}`, seen.join() === want, seen);
    await t.close();
  }
  // Through the options page, as people do it.
  await settings({});
  const o = await openTab();
  await o.goto(`chrome-extension://${extId}/options.html`);
  const set = (id, value) => o.ev((i, v) => { const e = document.getElementById(i); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change')); return new Promise((r) => setTimeout(() => chrome.storage.sync.get(null, r), 100)); }, id, value);
  check('options page shows Fusion when nothing is stored', await o.ev(() => document.getElementById('mamPalette').value) === 'fusion');
  let stored = await set('mamText', 'white');
  check('changing another setting does not store a palette', !('mamPalette' in stored) && stored.mamText === 'white', stored);
  stored = await set('mamPalette', 'macchiato');
  const t = await load('dashboard', 'current');
  check('macchiato chosen there is stored and used', stored.mamPalette === 'macchiato' && await look(t) === [MAC, MAC].join(), stored);
  await set('mamPalette', 'fusion'); await t.ev(() => T.settle(200));
  check('and back to Fusion on an open page', await look(t) === [FUSION, FUSION].join());
  await t.close(); await o.close();
}

// The logo without its white box, whatever is left of its class and file name.
async function logo() {
  const pixels = async (t) => {
    const box = await t.ev(() => { const r = document.querySelector('td a img').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; });
    const { data } = await t.tab('Page.captureScreenshot', { format: 'png', clip: box });
    return t.ev(async (d) => {
      const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode();
      const c = document.createElement('canvas').getContext('2d'); c.drawImage(i, 0, 0);
      return [[2, 2], [58, 31], [30, 17], [18, 17], [42, 17]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3));
    }, data);
  };
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (const palette of ['macchiato', 'fusion']) {
    const bar = palette === 'fusion' ? [42, 42, 42] : [30, 32, 48];
    for (const [what, more] of [['as it is', {}], ['old names', { names: 'old' }], ['without its class', { logo: 'src="/img/math-academy-350-logo.png"' }], ['class and file renamed', { logo: 'class="c7" src="/img/p7.png"', names: 'random1' }]]) {
      await settings({ mamPalette: palette });
      const t = await load('dashboard', more.names || 'current', { logo: more.logo || null });
      const p = await pixels(t);
      const near = (a) => a.every((v, i) => Math.abs(v - bar[i]) <= 2);
      check(`logo ${what}, ${palette}: no box, both parts light`, near(p[0]) && near(p[1]) && near(p[2]) && lum(p[3]) > 120 && lum(p[4]) > 90, p.map((x) => x.join(' ')));
      if (what === 'as it is') {
        check('  no other picture is touched', await t.ev(() => document.querySelectorAll('[data-ma-logo]').length) === 1);
        await t.shot('logo-' + palette);
      }
      await t.close();
    }
  }
  await settings({ mamTheme: false });
  const t = await load('dashboard', 'current');
  const p = await pixels(t);
  check('logo with the theme off: as sent', Math.min(...p[0]) >= 253 && await t.ev(() => !document.querySelector('td a img').hasAttribute('style')), p[0]);
  await t.close();
}

async function noFlash() {
  await settings(MACCHIATO);
  for (const page of ['dashboard', 'lesson']) {
    const t = await load(page, 'random2');
    const frames = await t.ev(() => window.frames_);
    check(`no white frame while ${page} loads`, frames.length > 3 && frames.every((f) => f[1] === 0), `${frames.length} frames, first ${JSON.stringify(frames.slice(0, 3))}`);
    await t.close();
  }
}

async function quiet() {
  await settings(MACCHIATO);
  const t = await load('dashboard', 'current');
  // Our own marks must not set us off again.
  const idle = await t.ev(async () => {
    let n = 0;
    const o = new MutationObserver((r) => { n += r.length; });
    o.observe(document.documentElement, { attributes: true, childList: true, subtree: true });
    await new Promise((r) => setTimeout(r, 1000));
    const still = n; n = 0;
    const d = document.createElement('div'); d.textContent = 'x'; d.style.background = 'white';
    document.getElementById('content').appendChild(d);
    await new Promise((r) => setTimeout(r, 1000));
    return [still, n];
  });
  check('nothing happens on a page at rest, little for one new element', idle[0] === 0 && idle[1] <= 15, `changes: ${idle}`);

  await t.tab('Performance.enable');
  const cost = async () => Object.fromEntries((await t.tab('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const a = await cost();
  await t.ev(async () => {
    const box = document.createElement('div');
    box.innerHTML = '<div style="background:white;border:1px solid #ddd"><span>one</span> <b>two</b><p>three</p></div>'.repeat(1000);
    document.getElementById('content').appendChild(box);
    await new Promise((r) => setTimeout(r, 1500));
  });
  const b = await cost();
  const ms = Math.round((b.TaskDuration - a.TaskDuration) * 1000);
  check('4000 new elements at once take under half a second in all', ms < 500, ms + ' ms, layout and paint included');
  await t.close();
}

async function themeOff() {
  await settings({ mamTheme: false, mamHeatmap: false });
  const bare = await launch(false);
  for (const page of ['dashboard', 'lesson']) {
    const [off, plain] = [await load(page, 'current'), await load(page, 'current', { browser: bare })];
    const [x, y] = [await off.ev(() => T.portrait()), await plain.ev(() => T.portrait())];
    const diff = x.map((l, i) => [l, y[i]]).filter(([m, n]) => m !== n);
    check(`theme off: ${page} is exactly the site's own (${x.length} elements, attributes and all computed styles)`, x.length === y.length && !diff.length, diff.length ? diff[0].map((d) => String(d).slice(0, 300)) : undefined);
    await off.close(); await plain.close();
  }
  // Switched while the page is open.
  await settings({ mamHeatmap: false });
  const t = await load('lesson', 'current');
  const marks = () => t.ev(() => [...document.querySelectorAll('*')].filter((e) => e !== document.documentElement && [...e.attributes].some((a) => a.name.startsWith('data-ma-'))).length);
  const before = await marks();
  await settings({ mamTheme: false, mamHeatmap: false }); await sleep(200);
  const during = await marks();
  await settings({ mamHeatmap: false }); await sleep(200);
  check('switching the theme off removes every mark, on brings them back', before > 20 && during === 0 && await marks() === before, [before, during]);
  await t.close();
}

async function heatmap() {
  for (const side of ['right', 'left']) {
    for (const names of Object.keys(NAMES)) {
      await settings({ mamHeatmapSide: side });
      const t = await load('dashboard', names);
      await sleep(500);
      const h = await t.ev(() => { const r = document.getElementById('mam-heatmap'); return r && { prev: r.previousElementSibling?.id || null, next: r.nextElementSibling?.id, streak: r.querySelector('.mam-hm__stat-value').textContent }; });
      const placed = h && (side === 'right' ? h.prev === null && h.next === 'task-9001' : h.prev === 'courseFrame' && h.next === 'xpFrame');
      check(`heatmap: ${side}, ${names} names`, placed && h.streak === '8', h);
      if (side === 'left') {
        const cut = await t.ev(() => {
          const edge = document.querySelector('.mam-hm__wrap').getBoundingClientRect(), weeks = [...document.querySelectorAll('.mam-hm__days > :nth-child(7n + 1)')].map((c) => c.getBoundingClientRect());
          const shown = weeks.filter((w) => w.right > edge.left && w.left < edge.right);
          return { weeks: shown.length, cut: shown.filter((w) => w.left < edge.left - 0.5 || w.right > edge.right + 0.5).length, last: shown.at(-1) && weeks.at(-1).left === shown.at(-1).left };
        });
        check(`  only whole weeks, up to this one: ${names} names`, cut.weeks > 15 && cut.cut === 0 && cut.last, cut);
      }
      if (names === 'current') await t.shot('heatmap-' + side);
      await t.close();
    }
  }
  await settings(MACCHIATO);
  let t = await load('dashboard', 'random1', { empty: true });
  check('heatmap: also with no open tasks', await t.ev(() => { const r = document.getElementById('mam-heatmap'); return !!r && r.parentElement.nextElementSibling.textContent.includes('A Finished Lesson'); }));
  await t.close();
  t = await load('dashboard', 'current', { api: 426 });
  check('heatmap: silent when the site refuses', await t.ev(() => { const r = document.getElementById('mam-heatmap'); return !!r && !/error|fail|could|sorry|try/i.test(r.textContent); }));
  await t.close();
  check('heatmap: every request names the API version', log.length > 0 && log.every((v) => v === '3'), log.length + ' requests');
}

// Rules that must hold whatever the site does, over generated pages and changes.
async function generated() {
  for (const [seed, look] of [[1, MACCHIATO], [2, { mamPalette: 'fusion', mamText: 'white' }]]) {
    await settings(look);
    const t = await load('lesson', 'current');
    const r = await t.ev(async (seed) => {
      let x = seed; const rnd = (n) => (x = (x * 48271) % 2147483647) % n;
      const colour = () => rnd(3) ? `rgb(${rnd(256)}, ${rnd(256)}, ${rnd(256)})` : ['white', '#eee', '#333', 'transparent', 'rgb(240, 241, 242)', 'green'][rnd(6)];
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const root = document.createElement('div'); document.body.appendChild(root);
      const all = () => [...root.querySelectorAll('*')];
      const pick = () => { const a = all(); return a.length && rnd(8) ? a[rnd(a.length)] : root; };
      const css = document.createElement('style');
      css.textContent = Array.from({ length: 40 }, (_, i) => `.z${i} { ${rnd(3) ? 'background: ' + colour() + ';' : ''} ${rnd(2) ? 'color: ' + colour() + ';' : ''} ${rnd(3) ? '' : 'border: 1px solid ' + colour() + ';'} }`).join('\n');
      document.head.appendChild(css);
      const look = () => all().map((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.borderTopColor].join(); });
      let texts = 0, dim = [], white = 0, stale = 0, changed = 0;
      for (let round = 0; round < 60; round++) {
        for (let i = 0; i < 12; i++) {
          const e = pick(), what = rnd(5);
          if (what < 2 && all().length < 250) {
            const n = document.createElement(['div', 'span', 'b', 'label', 'button', 'p'][rnd(6)]);
            n.className = 'z' + rnd(40); if (rnd(3)) n.textContent = 'text'; e.appendChild(n);
          } else if (e === root) continue;
          else if (what === 2) e.className = 'z' + rnd(40);
          else if (what === 3) e.style.background = rnd(2) ? colour() : '';
          else if (what === 4 && !rnd(6)) e.remove();
        }
        await frames();
        for (const e of all()) {
          const bg = T.rgba(getComputedStyle(e).backgroundColor);
          if (bg[3] > 127 && Math.min(...bg.slice(0, 3)) >= 238) white++;
          if (![...e.childNodes].some((n) => n.nodeType === 3)) continue;
          texts++; const c = T.ratio(e); if (c < 4.499) dim.push([e.outerHTML.slice(0, 90), c.toFixed(2), getComputedStyle(e).color, T.behind(e).join()].join(' ~ '));
        }
        // Step by step must end where a fresh look at everything ends.
        if (round % 6 === 5) {
          const a = look();
          document.body.classList.toggle('other'); await frames();
          stale += look().filter((l, i) => l !== a[i]).length; changed += a.length;
        }
      }
      return { texts, dim: dim.length, first: dim[0], white, stale, compared: changed };
    }, seed);
    check(`generated changes ${seed}: text readable, no white, no stale marks`, r.texts > 1000 && !r.dim && !r.white && !r.stale, r);
    await t.close();
  }
}

const suites = {
  macchiato: () => readable('macchiato'), fusion: () => readable('fusion'),
  sameLook, lessonParts, questions, symbols, palettes, logo, noFlash, themeOff, heatmap, generated, quiet,
};

async function run(names) {
  try {
    main = await launch(true);
    for (const n of names) await suites[n]();
  } catch (e) { failed++; console.log('FAIL  ' + e.stack); }
  open.forEach((o) => o.browser.kill());
  await sleep(500);
  open.forEach((o) => fs.rmSync(o.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
}

// Everything: a few browsers side by side, then the one that measures time by itself.
async function runAll() {
  const child = (names) => new Promise((done) => {
    let out = '';
    const c = spawn(process.execPath, [__filename, ...process.argv.slice(2), ...names], { stdio: ['ignore', 'pipe', 'inherit'] });
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', (code) => { process.stdout.write(out); if (code) failed++; done(); });
  });
  await Promise.all([child(['macchiato']), child(['fusion']), child(['sameLook', 'lessonParts', 'noFlash', 'themeOff']), child(['heatmap', 'generated']), child(['questions', 'symbols']), child(['palettes', 'logo'])]);
  await child(['quiet']);
}

(async () => {
  const names = process.argv.slice(2).filter((a) => suites[a]);
  await (names.length ? run(names) : runAll());
  if (failed) console.log('FAILED'); else if (!names.length) console.log('all passed');
  process.exit(failed ? 1 : 0);
})();
