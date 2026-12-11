# Plan — 1.7.4: bound the keep/ban lists in settings

## Problem

`#keep-list` / `#ban-list` in the settings sheet render every id as a row with no height bound, so
a long keep list stretches the Randomizer pane and pushes lists, click behaviour and the reset
controls out of reach. The sheet already scrolls a pane; each list needs its own scroll so the
panel stays a fixed, usable block.

## Change (settings.css only)

- `.keep-list` becomes a bounded scroll box: `max-height: 220px`, `overflow-y: auto`,
  `overscroll-behavior: contain`, `scrollbar-width: thin`, `scrollbar-color` from `--acc` (same
  recipe as `.pane-wrap`/`.queue-list`), and the `::-webkit-scrollbar` rules extended to it
  (8 px thumb, transparent track, rounded, accent on hover).
- Rows keep their height (`flex: none`), so a short list is unaffected; an empty list stays hidden
  as today.
- `@media (max-width: 760px)`: `max-height: 180px` so the single-column layout still shows the
  rest of the pane.
- Optional affordance: a `mask-image` fade at the bottom edge only when scrollable is *not* worth
  the complexity — skip it.

## Verification

- Harness: seed `ra_keep_v1`/`ra_ban_v1` with ~30 ids, open Settings → Randomizer: each list is at
  most 220 px tall and scrolls internally, the rest of the pane stays reachable, the themed thumb
  follows `--acc`, empty state unchanged.
- `node --check` not needed (CSS), run the suite + build 1.7.4, CHANGELOG line, commit.

Owner: one subagent on `settings.css`; parent integrates and verifies.
