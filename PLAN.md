# Plan — 1.6.0: episode queue + toggleable extras

Two workstreams in one release:

1. **Queue** (new, always on): add episodes of any anime to a personal queue from browse cards and
   search results, see the queue from its own header button, play it, and have the watch page follow
   the queue instead of Re:ANIME's own auto-next.
2. **Extras** (new, each behind a switch): the "make the dice smarter" set and the "skins that
   surprise you" set, off/on independently from the popup.

The repo stays the single source: `manifest.json` is the Chromium extension, `tools/build.mjs`
derives the Gecko build. No side-by-side snapshot folders.

---

## 0. Facts the design is built on (verified against the live site, Dec 2026)

**Catalogue / episodes**

| What | Where | Notes |
| --- | --- | --- |
| Search | `GET /api/v1/search?q=&format=TV&limit=100&offset=N` | public; `total`, `results[]` with `anime_id`, `average_score` (0–100), `popularity`, `duration`, `subbed`, `dubbed`, `status`, `genres` |
| Search filters that work server-side | `genre=<AniList genre>`, `status=Releasing`, `min_score=<0–100>` | verified: Romance → 2,770 totals, Releasing → 301, ≥90 → 8 |
| Filters that are ignored | `sort`, `order`, `season_year`, `dubbed_only` | filter client-side instead |
| Detail | `GET /api/v1/anime/<anime_id>` | public; `episodes_total`, `subbed`, `dubbed`, `duration`, `is_adult`, `can_watch`, `next_airing_episode` |
| Episode list | `GET /api/v1/anime/<anime_id>/episodes?limit=100&offset=N` | public; `{data, total, totalPages}`; each: `episode_number`, `title`, `thumbnail`, `subbed`, `dubbed`, `playable`, `duration`, `is_filler`, `is_recap`, `aired` |

**Cards** — every poster/row is `<a href="/anime/<anime_id>">` containing a cover `<img>` and a
`<h4 data-anime-title>`; grids, Continue Watching, related series and the search modal rows all use
it. Card chrome (watchlist `+`, score, sub/dub) is absolutely positioned inside the anchor.

**Watch page** — `/watch/<anime_id>?ep=<n>&lang=<sub|dub>`; player is a cross-origin
`https://flixcloud.cc/e/<token>?v=2&autoPlay=true&skI=…&skO=…` iframe with `id="video-player"`.

**Auto-next is the site's own, not the provider's.** The site stores
`localStorage.project_r_prefs = {autoPlay, skipIntro, skipOutro, autoNext, defaultLang,
syncPercentage}` and on the player's time/status messages navigates to `ep+1` when
`autoNext` is on. The toolbar button `button[aria-label="Auto Next"]` toggles it: class
`text-primary` = on, and clicking it writes the pref (and PATCHes `/api/v1/user/settings` when the
user is signed in — which is why the extension always restores the previous value).
The iframe also reports end-of-episode to the site; our own script inside that frame
(`themes/player.js`) can observe the same `<video>` and tell the extension.

**Theme plumbing (existing)** — `lib/theme.js` is the one registry (`tokens`, `vars`, `get/set/watch`,
`inGroup`); `themes/apply.js` applies it and survives SPA rewrites; `themes/base.css`,
`pages.css`, `player.css`, `logo.css` are shared layers; the popup builds its lists from the
registry. `random.js` owns the header chrome (`.ra-random-btn`) and the shadow-DOM random card.

---

## 1. Queue — behaviour

### Adding
- **Every anime card** gets a queue button (stack icon, theme-coloured) in its hover chrome,
  next to the site's own watchlist `+` on posters and at the right edge on wide search rows.
  It never triggers the card's own navigation (`preventDefault` + `stopPropagation`).
- Clicking it opens the **episode picker**: cover, title, score, SUB/DUB switch (disabled when a
  language has 0 episodes), quick picks **All**, **First 12**, **Range from–to**, then a scrollable
  checkbox list (thumbnail, number, title, filler/recap badges, unavailable rows disabled).
  Footer: "Add N episodes", duplicate rows are skipped and reported.
- Movies (1 episode / `episodes_total` 0) add a single item.
- The same button works inside the site's search modal, so episodes can be queued from the watch
  page while the queue is playing.

### Seeing and editing
- Header button `#ra-queue-btn` (own icon, count badge) sits with Random / history / settings.
- Panel lists items in play order: index, thumbnail, title, `EP n · sub/dub · 24 min`, and
  `↑ ↓ ✕` per row; clicking a row starts the queue from there.
- Header: count + **Play queue** (or **Resume**), now-playing line with **Stop**, footer
  **Clear**.
- Empty state explains the button on cards and the search modal.

### Playing
- `Play queue` stores `running=true, cursor=0` and navigates to the first item.
- On each watch page load the queue re-asserts itself: if the URL matches the cursor item it is
  marked playing, and the site's **Auto Next is switched off** (previous value remembered in
  extension storage) so only the queue advances.
- End of an episode is detected by `themes/player.js` inside the flixcloud frame
  (`{source:'better-reanime-queue', event:'ended'}`); the page then advances the cursor and
  navigates to the next item. When the list ends: `running=false`, Auto Next restored, toast
  "Queue finished".
- If the user opens an episode that is not the queued one, the queue pauses (items stay) and
  Auto Next is restored; a queued item can be resumed from the panel.
- Safety net: if the toolbar button disappears (site change), the queue still advances on the
  frame's `ended` message and re-checks `project_r_prefs.autoNext`, and a 250 ms URL watch catches
  the site navigating to `ep+1` and moves to the queued target instead.

### Data
`chrome.storage.local` key `ra_queue_v1`:

```js
{ items: [{ id, ep, lang, title, cover, format, year, score, duration, epTitle, filler, addedAt }],
  running: false, cursor: 0, autonextRestore: null | true, updatedAt }
```

Max 500 items; `id:ep:lang` is the identity (adding a duplicate is a no-op).

---

## 2. Extras — each behind its own switch (`lib/features.js`, popup tab **Extras**)

Shared storage `ra_features_v1`; defaults below. Content scripts read it at start and on change.

### Dice (`random.js`, default on — additive options in the picker)
| Flag | Default | What it does |
| --- | --- | --- |
| `genreRoll` | on | Genre chips in the popup; rolls stay inside the selected genres (server `genre=`), and the roll card offers "another like this" chips |
| `airingOnly` | on | `status=Releasing`; card says *Airing* |
| `hiddenGems` | on | deep offsets + high rating, ranked high-score/low-popularity |
| `runtimeBudget` | on | "≤ 25 / 45 / 60 min" episode-length filter |
| `preferDub` | on | only titles with a dub; pick opens the dub track |
| `banKeep` | on | ★ keep / ✕ ban on the roll card, persisted; bans never roll again; "keep list only" option |
| `deepCut` | on | 0–100 slider: mainstream ⇄ deep cuts, weighted by popularity |
| `sharePick` | on | "Copy pick" → `Title (year, ★8.4) — link` on the clipboard |

### Skins & page (`themes/apply.js` + `themes/base.css`, default off — they change the look of the site)
| Flag | Default | What it does |
| --- | --- | --- |
| `autoTheme` | off | seasonal skin by date: Oct Halloween, Dec Christmas, Apr Sakura, Aug Matsuri, Nov Momiji, else the stored pick |
| `dim` | 0 (%) | one slider dimming every skin for late-night browsing (watch pages excluded) |
| `blurAdult` | off | 18+ covers blurred until hover; ratings fetched lazily and cached |
| `compactGrid` | off | denser poster grid (more titles per screen) |
| `customSkin` | off | two colour inputs → a generated "Palette" skin (accent + background) |

---

## 3. Files

| File | Change |
| --- | --- |
| `lib/features.js` | new — registry, defaults, `get/set/watch` on `ra_features_v1` |
| `queue.js` | new — model, header button, panel, episode picker, card injection, playback/auto-next bridge |
| `queue.css` | new — page-side queue chrome (card button, toast), themed with `--ra-*` |
| `random.js` | dice extras in `roll()` + card buttons + genre/sharing UI |
| `random.css` | styles for the new card controls |
| `themes/apply.js` | seasonal auto theme, dim, adult blur, compact grid, custom palette skin |
| `themes/base.css` | shared rules for dim overlay, compact grid, adult blur, palette skin |
| `themes/player.js` | post `ended` to the parent for the queue |
| `popup.html` / `popup.js` | third tab **Extras** + genre chips, keep/ban counters, deep-cut slider, seasonal toggle, dim slider, palette inputs |
| `manifest.json` / `firefox/manifest.json` | load `lib/features.js`, `queue.js`, `queue.css`; version 1.6.0 |
| `harness.html` | queue/extras sandbox: mocked `/api/v1` episodes + cards with real hrefs, loads `queue.js` unmodified |
| `tests/` | unit tests for queue model (add/dedupe/advance/pause) and the filter plan |
| `README.md`, `CHANGELOG.md`, `THIRD-PARTY.md` | document queue + extras, release notes |

## 4. Phases and acceptance

1. **Core model + storage** — add/dedupe/remove/move/advance, persistence, badge count.
   *Accept:* unit tests green; reload keeps the queue.
2. **Header button + panel** — themed, keyboard-closable, empty state, star/remove controls.
   *Accept:* harness screenshot; count updates live.
3. **Card injection + picker** — posters, rows, search modal; episode list from the API.
   *Accept:* harness run against mocked API: add all / range / single, duplicates skipped.
4. **Playback + auto-next override** — player bridge, restore logic, pause-on-leave.
   *Accept:* simulated ended event advances to the next queue item; site auto-next restored on
   finish; flag survives reloads.
5. **Dice extras** — each flag can be turned off and the picker behaves exactly like 1.5.0 when
   all are off. *Accept:* tests for filtering/weighting; popup renders chips/sliders from the
   feature registry.
6. **Skins extras** — seasonal pick, dim, blur, compact grid, palette skin; all off = 1.5.0 look.
   *Accept:* harness screenshots per flag, including "all off".
7. **Docs + build** — README section, CHANGELOG, version bump, `node --test tests/` and
   `node tools/build.mjs` clean for both targets.

## 5. Risks / decisions

- **Login wall** — the real grid cannot be inspected logged-in, so card injection is selector-based
  and defensive: any `/anime/<id>` anchor with an `<img>`, sized at inject time into poster vs row
  layout; a MutationObserver (plus a slow interval fallback) re-runs on SPA navigation.
- **Auto-next is the site's preference** — toggling it is the only reliable way to stop its
  navigation, and it writes the user's setting. The extension therefore remembers the old value in
  its own storage and restores it when the queue stops, finishes, or on the next visit if the queue
  is not running.
- **Full navigations** — queue steps use `location.assign` (the site already does a full
  `invalidateAll` navigation for auto-next), so queue state lives in extension storage, not in the
  page.
- **API load** — episode lists are cached per anime in `sessionStorage`; the picker pages through
  them at 100/page and caps rendering at 500 rows.
- **Extras default** — dice extras are additive (on); skins/page extras change what the user sees,
  so they start off, and "all off" must reproduce the 1.5.0 behaviour exactly.
