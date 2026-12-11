# Plan — 1.6.1: queue placement + theming, and folding the Extras tab away

Reported after 1.6.0 (screenshots: quick search, two mismatched queue buttons, the picker's DUB
tags, a broken Continue Watching play plate). Work is split across three agents with **disjoint
file ownership**; the parent integrates, verifies in the harness and on the live site, and commits.

## What is broken / missing

| # | Report | Cause (verified) | Owner |
| --- | --- | --- | --- |
| 1 | Queue buttons don't match the skins | `.rq-add` is one neutral dark disc; skins have their own watchlist-disc idiom and their button rules can out-specify ours (squared in manga, wrong accent elsewhere) | A |
| 2 | No queue button on **Latest Episodes** cards | those cards link to `/watch/<animeId>?ep=N` (site's own watch href builder), not `/anime/<id>`, so the scanner never matches. The wanted action is "queue this episode", not the picker | A |
| 3 | No queue button in the **quick search** window | rows are `li.search-row[role="option"][aria-label="<title>"]` with `img` + `h3[data-anime-title]`, **no anchor and no id** | A |
| 4 | Picker shows **DUB** on rows while SUB is selected | `renderList()` appends an informational "Dub" tag when `ep.dubbed && lang === 'sub'`; reads as the wrong language | A |
| 5 | Continue Watching **play plate** broken on some skins | the skin rules that decorate `a[class*="group/cw"] [class*="bg-black/50"] > button` (sakura et al.) paint the plate with a motif and strip the play glyph; verified in the harness: faint ring, no triangle | B |
| 6 | Most **skin extras do nothing** on the real site | dim overlay stacking (`body::after` z-30 vs. site layers), compact-grid selector, 18+ marking (needs `/watch/` cards too), auto theme skipped entirely when the stored theme is `default`, palette skin attribute | B |
| 7 | **Extras tab** should not exist | dice switches belong in **Random**, skin switches in **Themes** | C |

## Facts the agents need

- Cards that must get a **single-episode** queue button: `a[href*="/watch/"]` — parse
  `animeId` from the path and `ep` / `lang` from the query (`watchHref` in the site builds
  `/watch/<id>?ep=<n>&lang=<lang>`).
- Quick-search rows: `li.search-row[role="option"]` inside the dialog, `aria-label` is the title,
  cover is an `<img>`, meta is `TV · 1999`. Resolve the id on click with
  `/api/v1/search?q=<title>&limit=5`, match the result whose `title.romaji|english` equals the row's
  `data-anime-title`/`aria-label` (case-insensitive, fall back to the first result).
- The queue storage/model and the picker are in `queue.js`; the button/chrome CSS in `queue.css`.
  Themes are per-skin files plus shared `themes/base.css`, `pages.css`, `extras.css`, `apply.js`.
- The feature registry is `lib/features.js` (read-only for this round) and the popup renders it.
- Repo: `C:\Users\leevi.jermoranta\OneDrive - Bravedo\Documents\BetterReanime\better-reanime` —
  plain Node, no package.json: `node --check <file>` and `node --test tests/`.

## Agent scopes (disjoint files)

**A — queue (`queue.js`, `queue.css`)**
1. Skin-aware queue button: one block per skin id under `html[data-bra-theme="…"]`, matching that
   skin's watchlist disc (radius, border, background, hover, motif) and a neutral fallback for
   `default` / official skins. Geometry must survive skin button rules (specificity or `!important`
   on size/radius/position where needed).
2. Extend the scanner: `/watch/` cards get a **direct** add (no picker) that stores one item with
   `id`, `ep`, `lang`, title/cover from the card; keep the picker on `/anime/` cards.
3. Search-window rows: inject the same button into `li.search-row`, resolve the title → id, then
   open the picker. Must work while the queue is playing.
4. Remove the per-row language tag from the picker (keep Filler / Recap / Unavailable).
5. Keep all 1.6.0 behaviour (storage shape, autonext override, tests green).

**B — skins/extras (`themes/*.css`, `themes/extras.css`, `themes/apply.js`)**
1. Fix the Continue Watching play plate (and the poster play plate) on every affected skin: keep the
   skin's motif but the glyph must stay visible, sized and centred; verify against `v1.5.0` to see
   what changed.
2. Make the skin extras actually land on the live DOM:
   - dim: overlay above the site's content (check stacking contexts), still below the header;
     exclude `/watch/`.
   - compact grid: target the real grid containers (Tailwind `grid-cols-*` classes and the
     `grid grid-cols-2 …` markup the site renders).
   - 18+ blur: mark `a[href*="/watch/"]` cards too, keep the cache, and don't blur when the feature
     is off.
   - seasonal auto theme: apply when the switch is on regardless of the stored skin, with a way
     back (`Site default` + switch off = no skin).
   - palette skin: verify the generated style and `data-bra-theme="custom"` on the real page.

**C — popup (`popup.html`, `popup.js`)**
1. Delete the **Extras** tab; move the dice switches into **Random**, the skin switches into
   **Themes** (own panels, same controls, same storage through `lib/features.js`).
2. Keep autosave, gating (panels hide when their switch is off), the framed-mode height report and
   the three-tab → two-tab layout.

## Acceptance

- `node --test tests/` green; `node --check` on every touched file; `node tools/build.mjs` clean.
- Harness: queue button looks native in default, sakura, matsuri, momiji, hatsumode, cyberpunk,
  manga, ghibli; picker has no language tags; CW play glyph visible in every skin; extras switches
  visibly change the page; popup shows two tabs with the switches in the right place.
- Live site: `/watch/` and quick-search injection verified by scripted probes (search rows, watch
  cards), extras attributes/styles checked on a public page.
