# MathAcademy Macchiato — internal contract

MV3 extension, plain JS/CSS, no build step, loaded unpacked. All files at repo root.

## Palette (CSS custom properties, defined once in theme.css, only while the theme is on)

```
--ctp-base:#303030; --ctp-mantle:#2a2a2a; --ctp-crust:#232323;
--ctp-surface0:#383838; --ctp-surface1:#454545; --ctp-surface2:#565656;
--ctp-overlay0:#6e6e6e; --ctp-subtext0:#a5adcb; --ctp-text:#cad3f5;
--ctp-lavender:#b7bdf8; --ctp-blue:#8aadf4; --ctp-mauve:#c6a0f6;
--ctp-green:#a6da95; --ctp-red:#ed8796; --ctp-peach:#f5a97f;
--ctp-yellow:#eed49f; --ctp-teal:#8bd5ca;
```

These are the default, "Fusion Gray". `data-mam-palette="macchiato"` replaces the greys:

```
--ctp-base:#24273a; --ctp-mantle:#1e2030; --ctp-crust:#181926;
--ctp-surface0:#363a4f; --ctp-surface1:#494d64; --ctp-surface2:#5b6078;
--ctp-overlay0:#6e738d;
```

## Settings (chrome.storage.sync keys + defaults)

The defaults live in one place, `defaults.js` (`window.__mamDefaults`).

| key            | default | meaning                                            |
|----------------|---------|----------------------------------------------------|
| mamTheme       | true    | apply theme.css                                    |
| mamPalette     | "fusion" | Fusion Gray, or "macchiato". Default until 0.2.3: macchiato; the options page stores only what is changed, so an untouched palette follows the default |
| mamText        | "catppuccin" | or "white" / "warm"                           |
| mamHeatmapSide | "right" | "right" = main feed, "left" = sidebar              |
| mamHeatmap     | true    | render heatmap on /learn                           |
| mamStartDate   | ""      | ISO `yyyy-mm-dd`; stats ignore days before it and earlier cells render unhighlighted — the grid itself always spans the trailing 12 months |
| mamThLow       | 1       | XP >= this → level 1 cell                          |
| mamThMed       | 15      | XP >= this → level 2 cell                          |
| mamThHigh      | 30      | XP >= this → level 3 cell                          |
| mamHideXpFrame | false   | hide the site's native weekly XP widget            |
| mamStatsShown  | streak,longest,avgSession,month on | object {streak,longest,avg,avgSession,max,month,bestMonth: bool} — which heatmap stats render |

`settings.js` (document_start) is the single settings authority: it reads sync
storage, stamps `document.documentElement`:

- `data-mam-off` present ⇔ mamTheme false (theme.css gates everything on
  `html:not([data-mam-off])`)
- `data-mam-hide-xp` present ⇔ mamHideXpFrame true
- `data-mam-palette="macchiato"` / `data-mam-text="white|warm"`, absent for the defaults

It also sets `window.__mamSettings` (plain object with the keys above) in the
content-script world and dispatches `document` CustomEvent `"mam-settings"`
after any `chrome.storage.onChanged`. `heatmap.js` reads `window.__mamSettings`;
when absent (dev injection into a bare page) it falls back to defaults +
`localStorage.mamSettings` JSON override.

## Activity cache (chrome.storage.local)

- `mamHistory:<studentId>`: one account's complete history, an object keyed by
  task id → `{ id, pointsAwarded, completed }`. `completed` is the site's string,
  untouched: the account's local time with a bogus trailing "Z". A task's day is
  its first 10 characters, never converted.
- `mamReload:<studentId>`: `{ tasks, oldest }`, a full load still under way,
  saved after every page and removed once the history is saved.
- `mamAccount`: the account whose history was saved last (first paint if the page
  does not name one).
- `mamActivities`: written by 0.2.1 and older (epoch ms, one store for everyone).
  Never written now; shown until an account's own history is complete.
- "Clear activity cache" removes all of them.

The account is `var studentId = N` from the dashboard's inline script, else
`GET /api/users/current` (`data.user.id`).

Sync: page backwards via `GET /api/previous-tasks/{encodeURIComponent(cursor)}`
(same-origin, `credentials:'include'`, header `X-Client-API-Version: 3`, tasks in
`data.tasks`, about 40–60 a page). The site compares the cursor as an exact
moment but writes times in the account's zone, so the next cursor is aimed at the
oldest task and moved until the page repeats it (nothing skipped). Stop on no
unseen task, on a task already saved (incremental sync), after 3 years or 1000
pages; 200 ms between pages. A failed page saves no history, and nothing is shown
to the user. (Ported from MA Grid, MIT — see LICENSE.)

## Heatmap DOM (plain DOM, NO shadow root, so theme.css/heatmap.css apply)

```
div#mam-heatmap.mam-hm
  .mam-hm__header
    .mam-hm__title            "Activity"
    .mam-hm__refresh          button, "↻"
  .mam-hm__stats              7 × .mam-hm__stat (mamStatsShown hides some)
    .mam-hm__stat > .mam-hm__stat-value + .mam-hm__stat-label
      (Current Streak, Longest Streak, Avg Daily XP, Avg Session XP,
       Max Daily XP, This Month XP, Best Month XP — from mamStartDate onward)
  .mam-hm__wrap
    .mam-hm__months > .mam-hm__month          (inline grid-column)
    .mam-hm__grid
      .mam-hm__wdays > .mam-hm__wday          (M, W, F)
      .mam-hm__days  > .mam-hm__cell.mam-hm__cell--l{0|1|2|3}
                       (inline gridRow/gridColumn, data-date="yyyy-mm-dd",
                        data-xp="N")
  .mam-hm__footer
    .mam-hm__legend           "Less" + 4 cells + "More"
  .mam-hm__tooltip            one absolutely-positioned div, shown on cell hover
```

Mount: on `location.pathname === "/learn"` only, inserted as first child of
the task feed (`#incompleteTasks`, else the parent of the first open
`div#task-<n>`, else what follows `#taskAnswersFrame`), or after `#courseFrame`
in its column (mamHeatmapSide "left"). Heatmap level colors in heatmap.css, theme on:
`--mam-l0:var(--ctp-surface0); --mam-l1:#4a5f50; --mam-l2:#74a07a; --mam-l3:var(--ctp-green);`
Card: background var(--ctp-mantle), 1px border var(--ctp-surface0), radius 6px.

## Site fixes contract (theme.css)

- Task-type badges: `app.js` stamps
  `data-ma-type="lesson|review|multistep|assessment|diagnostic"`
  on each task card (parent of `.taskHeader`, now `[data-ma-header]`). Type label = the DIRECT-CHILD
  first span: use `.taskHeader > span:first-of-type` (nested XP spans must NOT
  match — this was the dot-misalignment bug).
- Marks for everything without a lasting name. Since 2026-12-23 the site gives
  most classes and ids numbers (`c1111`, `i1131`) that can change with any
  release: never write one into the code. Use ids that still mean something
  (`task-<n>`, `courseFrame`, …), the structure around them, and otherwise these
  marks, which `app.js` sets by how an element looks:
  - `data-ma-bg`: `card` (white → mantle), `raised` (light grey → surface0),
    `icon` (small picture button, inverted), `paper` (dark drawing or canvas on a
    card we darkened, white behind it)
    `chosen` (dark grey letter of the chosen answer → blue)
  - `data-ma-line`: `soft` / `edge` (on surface0 or around an open list) / `strong`;
    `data-ma-shadow`
  - `data-ma-maths` on a formula's svg, found by MathJax's structure: `accent`
    (palette colours), `author` (on a surface that stays light), `plain` (text
    colour only, where accents are hard to read); its parts have `data-ma-ink`
    (accent name) or `data-ma-box`
  - `data-ma-text="<palette name>"`: text under 4.5:1, red/green text of the
    site's own (right/wrong), and its greys (`subtext0`)
  - `data-ma-logo` and `--ma-logo` on the site's logo: its own mask, so that the
    white background goes
  - `data-ma-header`: the header row of a task card
  - `data-ma-read`, `data-ma-still`: there only while app.js reads and sets colours
  Left alone: pictures, svg, canvas, video, white sheets that are mostly a
  drawing, and every tinted background (right, wrong, selected, leagues); only
  the text on those is made readable.
  New nodes, changed `class`/`style` and what the pointer enters are checked in
  the next animation frame, before painting. Theme off: no marks at all.
- Coloured maths: `app.js` stamps `data-ma-ink="<palette name>"` on dark colours
  and `data-ma-box` on light highlight boxes, only inside `.mjpage` SVG and on
  `mjx-mstyle`.
- League hover popup: `#leagueLevels` needs explicit mantle background.
- Promotion/demotion arrows: hide `td > img[src*="promotion-arrow"]` /
  `td > img[src*="demotion-arrow"]`; substitute `td:has(> img[src*="promotion-arrow"])::after`
  content "▲" green / "▼" red.
- Images: `img[src*="/graphics/"], img.logo` get
  `filter: invert(1) hue-rotate(180deg); mix-blend-mode: screen;`
