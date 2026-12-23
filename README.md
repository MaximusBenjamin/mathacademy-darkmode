# MathAcademy Macchiato

Catppuccin Macchiato theme + activity heatmap for [mathacademy.com](https://mathacademy.com),
as a single Chrome/Brave MV3 extension. Replaces the Dark Reader per-site fix
and the MA Grid extension with one integrated, configurable package.

## Features

- **Full dark theme** — flat grey surfaces, mauve headings, blue links,
  themed buttons, progress bars, leaderboard, league popup. Two palettes,
  "Fusion Gray" (default) and Catppuccin Macchiato, and three text colours.
- **Cleaner task cards** — lock/checkmark images replaced with glyphs;
  task types color-coded (Lesson = blue, Review = green, Multistep = peach,
  Assessment = mauve, Diagnostic = teal) via a colored label and left edge.
- **Math graphics dark-mode** — invert + hue-rotate + screen-blend so axes/labels
  turn light while curve colors and the page background stay seamless.
- **Activity heatmap** (ported from [MA Grid](https://github.com/thaske/ma-grid),
  MIT) — green levels, streak/XP stats, monthly XP stats, and a
  **start date** setting: stats count from that day and earlier cells stay
  blank. The grid always shows the last 12 months. Days are the ones Math
  Academy records, and history is kept separately for each account.

## Install (Brave/Chrome)

1. `brave://extensions` (or `chrome://extensions`)
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this folder
4. Disable Dark Reader for mathacademy.com and remove/disable MA Grid to avoid
   double-theming.

Settings: extension icon → Options (theme, palette, text color, heatmap and its
position, stats shown, start date, level thresholds, hide native weekly XP
widget, clear cache).

## Files

| file        | role                                                        |
|-------------|-------------------------------------------------------------|
| theme.css   | the whole theme, both palettes (gated on `html:not([data-mam-off])`) |
| heatmap.css | heatmap card styles                                         |
| defaults.js | default settings, shared by settings.js and the options page |
| settings.js | document_start: reads storage, stamps `<html>` attributes   |
| app.js      | marks light surfaces, hard to read text, task cards and coloured maths for theme.css |
| test/       | `node test/run.js`: the extension on saved pages in a headless browser |
| heatmap.js  | data sync from `/api/previous-tasks` + grid render          |
| options.*   | settings UI (`chrome.storage.sync`)                         |

See `SPEC.md` for the internal contract.

## Licence

MIT, see `LICENSE`. The bundled [Inter](https://github.com/rsms/inter) font is
under the SIL Open Font License 1.1, see `fonts/OFL.txt`.
