# Plan — 1.7.1: latest-episode language, no duplicate dice toggles, themed scrollbars

## A. Latest Episodes: choose Sub or Dub

**Report**: latest-episode adds land on dub; there is no way to choose.

**Fact**: the rail's cards are `/watch/<id>?ep=latest` with **no** `lang` param, so
`watchFromHref()` returns `lang: 'sub'` and that is what gets stored. Whatever plays as dub comes
from the site's own default on the watch page (or a stale pick), not from the queue item. Either
way the queue should carry an explicit language.

**Change**
- `lib/theme.js`: `DEFAULTS.latestLang = 'sub'`; `normalize()` coerces it to `sub | dub`.
- `queue.js`: when an add comes from a `latest` link, read the stored `settings` and use
  `settings.latestLang` for the queue item (instead of the href's absent lang). Pure helper
  `pickLatestLang(settings)` so it is testable; toast stays "EP n queued".
- `settings.html` / `settings.js`: **Queue** pane gains "Latest episodes" with a **Sub / Dub**
  segment bound to `settings.latestLang` (autosaved with the rest of the picker settings).
- `tests/queue.test.js`: `pickLatestLang` defaults to sub, honours `dub`, ignores junk.

Owner: agent-queue (`lib/theme.js`, `queue.js`, `tests/queue.test.js`).

## B. Drop the duplicate "Dice features" toggles

The Randomizer pane renders every `dice` registry feature as a switch, duplicating the Discovery
checkboxes above it and gating them twice (`featOn(...) && settings.x` in `roll()`).

**Change**
- Remove the **Dice features** panel from `settings.html` and its rendering from `settings.js`.
- The Discovery checkboxes become the single control for `airingOnly`, `preferDub`, `hiddenGems`,
  `keepOnly`: each click writes both the picker setting and the feature registry.
- `genreRoll`, `runtimeBudget`, `banKeep` lose their switches and stay as the registry's defaults
  (on) — the genres panel, runtime chips and lists panel are always visible.
- At boot, sync those four registry values to the stored picker settings so `roll()`'s
  `featOn(...) && settings.x` cannot disagree.
- Skins switches stay exactly as they are.

Owner: agent-settings `settings.html`, `settings.js`, `settings.css`.

## C. Themed scrollbars in the settings sheet

The sheet's scroll rail is the browser default (bright white on dark skins). Style it from the
active theme's tokens, so all ten themes inherit it:
- `.pane-wrap` + `.queue-list`: `::-webkit-scrollbar` width 10px, transparent track, rounded thumb
  in `color-mix(var(--acc) 38%, transparent)` → `--acc` on hover, `scrollbar-width: thin` and
  `scrollbar-color` for Gecko.
- Keep `color-scheme: dark` on `body` so form controls stay dark.

Owner: agent-settings (same files).

## Verification (parent)

- `node --check` on touched files, `node --test tests/` (expect 22+), `node tools/build.mjs` →
  1.7.1 zips.
- Harness at 127.0.0.1: Queue pane shows Sub/Dub and persists; Randomizer has no Dice features
  panel; Discovery chip flips the registry (`ra_features_v1`); scrollbar renders accent in sakura
  and default themes.
- Version 1.7.1, CHANGELOG entry, commit.
