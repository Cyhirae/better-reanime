# Plan — 1.7.0: latest-episode fix + a real settings menu

## A. Latest Episodes queued episode 1 instead of the latest episode

**Verified cause** (guest `/home` is enough to reproduce): the Latest Episodes rail renders
`<a href="/watch/<animeId>?ep=latest">`. `watchFromHref()` keeps the raw query, `Number('latest')` is
`NaN`, and the item is stored with `ep: 1`. The card itself carries no episode number in the DOM
(only the score/SUB/DUB/total badges).

**Source of truth**: `GET /api/v1/home/latest-aired?limit=60` (public, same list the rail renders)
returns `data[].anime_id` + `data[].episode.episode_number`. Fallback per title:
`GET /api/v1/anime/<id>` → `last_episode`, else `episodes_total` (or the sub/dub counts).

**Fix**
- `watchFromHref()` returns `latest: true` when `ep` is not a positive integer; never silently 1.
- On click, `addEpisodeFromCard()` resolves `latest` before storing:
  1. one cached `/home/latest-aired` request (60s), matched by `anime_id`;
  2. per-title `/anime/<id>` (`last_episode` → fallback counts);
  3. if nothing resolves, toast “couldn’t work out the latest episode” and do **not** queue 1.
- Button tooltip/aria becomes “Queue the latest episode” for these cards; the toast names the number.
- Tests: `watchFromHref('…?ep=latest')` → `{ latest: true }`; resolver returns 7 from a stubbed
  latest-aired response, falls back to `last_episode`, and refuses to guess.

## B. Settings: no icon popup, one roomy menu opened from the site

**Today**: `action.default_popup` opens a 340 px popup; the header gear opens the same file in a
340×480 iframe.

**Target**: the toolbar icon stops opening a popup; settings live in one panel that opens from the
site's own **Settings** button (`button.bn-item`, text “Settings”, present in the bottom bar and in
the desktop HUD nav), from the header gear, and from the toolbar icon.

**New files**
- `settings.html` / `settings.js` / `settings.css` — the panel surface. Left rail + content pane,
  max 940×660, live-themed from `lib/theme.js`, switches from `lib/features.js`.
  - **Randomizer**: formats, filters, minimum rating, genres, discovery switches (airing, dub,
    gems, keep-only), runtime, deep-cut slider, keep/ban counts, click behaviour, reset.
  - **Themes & page**: animations, official + unofficial theme grids with large swatches, skin
    switches (seasonal, dim, 18+ blur, compact grid, palette colours).
  - **Queue**: items with cover/ep/lang, remove, clear, play/stop (messages to the host page),
    remaining count.
  - **About**: version, shortcuts, one-line description.
- `settings-host.js` / `settings-host.css` — content script (same entry as `random.js`/`queue.js`):
  renders the dimmed overlay + iframe, Esc/backdrop close, `window.__raSettings.open(section)`,
  and a capture-phase click handler on the site's Settings entry that opens the panel instead of
  navigating. Honours `?ra=settings` for the icon path.

**Changed**
- `manifest.json`: drop `action.default_popup`; add `background.service_worker` (`background.js`)
  whose `action.onClicked` finds a reanime tab and messages it (else opens
  `https://reanime.cz/home?ra=settings`); add `settings.html` to `web_accessible_resources`.
- `random.js`: the gear calls `window.__raSettings.open()` instead of loading the old popup iframe;
  the old framed popup wiring goes away.
- `popup.html` / `popup.js` are removed; their settings move into the panel.
- `tools/build.mjs` allowlist gains `settings.html`, `settings.js`, `settings.css`,
  `settings-host.js`, `settings-host.css`, `background.js`; drop `popup.*`.
- Version 1.7.0, CHANGELOG, README, harness preview link.

**Acceptance**
- Latest Episodes: the stored item equals the episode the card advertises (EP 7 for a
  `?ep=latest` card whose anime is at episode 7); the queue panel and playback land on it.
- Icon click never opens a popup; it opens/focuses reanime and shows the panel.
- Site Settings button opens the panel, Esc closes it, the panel follows the current theme, and
  every setting round-trips through `chrome.storage`.
- `node --test tests/`, `node --check`, `node tools/build.mjs` clean; harness screenshots for both.
