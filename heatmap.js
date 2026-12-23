// Activity heatmap for mathacademy.com/learn.
// Data layer and grid design ported from MA Grid (https://github.com/thaske/ma-grid), MIT (c) 2025 thaske.
(function () {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var THREE_YEARS_MS = 3 * 365 * DAY_MS;
  var MAX_PAGES = 1000;               // safety stop; three years is a few hundred
  var SLEEP_MS = 200;
  var PAD_STEP_MS = 2 * 60 * 60 * 1000;
  var MIN_STEP_MS = 60 * 1000;
  var MAX_PAD_MS = 28 * 60 * 60 * 1000; // no two time zones are further apart
  var MAX_REPEATS = 10;               // tasks a page may repeat before the cursor is tightened
  // The site refuses requests without its API version (426). Fixed on purpose:
  // the number names the answer format this code reads.
  var REQUEST = { credentials: 'include', headers: { 'X-Client-API-Version': '3' } };
  var OLD_KEY = 'mamActivities';   // 0.2.1 and older: one history for everyone. Read, never written.
  var HISTORY = 'mamHistory:';     // + account id: that account's complete history
  var RELOAD = 'mamReload:';       // + account id: a full load still under way
  var ACCOUNT_KEY = 'mamAccount';  // account whose history was last saved
  var STAT_DEFS = [
    ['streak', 'Current Streak'],
    ['longest', 'Longest Streak'],
    ['avg', 'Avg Daily XP'],
    ['avgSession', 'Avg Session XP'],
    ['max', 'Max Daily XP'],
    ['month', 'This Month XP'],
    ['bestMonth', 'Best Month XP'],
  ];

  // ---------- storage (chrome.storage.local, localStorage fallback for dev injection) ----------

  var hasChromeLocal =
    typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  var store = {
    all: function () {
      if (hasChromeLocal) {
        return new Promise(function (resolve) {
          chrome.storage.local.get(null, function (items) { resolve(items || {}); });
        });
      }
      var items = {};
      try {
        Object.keys(localStorage).forEach(function (k) {
          if (k.indexOf('mam') === 0) items[k] = JSON.parse(localStorage.getItem(k));
        });
      } catch (e) { /* unreadable — treat as empty */ }
      return Promise.resolve(items);
    },
    set: function (obj) {
      if (hasChromeLocal) {
        return new Promise(function (resolve) {
          chrome.storage.local.set(obj, resolve);
        });
      }
      try {
        Object.keys(obj).forEach(function (k) {
          localStorage.setItem(k, JSON.stringify(obj[k]));
        });
      } catch (e) { /* quota — nonfatal */ }
      return Promise.resolve();
    },
    remove: function (key) {
      if (hasChromeLocal) {
        return new Promise(function (resolve) {
          chrome.storage.local.remove(key, resolve);
        });
      }
      localStorage.removeItem(key);
      return Promise.resolve();
    },
  };

  // ---------- settings ----------

  function settings() {
    var s = window.__mamSettings;
    if (!s) {
      // Dev injection into a bare page: defaults + localStorage.mamSettings JSON override.
      var override = {};
      try { override = JSON.parse(localStorage.mamSettings || '{}'); } catch (e) {}
      s = override;
    }
    return Object.assign({}, window.__mamDefaults, s);
  }

  // ---------- dates ----------

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function dateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // Dates are built at noon: some time zones skip midnight when clocks change.
  // Parse yyyy-mm-dd as a LOCAL date (new Date('yyyy-mm-dd') would be UTC).
  function parseKey(key) {
    var p = key.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12);
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  }

  function mondayOf(d) {
    var x = startOfDay(d);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }

  // The day a task counts for: the site's own date, as written. Its trailing "Z"
  // is bogus (the time is the account's local time), so it is never converted.
  // Numbers are the epoch ms saved by 0.2.1 and older.
  function dayOf(completed) {
    if (typeof completed === 'number') return dateKey(new Date(completed));
    var m = typeof completed === 'string' && /^\d{4}-\d{2}-\d{2}/.exec(completed);
    return m ? m[0] : null;
  }

  function cutoffDay() {
    return dateKey(new Date(Date.now() - THREE_YEARS_MS));
  }

  // ---------- data layer (ported from MA Grid) ----------

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // The dashboard names its student in an inline script.
  function pageAccountId() {
    var scripts = document.querySelectorAll('script:not([src])');
    for (var i = 0; i < scripts.length; i++) {
      var m = /\bvar studentId\s*=\s*['"]?(\d+)/.exec(scripts[i].textContent);
      if (m) return m[1];
    }
    return null;
  }

  async function accountId() {
    var id = pageAccountId();
    if (id) return id;
    var res = await fetch('/api/users/current', REQUEST);
    if (!res.ok) throw new Error('users/current request failed: ' + res.status);
    var body = await res.json();
    var user = body && body.data && body.data.user;
    if (!user || user.id == null) throw new Error('users/current: no account id');
    return String(user.id);
  }

  async function fetchPage(before) {
    // ?minumum=200 (their spelling) makes the pages larger than the default.
    var url = '/api/previous-tasks/' + encodeURIComponent(before.toString()) + '?minumum=200';
    var res = await fetch(url, REQUEST);
    if (!res.ok) throw new Error('previous-tasks request failed: ' + res.status);
    var items = await res.json();
    // New shape: { result, error, data: { tasks: [...] } }. The old one was the bare list.
    if (items && items.data && Array.isArray(items.data.tasks)) items = items.data.tasks;
    if (!Array.isArray(items)) throw new Error('previous-tasks: expected a JSON array');
    return items;
  }

  // Page backwards through /api/previous-tasks, handing each page's unseen tasks
  // to onPage, until a task in `known`, the end of the history, the 3-year window
  // or the page cap. `from` carries on below a task fetched earlier.
  async function walk(known, from, onPage) {
    var oldest = from;
    var seen = {};
    if (from) seen[from.id] = true;
    var pad = 0;
    var floor = -MAX_PAD_MS; // the lowest pad not yet known to be too early
    var cutoff = cutoffDay();

    for (var page = 0; page < MAX_PAGES; page++) {
      if (page) await sleep(SLEEP_MS);
      // Read as this computer's local time, plus a second to include that task.
      var items = await fetchPage(oldest
        ? new Date(Date.parse(oldest.completed.replace(/Z$/, '')) + 1000 + pad)
        : new Date());
      var dated = items.filter(function (t) {
        return t && t.id != null && typeof t.completed === 'string' && dayOf(t.completed);
      });

      // The site's times are in the account's zone, which may not be this one, so
      // the cursor can miss. A page that repeats the oldest task so far proves
      // nothing was skipped. One that does not either landed too early (move
      // later) or, if it is all newer than that task, too late (move earlier).
      var late = false;
      if (oldest && !dated.some(function (t) { return t.id === oldest.id; })) {
        late = dated.length > 0 && dated.every(function (t) { return t.completed >= oldest.completed; });
        if (!late && pad < MAX_PAD_MS) {
          floor = pad + MIN_STEP_MS;
          pad += PAD_STEP_MS;
          continue;
        }
      }

      var fresh = dated.filter(function (t) { return !seen[t.id]; });
      // Many repeats also mean the cursor lands well after the oldest task (this
      // computer is west of the account's zone). Tighten it, or a whole page
      // could be repeats and look like the end of the history.
      if (late || dated.length - fresh.length > MAX_REPEATS) {
        var back = PAD_STEP_MS;
        while (back > MIN_STEP_MS && pad - back < floor) back /= 2;
        if (pad - back >= floor) {
          pad -= back;
          if (late || !fresh.length) continue;
        }
        // Never save a history with a hole in it.
        if (late) throw new Error('previous-tasks: could not page past ' + oldest.completed);
      }
      if (!fresh.length) break;
      var reachedKnown = fresh.some(function (t) { return known[t.id]; });
      fresh.forEach(function (t) {
        seen[t.id] = true;
        if (!oldest || t.completed < oldest.completed) oldest = { id: t.id, completed: t.completed };
      });
      await onPage(fresh, oldest);
      if (reachedKnown || dayOf(oldest.completed) < cutoff) break;
    }
  }

  // What to show for an account. Until its own history is complete, that is what
  // an older version saved (less tasks known to be another account's), overlaid
  // with what the full load has fetched so far.
  function historyFor(items, id) {
    if (items[HISTORY + id]) return items[HISTORY + id];
    var old = Object.assign({}, items[OLD_KEY]);
    Object.keys(items).forEach(function (key) {
      var other = key.indexOf(HISTORY) === 0 ? items[key]
        : key.indexOf(RELOAD) === 0 && key !== RELOAD + id ? items[key].tasks : {};
      Object.keys(other).forEach(function (taskId) { delete old[taskId]; });
    });
    return Object.assign(old, (items[RELOAD + id] || {}).tasks);
  }

  async function sync(onProgress) {
    var id = await accountId();
    var items = await store.all();
    var saved = items[HISTORY + id];
    var shown = historyFor(items, id);
    var reload = items[RELOAD + id] || { tasks: {}, oldest: null };
    var tasks = Object.assign({}, saved || reload.tasks);

    function add(fresh) {
      fresh.forEach(function (t) {
        tasks[t.id] = { id: t.id, pointsAwarded: Number(t.pointsAwarded) || 0, completed: t.completed };
      });
    }

    if (saved) {
      await walk(saved, null, add);
    } else {
      // Full load, saved page by page so leaving the dashboard does not restart it.
      // First what was finished since it began, saved only once it has caught up.
      if (reload.oldest) await walk(reload.tasks, null, add);
      await walk({}, reload.oldest, async function (fresh, oldest) {
        add(fresh);
        var progress = {};
        progress[RELOAD + id] = { tasks: tasks, oldest: oldest };
        progress[ACCOUNT_KEY] = id;
        await store.set(progress);
        onProgress(Object.assign({}, shown, tasks));
      });
      // Nothing came back: keep showing the old data and try again next time.
      if (!Object.keys(tasks).length) return shown;
    }

    // Drop entries that fell out of the 3-year window.
    var cutoff = cutoffDay();
    Object.keys(tasks).forEach(function (taskId) {
      if (!(dayOf(tasks[taskId].completed) >= cutoff)) delete tasks[taskId];
    });

    var toSave = {};
    toSave[HISTORY + id] = tasks;
    toSave[ACCOUNT_KEY] = id;
    await store.set(toSave);
    await store.remove(RELOAD + id);
    return tasks;
  }

  // ---------- aggregation ----------

  function levelFor(xp, s) {
    if (xp <= 0) return 0;
    if (xp >= Number(s.mamThHigh)) return 3;
    if (xp >= Number(s.mamThMed)) return 2;
    if (xp >= Number(s.mamThLow)) return 1;
    return 0;
  }

  function computeStats(daily, statsStart, today) {
    var totalXP = 0, maxXP = 0, dayCount = 0, activeDays = 0;
    var monthTotals = {};
    var longest = 0, run = 0;

    var d = new Date(statsStart);
    while (d <= today) {
      var key = dateKey(d);
      var xp = daily[key] || 0;
      totalXP += xp;
      if (xp > maxXP) maxXP = xp;
      dayCount++;
      var mk = key.slice(0, 7);
      monthTotals[mk] = (monthTotals[mk] || 0) + xp;
      if (xp > 0) { activeDays++; run++; if (run > longest) longest = run; } else { run = 0; }
      d.setDate(d.getDate() + 1);
    }

    var bestMonth = 0;
    Object.keys(monthTotals).forEach(function (mk2) {
      if (monthTotals[mk2] > bestMonth) bestMonth = monthTotals[mk2];
    });

    // Current streak: consecutive active days ending today, or ending yesterday
    // if today has no XP yet.
    var streak = 0;
    var check = new Date(today);
    if (!(daily[dateKey(check)] > 0)) check.setDate(check.getDate() - 1);
    while (check >= statsStart && daily[dateKey(check)] > 0) {
      streak++;
      check.setDate(check.getDate() - 1);
    }

    return {
      streak: streak,
      longest: longest,
      avg: dayCount > 0 ? Math.round(totalXP / dayCount) : 0, // mean over ALL days in range
      avgSession: activeDays > 0 ? Math.round(totalXP / activeDays) : 0, // active days only
      maxXP: maxXP,
      thisMonth: monthTotals[dateKey(today).slice(0, 7)] || 0,
      bestMonth: bestMonth,
    };
  }

  // ---------- DOM ----------

  var root = null;
  var els = null;
  var lastById = {};
  var refreshing = false;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function buildRoot() {
    root = el('div', 'mam-hm');
    root.id = 'mam-heatmap';

    var header = el('div', 'mam-hm__header');
    header.appendChild(el('div', 'mam-hm__title', 'Activity'));
    var btn = el('button', 'mam-hm__refresh', '↻');
    btn.type = 'button';
    btn.title = 'Refresh activity data';
    btn.addEventListener('click', function () { refresh(); });
    header.appendChild(btn);

    var stats = el('div', 'mam-hm__stats');
    var statRoots = {};
    var statValues = STAT_DEFS.map(function (def) {
      var stat = el('div', 'mam-hm__stat');
      var value = el('div', 'mam-hm__stat-value', '–');
      stat.appendChild(value);
      stat.appendChild(el('div', 'mam-hm__stat-label', def[1]));
      stats.appendChild(stat);
      statRoots[def[0]] = stat;
      return value;
    });

    var wrap = el('div', 'mam-hm__wrap');
    var months = el('div', 'mam-hm__months');
    var grid = el('div', 'mam-hm__grid');
    var wdays = el('div', 'mam-hm__wdays');
    // Monday-first rows: Monday=1, Wednesday=3, Friday=5.
    [['M', 1], ['W', 3], ['F', 5]].forEach(function (pair) {
      var wd = el('div', 'mam-hm__wday', pair[0]);
      wd.style.gridRow = String(pair[1]);
      wdays.appendChild(wd);
    });
    var days = el('div', 'mam-hm__days');
    grid.appendChild(wdays);
    grid.appendChild(days);
    wrap.appendChild(months);
    wrap.appendChild(grid);

    var footer = el('div', 'mam-hm__footer');
    var legend = el('div', 'mam-hm__legend');
    legend.appendChild(el('span', 'mam-hm__legend-text', 'Less'));
    for (var l = 0; l <= 3; l++) {
      legend.appendChild(el('div', 'mam-hm__cell mam-hm__cell--l' + l));
    }
    legend.appendChild(el('span', 'mam-hm__legend-text', 'More'));
    footer.appendChild(legend);

    var tooltip = el('div', 'mam-hm__tooltip');

    days.addEventListener('mouseover', function (e) {
      var cell = e.target && e.target.closest && e.target.closest('.mam-hm__cell');
      if (cell && days.contains(cell)) showTooltip(cell);
    });
    days.addEventListener('mouseout', function (e) {
      var cell = e.target && e.target.closest && e.target.closest('.mam-hm__cell');
      if (cell) hideTooltip();
    });

    root.appendChild(header);
    root.appendChild(stats);
    root.appendChild(wrap);
    root.appendChild(footer);
    root.appendChild(tooltip);

    els = { btn: btn, statValues: statValues, statRoots: statRoots, months: months, days: days, tooltip: tooltip };
  }

  function showTooltip(cell) {
    var tip = els.tooltip;
    var d = parseKey(cell.getAttribute('data-date'));
    var dateText = d.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    });
    tip.textContent = dateText + ' — ' + cell.getAttribute('data-xp') + ' XP';
    tip.style.display = 'block';

    var rootRect = root.getBoundingClientRect();
    var cellRect = cell.getBoundingClientRect();
    var left = cellRect.left - rootRect.left + cellRect.width / 2;
    var half = tip.offsetWidth / 2;
    left = Math.max(half + 4, Math.min(left, rootRect.width - half - 4));
    tip.style.left = left + 'px';
    tip.style.top = (cellRect.top - rootRect.top - 6) + 'px';
  }

  function hideTooltip() {
    if (els) els.tooltip.style.display = 'none';
  }

  function render() {
    if (!root || !els) return;
    var s = settings();
    var today = startOfDay(new Date());

    // The site dates tasks in the account's time zone, which can be a day or two
    // ahead of this computer's while travelling: count such a day as today.
    var latest = new Date(today);
    latest.setDate(latest.getDate() + 2);
    var tasks = Object.keys(lastById).map(function (id) {
      return { day: dayOf(lastById[id].completed), xp: Number(lastById[id].pointsAwarded) || 0 };
    });
    tasks.forEach(function (t) {
      if (t.day && t.day > dateKey(today) && t.day <= dateKey(latest)) today = parseKey(t.day);
    });
    var todayKey = dateKey(today);

    var startDate = null;
    if (typeof s.mamStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.mamStartDate)) {
      startDate = parseKey(s.mamStartDate);
      if (startDate > today) startDate = null;
    }
    var startKey = startDate ? dateKey(startDate) : null;

    // Daily XP totals; days before mamStartDate (and any future-dated noise) are ignored.
    var daily = {};
    tasks.forEach(function (t) {
      if (!t.day) return;
      if (startKey && t.day < startKey) return;
      if (t.day > todayKey) return;
      daily[t.day] = (daily[t.day] || 0) + t.xp;
    });

    // Stats range: startDate onward, or first activity onward when unset.
    var statsStart;
    if (startDate) {
      statsStart = startDate;
    } else {
      var keys = Object.keys(daily).sort();
      statsStart = keys.length ? parseKey(keys[0]) : today;
    }

    // Grid range: always the full trailing ~12 months (53 columns), like MA Grid.
    // mamStartDate only controls what counts: cells before it stay unhighlighted
    // (daily{} above already excludes them) and stats start there.
    var gridStart = mondayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364));
    // Extend through Sunday of the current week so the last column is complete
    // (perfect rectangle, like MA Grid) — future days render as empty cells.
    var totalDays = Math.round((today - gridStart) / DAY_MS) + 1;
    totalDays += (7 - (totalDays % 7)) % 7;
    var cols = Math.floor((totalDays - 1) / 7) + 1;

    els.days.textContent = '';
    els.months.textContent = '';
    els.months.style.gridTemplateColumns = 'repeat(' + cols + ', 10px)';
    hideTooltip();

    var frag = document.createDocumentFragment();
    var d = new Date(gridStart);
    var lastMonth = -1;
    var lastLabel = null;
    var lastLabelCol = -1;

    for (var i = 0; i < totalDays; i++) {
      var col = Math.floor(i / 7);
      var row = i % 7; // gridStart is a Monday, so row 0 = Monday
      var key = dateKey(d);
      var xp = daily[key] || 0;

      var future = key > todayKey;
      var cell = el('div', 'mam-hm__cell mam-hm__cell--l' + (future ? 0 : levelFor(xp, s)));
      cell.style.gridRow = String(row + 1);
      cell.style.gridColumn = String(col + 1);
      cell.setAttribute('data-date', key);
      cell.setAttribute('data-xp', String(xp));
      frag.appendChild(cell);

      // Month labels over the column of each month's first Monday; drop the
      // previous label when a new one lands within 3 columns (collision).
      if (row === 0 && d.getMonth() !== lastMonth) {
        if (lastLabel && col - lastLabelCol < 3) els.months.removeChild(lastLabel);
        var label = el('div', 'mam-hm__month',
          d.toLocaleDateString('en-US', { month: 'short' }));
        label.style.gridRow = '1';
        label.style.gridColumn = String(col + 1);
        els.months.appendChild(label);
        lastMonth = d.getMonth();
        lastLabel = label;
        lastLabelCol = col;
      }

      d.setDate(d.getDate() + 1);
    }
    els.days.appendChild(frag);

    var st = computeStats(daily, statsStart, today);
    var v = els.statValues;
    v[0].textContent = String(st.streak);
    v[1].textContent = String(st.longest);
    v[2].textContent = String(st.avg);
    v[3].textContent = String(st.avgSession);
    v[4].textContent = String(st.maxXP);
    v[5].textContent = String(st.thisMonth);
    v[6].textContent = String(st.bestMonth);

    var shown = settings().mamStatsShown || {};
    STAT_DEFS.forEach(function (def) {
      els.statRoots[def[0]].style.display = shown[def[0]] === false ? 'none' : '';
    });

    // In the narrow sidebar the full-year grid overflows and scrolls; start it
    // at the right edge so the most recent weeks (and today) are visible.
    if (root.classList.contains('mam-hm--sidebar')) {
      var wrapEl = root.querySelector('.mam-hm__wrap');
      if (wrapEl) {
        wrapEl.style.marginRight = '';
        wrapEl.scrollLeft = wrapEl.scrollWidth;
        // Seldom a whole number of weeks wide: give up the few pixels in which
        // the first week would be cut through.
        var edge = wrapEl.getBoundingClientRect().left;
        for (var c = 0; c < els.days.children.length; c += 7) {
          var week = els.days.children[c].getBoundingClientRect();
          if (week.right <= edge) continue;
          if (week.left < edge - 0.5) {
            wrapEl.style.marginRight = (week.right + 2 - edge) + 'px'; // 2: the gap
            wrapEl.scrollLeft = wrapEl.scrollWidth;
          }
          break;
        }
      }
    }
  }

  // ---------- sync + render ----------

  function show(byId) {
    lastById = byId;
    render();
  }

  function refresh() {
    if (refreshing) return Promise.resolve();
    refreshing = true;
    if (els) {
      els.btn.disabled = true;
      els.btn.classList.add('mam-hm__refresh--busy');
    }
    return sync(show)
      .then(show)
      .catch(function (e) {
        console.warn('[mam-heatmap] sync failed:', e);
      })
      .then(function () {
        refreshing = false;
        if (els) {
          els.btn.disabled = false;
          els.btn.classList.remove('mam-hm__refresh--busy');
        }
      });
  }

  window.__mamHeatmapRefresh = refresh;

  // ---------- mount ----------

  function unmount() {
    var existing = document.getElementById('mam-heatmap');
    if (existing) existing.remove();
    root = null;
    els = null;
  }

  // Where the card mounts, per the mamHeatmapSide setting:
  //   'right' → top of the task feed, the default.
  //   'left'  → into the sidebar, right after the course-progress
  //             box (#courseFrame) — MA Grid's "sidebar" placement. The card's
  //             max-width:100% lets it shrink to the ~350px column; the grid
  //             wrap keeps full-size cells and scrolls horizontally.
  // Both columns lost their names (#sidebar, #incompleteTasks) in December 2026;
  // what they hold and what comes before them did not.
  function anchorFor(side) {
    if (side === 'left') {
      var course = document.getElementById('courseFrame');
      return document.getElementById('sidebar') || (course && course.parentElement);
    }
    var feed = document.getElementById('incompleteTasks');
    if (feed) return feed;
    var card = document.querySelector('div[id^="task-"]:not(.taskCompleted, #taskAnswersFrame *)');
    if (card) return card.parentElement;
    // Nothing to do: the empty feed follows this frame.
    var before = document.getElementById('taskAnswersFrame');
    return before && before.nextElementSibling;
  }

  function sideOf(s) {
    return (s || settings()).mamHeatmapSide === 'left' ? 'left' : 'right';
  }

  function mountInto(anchor, side) {
    buildRoot();
    if (side === 'left') {
      root.classList.add('mam-hm--sidebar');
      var courseFrame = document.getElementById('courseFrame');
      if (courseFrame && courseFrame.parentElement === anchor) {
        anchor.insertBefore(root, courseFrame.nextSibling);
      } else {
        anchor.insertBefore(root, anchor.firstChild);
      }
    } else {
      anchor.insertBefore(root, anchor.firstChild);
    }
  }

  function tryMount() {
    if (location.pathname !== '/learn' || !settings().mamHeatmap) {
      unmount();
      return;
    }
    var side = sideOf();
    var anchor = anchorFor(side);
    if (!anchor) return;
    if (root && root.parentElement === anchor) return; // already in place

    unmount(); // clear any stale node (incl. one left in the other column)
    mountInto(anchor, side);

    // Render from cache immediately, then sync and re-render.
    store.all().then(function (items) {
      show(historyFor(items, pageAccountId() || items[ACCOUNT_KEY]));
      refresh();
    });
  }

  function onSettingsChanged() {
    if (location.pathname !== '/learn' || !settings().mamHeatmap) {
      unmount();
      return;
    }
    // Same column → just re-render (stat toggles, thresholds, start date).
    if (root && root.parentElement === anchorFor(sideOf())) { render(); return; }
    tryMount(); // side changed or not yet mounted → (re)mount in the right spot
  }

  function init() {
    if (location.pathname !== '/learn') return;
    document.addEventListener('mam-settings', onSettingsChanged);
    tryMount();
    if (root) return;

    // Anchor (feed or sidebar) not in the DOM yet: watch (bounded).
    var observer = new MutationObserver(function () {
      if (anchorFor(sideOf())) {
        tryMount();
        if (root) observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(function () { observer.disconnect(); }, 30000);
  }

  init();
})();
