# Changelog

All notable changes to this project. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.7.6] — 2026-12-12

### Fixed

- **Unofficial skins load like 1.5.0 did again.** Measured on `/home` (49 cards, Sakura, median of 3,
  same machine): the grid used to be complete at **5.9 s** with **67 % of frames stalling** and a
  1.9 s worst task in 1.7.4; it is now complete at **1.3 s** with **1–2 % stalls** and a 0.26 s worst
  task — against 1.0–1.15 s for 1.5.0, the last release before the regression. Every release was
  measured with `tools/perf/measure.mjs` and the site's own theme stayed flat at 0.8–1.0 s at each
  one, so it was the extension. Two causes, both introduced in 1.6.0:
  - **The queue button was attached while the grid was still rendering.** `queue.js` inserted a
    button into every card as the scanner found it: card completion went from ~1.1 s to ~5.4 s and
    frames began stalling at 64 %. Decoration now waits for `load` and then idle time, and goes in
    six buttons per frame; a button only appears on hover, so the wait is invisible.
  - **`lib/features.js` landing triggered a second full skin repaint.** When the registry arrived
    (document_idle, mid-render) the applier re-ran the whole theme and rewrote ten custom properties
    on `<html>`, each of which invalidates style for the entire document — ~330 ms of the card
    window. The re-bind now only re-resolves the skin (repainting solely if the seasonal switch moved
    it) and applies the page extras, and the custom properties are written only when the sentinel
    `--bra-acc` shows they are stale.
- **The style-recalc storm underneath it.** With a skin loaded, `/home` spent ~6.3 s in style
  recalculation against 0.2 s on the site's theme, with a 2.3 s worst task. Four causes, each
  isolated and measured: `queue.js` calling `getComputedStyle()` per card (a synchronous restyle of
  the whole grid, ~100 ms per call on a 250-card page) — the host is now made relative by a
  `:where(.rq-host)` rule instead, and the wide-row decision is one batched frame of measurements;
  a document-wide `MutationObserver` answering every DOM batch with three sweeps — bursts are now
  coalesced into one scan and dropped unless the batch added something card-shaped; the applier
  reading the skin's logo colours with `getComputedStyle(<html>)` on every re-assert — read once per
  theme now; and `themes/base.css` + `themes/pages.css` repeating a seven-branch
  `html:is([data-bra-theme="…"], …):root` prefix on all 712 of their rules — one `html[data-bra-skin]`
  attribute is equally specific and halves both files (130 KB → 62 KB, 119 KB → 56 KB).
- **Skin stylesheets load in parallel.** `themes/<skin>.css` no longer `@import`s fx, base and pages:
  the applier injects the four as separate `<link>`s in the same cascade order, so the first card rule
  no longer waits behind four chained requests.
- A background tab does no re-assert work: the 1.5 s theme tick and the 1.8 s queue sweep both skip
  `document.hidden`.

### Removed

- **Compact grid**, **Custom palette skin**, **Palette accent** and **Palette background** are gone
  from **Settings → Themes & page**, together with the generated **Palette** skin they configured.
  Night dim, Blur 18+ covers and the seasonal switch stay.
- Stale stored keys for those controls are ignored, and a stored `theme: "custom"` falls back to
  **Site default** — no migration step.

### Added

- `tools/perf/` — the rig this release was decided with: `measure.mjs` reports style recalculation,
  task time, the worst task, when the grid fills in and how many frames stall for an unpacked build;
  `verify.mjs` asserts the skin, queue buttons, logo, FX layer, per-skin route theming and the removed
  settings rows in one run. Both drive a throwaway Chromium over CDP and need only node 22+.

## [1.7.4] — 2026-12-11

### Fixed

- **A long keep/ban list no longer makes the settings sheet unusable.** The rows under **Kept for
  later** and **Banned from the dice** now live in a bounded box — 220 px tall (180 px under 760 px
  wide) with its own themed scrollbar, the same accent thumb as the pane — so thirty kept titles
  scroll inside the panel instead of stretching it and burying lists, click behaviour and the reset
  button. Rows keep their height (`align-content: start` stops a short list from stretching), and
  the empty state is unchanged.

## [1.7.3] — 2026-12-11

### Added

- **The keep list has a face.** **Settings → Randomizer → Your lists** no longer shows only a count:
  under **Kept for later** each kept title is a row with a 32 × 44 cover (or an initial tile when
  the art is missing), its title linking to `https://reanime.cz/anime/<id>`, and a `×` that drops
  just that id. An empty list keeps the plain **0** and a one-line hint instead of an empty box.
- **Ids are hydrated, failed lookups stay usable.** `ra_keep_v1` stores ids and nothing else, so
  every row resolves its title through `GET https://reanime.cz/api/v1/anime/<id>` — absolute,
  because the sheet runs on a `chrome-extension://` origin — four at a time and cached in-page. A
  title the API cannot answer shows its id as the label and is still removable.
- **Remove and Clear both persist.** `×` deletes one id from `ra_keep_v1` and repaints the count and
  the list on the spot; **Clear** empties the list and the block. Both write the same storage the
  dice reads, so a kept title stays gone across a reload.
- **`keepOnly` still rolls inside it.** The viewer is read-and-remove only: with **Roll only my keep
  list** on, the dice keeps picking from exactly the ids left on screen, so removing a row also
  removes it from the roll.
- **The banned list is browsable too.** **Banned from the dice** gets the same rows under its count —
  cover, title link, `×` — reading and writing `ra_ban_v1`; a banned id the API cannot resolve shows
  as itself and stays removable.
- **The history panel is the quick viewer.** The picker's History panel (header history button,
  <kbd>Alt</kbd>+<kbd>H</kbd>) now has three tabs — **History**, **★ Kept**, **⊘ Banned** — with the
  count in each label. Kept/Banned reuse the history row design (cover, title linking to
  `/anime/<id>`, `×` per row), hydrate ids through the same per-title API with four workers and a
  page-lifetime cache, and paint the id immediately so the rows are usable before titles land.
  **Clear** acts on the active tab; the History tab keeps its watch/Details rows, expansion and
  clear behaviour, and opening from the button or Alt+H still lands on History.

## [1.7.2] — 2026-12-11

### Fixed

- **The latest episode now follows the chosen language.** **The Exiled Heavy Knight Knows How to
  Game the System** sits at EP 24 on the sub track while its dub stopped at 22; a **Sub** add queued
  **22**, because the resolver read `/home/latest-aired` first and its `episode.episode_number` names
  the dub release, ignoring `settings.latestLang`.
- **The per-title episode list is the source now.** `resolveLatestEpisode(id, lang)` walks
  `/api/v1/anime/<id>/episodes` (cached a minute, paged to `total` with `limit=2000`) and takes the
  highest episode with `subbed: true` for Sub or `dubbed: true` for Dub, so that title resolves
  **24** for Sub and **22** for Dub.
- **The fallbacks are ordered by trust.** If the list cannot be fetched, the title detail's
  `subbed`/`dubbed` counts decide; only when those are silent does the latest-aired rail answer, and
  nothing at all still resolves to `null` instead of guessing.
- **Picker and resolver can no longer disagree.** `addEpisodeFromCard()` reads `settings.latestLang`
  before resolving and passes it along, so the card adds the number the picker promised.
- **Card and picker adds are untouched.** Only `?ep=latest` and bare `/watch/<id>` links resolve a
  number; an explicit episode still queues exactly the one that was clicked.

## [1.7.1] — 2026-12-11

### Added

- **Latest episodes get an explicit language.** The rail links to `/watch/<id>?ep=latest` with no
  language at all, so the queue now carries a setting instead of inheriting whatever the page
  defaults to: **Settings → Queue → Latest episodes → Sub / Dub** (default Sub), stored as
  `settings.latestLang`. `pickLatestLang()` only accepts an exact `dub`, and only `?ep=latest` adds
  read it — card and picker adds keep the language they already had.
- **The settings sheet's scrollbars follow the skin.** `.pane-wrap` and the queue list get a
  10 px rounded thumb in the theme's accent (38 % mix, full accent on hover), with
  `scrollbar-width`/`scrollbar-color` for Gecko and `color-scheme: dark` so the sheet no longer shows
  a bright default rail on dark skins.

### Changed

- **The Dice features panel is gone.** It duplicated the Discovery checkboxes and gated the same
  switches twice. The checkboxes are now the single control: they write the picker setting *and*
  `ra_features_v1`. `genreRoll`, `runtimeBudget` and `banKeep` have no switch any more; their UI
  (genres, episode length, keep/ban lists) is always visible, and their registry values are pinned
  on at boot so a stale "off" cannot disable controls that no longer have a toggle.

## [1.7.0] — 2026-12-11

### Fixed

- **Latest Episodes queue the episode on the card, not the pilot.** Those cards link to
  `/watch/<animeId>?ep=latest`; the parser turned a non-numeric `ep` into `1`, so the queue filled
  with episode 1. `watchFromHref()` now marks such links `latest`, and `resolveLatestEpisode()`
  resolves the number before storing: the public `/api/v1/home/latest-aired` rail first (cached a
  minute), the title's `/api/v1/anime/<id>` (`last_episode`) as fallback. If neither answers, the
  add is refused with a toast instead of guessing `1`. Verified on the live home page: the Welsh &
  Shedar card now queues **EP 7**, the number the rail advertises.
- **Bare `/watch/<id>` links** are treated the same way — the site itself means “wherever the show
  is now”, so they no longer silently queue episode 1.

### Changed

- **No more toolbar popup.** `action.default_popup` is removed. The icon is now an "open settings"
  button: `background.js` activates an existing reanime.cz tab and asks the content script to open
  the sheet, or opens `https://reanime.cz/home?ra=settings` when none is open.
- **One settings menu, opened from the site.** New full-size sheet (`settings.html` / `settings.js` /
  `settings.css`) with a left rail — **Randomizer**, **Themes & page**, **Queue**, **About** —
  replacing the 340 px popup. It opens from the site's own **Settings** button
  (`button.bn-item`, bottom bar and HUD nav), from the header gear, and from the toolbar icon.
  `settings-host.js` owns the in-page overlay (Esc, backdrop, scroll lock) and intercepts the site's
  Settings click so its own menu never opens underneath.
- **Queue management moved into settings.** The panel lists queued episodes with cover, EP/lang,
  duration, remove, clear, plus Play/Stop that drive the page's queue (`__raQueue`) over
  `postMessage`; the rail badge mirrors the remaining count live through `chrome.storage` changes.
- `lib/theme.js`, `lib/features.js` and `CONTRIBUTING.md` now say "settings sheet" instead of
  "popup"; `popup.html` / `popup.js` are deleted.

### Added

- `tests/queue.test.js`: `?ep=latest` parsing, the latest-aired resolver (hit, detail fallback,
  unreachable-rail → `null`), and the one-minute cache. 21 tests pass.

## [1.6.1] — 2026-12-11

### Fixed

- **Queue buttons match the skins.** Each unofficial skin paints the injected disc with its own
  watchlist geometry (sakura round plum, matsuri/momiji lantern gold, hatsumode lacquer seal,
  cyberpunk chamfer + magenta slip, manga paper stamp, pastoral cream lozenge); the site's own
  themes keep the neutral accent disc.
- **Latest Episodes cards queue their episode.** Cards linking to `/watch/<id>?ep=N` get a
  one-click add of that episode instead of nothing (they were never `/anime/` links).
- **Quick search rows get a queue button.** Rows are `li.search-row[role="option"]` with no link or
  id, so the button resolves the title through `/api/v1/search` and opens the picker; it sits in the
  row's flex flow so long titles truncate instead of running underneath it, and stays visible
  without hovering.
- **Picker no longer prints “DUB” on SUB rows.** The informational language pill is gone; only
  Filler, Recap, No dub and Unavailable remain.
- **Continue Watching play plate restored** in all seven unofficial skins. The shared
  “support gate's Log In” rule in `themes/pages.css` (`main button.bg-white` → accent +
  `border-radius !important`) also matched the site's new `button.rounded-full.bg-white` play
  control and flattened every skin's plate into one accent square. The rule now excludes play
  controls, so the petal/lantern/seal/stamp plates and their glyphs render again.
- **The skin/page extras work again.** `themes/apply.js` runs at `document_start`, before
  `lib/features.js` exists, so the switches read as `null` for the whole session; it now binds to
  the registry as soon as the idle script lands. Seasonal auto theme also applies to the Christmas
  and official branches (it previously returned before the extras ran), dim sits at `z-index: 6000`
  (above page content, below the site header), the compact grid only touches real poster grids,
  and 18+ marking covers `/watch/` cards as well.

### Changed

- **The Extras tab is gone.** Dice switches live in **Random**, skin switches (auto theme, night
  dim, 18+ blur, compact grid, palette colours) live in **Themes**. The `keepOnly` chip is gated by
  the keep/ban switch it belongs to (it had pointed at a feature id that never existed).
- Tests: `tests/queue.test.js` gained coverage for `/watch/<id>?ep=N` parsing and title matching.

## [1.6.0] — 2026-12-11

### Added

- **Episode queue.** Every poster card (browse grids, Continue Watching, related series) and every
  row of the site's search window gets a queue button that opens an episode picker: sub/dub, all,
  first 12, a from–to range, or hand-picked episodes with filler/recap badges and per-language
  playability. The queue has its own header button with a remaining-count badge, a panel with
  reorder/remove/clear, and **Play queue**.
- **Queue playback.** While a run is active the site's own Auto Next is switched off (the previous
  value is remembered in `chrome.storage` and restored on stop/finish, including after a tab is
  closed mid-run). `themes/player.js` reports the end of an episode from inside the flixcloud frame,
  so the queue — not the site — chooses the next episode, across different shows.
- **`lib/features.js`.** One registry for the 1.6.0 feature switches, rendered as the popup's
  **Extras** tab; content scripts read the same store, so a switch applies live.
- **Dice extras** (on by default): genre rolls with per-genre rerolls on the random card, airing-only
  rolls, hidden-gems ranking, episode-length budget, dub preference, keep/ban lists with a
  keep-list-only mode, a mainstream↔deep-cut weighting slider, and copy-pick.
- **Skins/page extras** (off by default): seasonal auto theme, a night-dim slider, blurred 18+
  covers with a cached per-title rating lookup, a compact grid, and a generated **Palette** skin
  built from two colours.
- `tests/queue.test.js` — model tests for cleaning, dedupe, cap, cursor, URL building and watch-page
  parsing, run against the shipped `queue.js` in a vm.

### Changed

- `tools/build.mjs` packages `queue.js` / `queue.css`; both manifests load `lib/features.js` and the
  queue for `reanime.cz`, and `themes/extras.css` is injected on demand so the page extras also work
  on the site's own skins.
- The harness now mocks the `/api/v1` catalogue, loads the queue and exposes the extras switches.

## [1.5.0] — 2026-12-04

### Added

- **Firefox build.** The extension now ships for Gecko alongside Chromium. `firefox/` holds the
  platform additions only — a manifest with `browser_specific_settings` (`better-reanime@cyhirae.dev`,
  Firefox 140+, `data_collection_permissions: none`, `gecko_android` 142) and `themes/firefox.css`,
  the Gecko equivalents of the rules Chromium ignores: `scrollbar-color` / `scrollbar-width` derived
  from each skin's own `--bra-*` palette, and `::-moz-range-thumb` for the player's sliders. Every
  shared file stays byte-identical between the two builds, so a skin or popup change lands in both.
- **`tools/build.mjs`.** One command assembles both targets from those sources —
  `node tools/build.mjs [chrome|firefox|all]` — validates every path the manifest references, and
  writes `dist/<target>/` plus a deterministic zip (and the `.xpi` twin for Firefox).

### Changed

- **Install docs split by platform.** Chromium loads unpacked from the repository root as before;
  Firefox builds first, then loads through `about:debugging` (or as a signed build). The settings
  panel's in-page iframe keeps working on Gecko — the framed `moz-extension:` page keeps its
  content-script API subset, so `storage` and `runtime.getURL` behave as they do on Chromium.

### Notes

- Verified in Gecko 161 (Floorp 12.21): install, content scripts, framed settings panel with
  `chrome.storage`, live skin switching, Gecko scrollbar colours, `web_accessible_resources` art,
  "Site default" restore, the animations switch and the random card against the live API.
  `web-ext lint`: 0 errors.

## [1.4.0] — 2026-12-03

### Added

- **The footer and the global chat follow the skin.** The footer's black/90 glass slab, gray copy,
  social icons, language switch and legal links now take the skin's surfaces and accent; the footer
  wordmark is repainted with the same accent as the header one (and restored when the skin is removed).
  The global chat is themed end to end: scrim, header, transcript, reaction and quote pills, composer,
  send button, and the ON AIR radio rail (progress, equaliser, Tune in, Request, queue rows). Its
  collapsed bar — the fixed strip at the bottom of every page that opens the chat — takes the skin's
  surface too, with an accent live pill and a pink count instead of a black strip. The chat
  rules sheet's confirm button was accent-on-accent text and now uses the skin's ink.
- **The unofficial skins now cover the whole site.** Search (filters, result cards, pagination),
  the weekly schedule, community, news, Watch2Gether, the leaderboard, requests, guides, support
  (including the ticket list and the New Ticket dialog), the shop, every settings page under
  `/profile` and public profiles (`/@name`) follow the selected skin instead of keeping the site's
  hardcoded near-blacks. `themes/pages.css` carries the shared layer;
  each skin imports it after `base.css`. The site's own shadcn tokens (`--secondary`, `--muted`,
  `--accent`, `--popover`, `--sidebar`) are remapped onto the skin as well, so component-based pages
  (community, composer, chips, dialogs) theme together. Metal rank rings and rarity colours are left
  alone — they encode information, not chrome.

### Changed

- **Animations Off now removes the particle FX** instead of freezing them in place. The themed
  layers (petals, fireflies, leaves, flecks, scanlines, clouds) are hidden outright, matching how
  the Christmas snow and Halloween bats already behaved.

### Fixed

- **Watchlist and community chip bars no longer wear the header CTA's dress.** Every skin styles
  `.bg-primary` buttons like the header call-to-action — gradient fills, 999px pills, offset shadows —
  which on a 28px chip spilled past the chip and left the active tab a lopsided pill with a stray
  shadow. The public-profile watchlist folders (`.folder-embla`) and the community category chips/sort
  tabs now get a flat accent fill, one radius across the row, and themed inactive chips instead of the
  site's `#141414`. Profile rules now key off `.sb-bleed`, which every public profile has — the previous
  `.cover-canvas` marker only exists when a user has a cover image.
- **Pinned post badges and titles are readable on the community page.** Two bare `span[class*="bg-amber"]`
  / `span[class*="text-amber"]` rules in `base.css` — written for the watch page's episode grid — were
  repainting every amber badge on the site, so the community's Pinned badge became a solid accent block
  with an invisible icon. They are scoped to the episode grid now. Posts without a cover also no longer
  show the generated grey-on-grey duplicate title that the site draws into its placeholder image; the
  card keeps its real white title over the themed panel.
- **The privacy segmented control is readable again.** The selected option in Preferences → Privacy is a
  sliding thumb behind the buttons; the skin painted the buttons with a solid card colour, hid the
  thumb and left the site's white labels on a dark fill. The thumb is now a tinted pill with an accent
  ring and the labels keep a light, readable tone on every skin.
- **Community hub surfaces read as part of the skin.** Cards, the composer, the pinned carousel and the
  filter chips were plain `bg-card`, which at skin depth sat too close to the page colour. They now
  carry a small accent lift, a corner wash, an accent border and the same hover glow the news cards
  use; the notice's hardcoded red ticket link follows the accent. The hub also follows each skin's
  corner language — Neon District (2px) and Ink & Halftone (0) square off cards, chips, sort tabs and
  tags, while the rounded skins keep their radii.
- **Continue Watching play button no longer turns see-through on hover.** The site wraps that rail
  in a carousel, so the anime-detail carousel styling (a translucent `--dt-card` paint, applied
  `!important`) was landing on the rail's play and remove buttons and washing out the themed play
  plate. Those rules now skip any carousel that holds Continue Watching cards.

## [1.3.0] — 2026-12-02

### Added

- **Settings button in the site header.** A gear next to the history button opens the extension's
  popup (picker settings and themes) in a panel under the button, so the extension works without
  being pinned. Theme changes repaint the page behind the panel live. Click outside it or press Esc
  to close.

## [1.2.1] — 2026-12-02

### Fixed

- **"Exclude adult" no longer lets a title through when the API is slow.** If the detail check for
  a pick fails, that pick is now rejected and the roll tries another title.
- **One failed request no longer turns off a format for 6 hours.** A failed count request used to
  be cached as 0, so movies dropped to roughly 1 roll in 4,700. Failures are no longer cached, and
  the totals are cached only once every format has answered.
- **8.0+ mode now draws from the whole catalogue.** The high-rating pool used to skip search
  positions 100–299 of every 300.
- **"Site default" after Christmas removes the `xmas` class** when the site's own Christmas switch
  is off, so its bundled `.xmas` rules no longer half-apply until the next navigation.
- **Closing the card while it says "Rolling the dice…" now stays closed.** The result is dropped
  and isn't added to history.
- The random card escapes the cover URL, year, status and format from the API.
- The player bridge in flixcloud frames that never get a `<video>` stops polling after about a
  minute.
- The player's bottom gradient no longer tiles into bands on unofficial skins.

### Changed

- The structure shared by the seven unofficial skins moved into `themes/base.css`, which each skin
  imports. This cuts about 10,300 lines, and computed styles in the harness are identical before
  and after.
- The picker's `DEFAULTS` and `FORMATS` now live once in `lib/theme.js`. The unused
  `localStorage` fallbacks, the fallback palette, the URL-polling timer and `ANIM_MODES` are gone,
  and the three stylesheet injectors in `apply.js` are now one `ensureCss()`.
- Added `tests/random.test.js` (`node --test tests/`) for the pick logic.

## [1.2.0] — 2026-12-02

### Added

- **The watch player follows each unofficial skin.** The cross-origin flixcloud ArtPlayer frame now
  receives the selected skin's palette: panel and control pills, settings and quality menus, volume
  slider, progress track and thumb, skip-intro/outro buttons, subtitle toast and loading/error
  states. The progress bar's intro/outro ranges use the skin's secondary accent so skip segments
  stay visible. Official skins leave the provider's native player chrome untouched.

### Fixed

- **Removed the FX-filter banding over paused video.** The rounded themes apply full-viewport CSS
  filters to their particle/cloud planes (Sakura’s near petal layer uses `saturate(1.12)`); over a
  paused, hardware-decoded player those filters tiled as three horizontal bands. Filters are now
  disabled on the theme FX only while a watch iframe is present. The particle/cloud art still
  renders; Neon District, Ink & Halftone and the official themes are untouched.
- **Chaptered timelines keep their intro/outro ranges without the tile breakdown.** The provider's
  chapter plugin used to split the bar into gray/yellow chapter tiles and restart the played
  gradient in each one. The bar now uses the ordinary continuous played fill, while Intro and
  Credits/Outro chapters remain as soft accent-tinted ranges with thin accent edges. The separate
  Skip Intro/Outro buttons are unchanged.
- **Decorative skip ranges no longer break the timeline.** Intro/outro ranges used to repeat the
  bright played-gradient once per segment, with the provider's amber outro still winning at the
  end. Every skip range is now one quiet, opaque accent mix with a thin accent outline, so the
  plain timeline and the intro/outro timeline share the same visual language.
- **The player progress bar keeps its full width.** The height override had accidentally used
  `flex-basis: 7px`, which shrank the timeline to a 7px sliver; it now stays full-width at 7px tall.
- **The player's play control and timeline are now skinned, not inherited from the provider.** The
  large central play/pause disc fills with the skin accent and uses its ink colour for the glyph;
  the transport play icon follows the accent too. The timeline is thicker, with a skin-coloured
  gradient, inset ring and glow, and the played fill runs from the accent to the secondary accent.
  Intro/outro ranges are painted with that same secondary accent and are no longer left as the
  provider's white strip.
- **Round episode tiles no longer show corner brackets.** In Sakura, Summer Matsuri, Momiji,
  Hatsumode and Pastoral Dusk the two tiny `⌜`/`⌟` decoration divs are hidden on every episode
  grid tile, so the round buttons read cleanly. Neon District and Ink & Halftone keep the site's
  native grid decoration.
- **Episode-number grids now follow each skin's shape.** Sakura, Summer Matsuri, Momiji, Hatsumode
  and Pastoral Dusk draw every episode-grid tile as a round button, active or not. Neon District and
  Ink & Halftone keep the site's native grid shape and state and only recolour filler episodes to
  their accent instead of amber.
- **The rated-anime chip is readable again.** After rating, the `YOUR RATING · x/10` badge keeps the
  skin's primary fill but uses its primary-foreground text in Sakura, Summer Matsuri, Momiji,
  Hatsumode, Neon District and Pastoral Dusk; Ink & Halftone keeps its red-on-paper stamp.
- **Anime detail tabs now fill the selected segment.** In every unofficial skin the active
  Overview/Cast/Related/Recommendations tab paints its complete tab area, with only the outer top
  corner rounded to follow the card; the capsule/oval treatment and the old thick active underline
  are gone.
- **The slanted Watch Now button still leans on hover, but its label no longer leans with it** — in
  Ink & Halftone, Neon District, Pastoral Dusk and Sakura. The site builds that CTA as a slanted box
  (`-skew-x-12`) with a counter-skewed label; those four skins move the button with `transform`, which
  slides the box's skew off — that lean is the skin's hover motion, so it stays on the button. The
  label now cancels its counter-skew over the same beat, so the arrow and text stay level while the
  button tilts and grows. `scale` also joined each transition list: the site grows these buttons with
  the `scale` property, which the skins' own `transition` had dropped, so hover snapped to size in a
  single frame instead of easing.
- **Animations are now a plain switch, and they no longer obey the system.** The old **Particle
  effects → Follow system** option mapped to `prefers-reduced-motion`, which browsers take from
  Windows' *Animation effects* setting — so a machine with that off froze every particle layer *and*
  every hover ease, while the popup reported a preference the user had never touched. The control is
  now **Animations → On / Off**, saved under `animations`, default **On**, written to
  `data-bra-anim="on|off"` on `<html>`. Every motion rule in the skins, in `themes/logo.css` and in
  the popup's own ambience keys off that attribute; nothing asks the media query any more. On:
  animations run and the logo accent eases over 320 ms even where the OS asks for reduced motion
  (forced back with `!important`). Off: the particle layers freeze in place, the Christmas snow and
  the Halloween bats hide, the Neon District glitch and shake stop, and the logo colour snaps.
- **Theme particles no longer vanish on machines with animations switched off.** The reduced-motion
  guards used to `display: none` every falling layer, so a Windows install with *Animation effects*
  off (which is what browsers read for `prefers-reduced-motion`) looked like every skin was broken.
  Frozen layers now stay on screen as static decoration.

### Changed

- **Watch toolbar toggles now show an on state.** Auto Play, Auto Next, Auto Skip Intro & Outro,
  Theater Mode and Add to Watchlist fill with the skin accent and use its contrast colour while
  enabled, instead of looking identical to the inactive action buttons. The state reads from the
  site's existing `text-primary` flag, so no extra storage or behaviour is added.
- **Watch pages now match the unofficial skins, with the player left alone.** `/watch/<slug>` themes
  the breadcrumb, report banner, watching/action toolbar, server selector, About Anime card,
  rating panel, comments, episode rail and Related/Recommendations cards. The iframe player and its
  overlay controls are deliberately untouched for the later player pass.
- **Anime detail pages now match the unofficial skins.** `/anime/<slug>` gets the skin's hero
  tint, framed poster, facts rail, detail shell and tabs, overview headings, alt-title/studio/tag
  chips, stat cards, cast rows, discussion cards, themed active-state related rail and carousel
  controls. The global header, footer and chat bar keep their own styling; official skins are
  untouched.
- **The account and notification dropdowns now match the unofficial skins.** The avatar menu and
  the bell tray get each skin's panel gradient, border, corner radius and shadow, plus a themed
  profile card, menu rows, sign-out state, tab strip, mark-all-read bar, notification rows, unread
  dot/tint, badges, cover borders and scrollbar. The site's layout and menu behaviour are
  unchanged; official skins are untouched.
- **Top Trending now wears every unofficial skin.** The home rail's HUD panel, Day/Week/Month
  tabs, oversized rank numerals, title/meta line and sub/dub pills are repainted in each palette:
  Sakura's plum/pink glass, Matsuri's indigo and lantern gold, Momiji's rust and amber, Hatsumode's
  lacquer red and gold, Neon District's cyan/magenta terminal, Ink & Halftone's paper rows and red
  stamp, and Pastoral Dusk's sage/cream. Hovering a row recolours its left rail and rank through the
  row's own `--hover-color`; Neon District flips that to magenta. The panel sits above the particle
  layer (`z-index: 46`), so petals, leaves and soot stay behind the rail. Official skins are
  untouched.
- **Top Trending's hover play control now wears the same plate as the cards.** The site's 40px
  right-side play circle is aliased onto each skin's existing card/Continue Watching plate rules:
  Sakura's blossom disc, Matsuri's lantern, Momiji's maple halo, Hatsumode's square seal, Neon
  District's clipped neon square, Ink & Halftone's red stamp and Pastoral Dusk's cream disc. The
  plate keeps the rail's 40px slot (and its opacity/translate fade) instead of the cards' 48px, so
  the row layout stays intact. Official skins are untouched.
- **The schedule panel and Top Posts now match.** The schedule's day switcher, date badges,
  navigation arrows, timeline rows, format pills and current-time diamond, plus Top Posts' card
  surfaces, tags, vote/comment stats, author footers and "Read →" links, are repainted in the same
  palette as Top Trending. Hovering a schedule row or post card uses the theme accent (Neon District
  flips to magenta). Both panels sit above the particle layer (`z-index: 46`). Official skins are
  untouched.
- **Search is themed end to end.** The header search trigger and its dialog now follow each skin:
  the tinted backdrop, hatched/arc/ruler decorations, quick-access keycaps, Anime/Users tabs and
  segmented indicator, input text/placeholder, Trending now label, ranked rows, result rows and
  cover frames. Official skins are untouched.
- **The navigation rail and carousel arrows now match.** The fixed left rail gets a tinted,
  blurred panel with a themed border, active pill and 3px marker tick, accented icon, hover state,
  themed tooltip and More submenu. The rail is content-sized now: its `1fr / auto / 1fr` grid rows
  became `auto / auto / auto`, with 8px top/bottom padding, so the icons no longer float in empty
  space. It starts 40px below the header and ends after the footer, growing when **More** opens;
  that expansion eases over 320ms while animations are on and snaps when they are off. The
  active pill/tick moved onto the active item, because the site's translated marker was measured
  for the old centred rail. The hero slider arrows at the top-right and the round previous/next
  arrows on each row use the same palette, with opaque hover fills so the hero art cannot wash out
  the controls. Official skins are untouched.
- **The Add to List face a card flips to is themed too.** Clicking `+` flips an AnimeCard to a
  back face with a blurred cover, an `ADD TO LIST` header, a close button and six status rows
  (Watching, Rewatching, Planning, Completed, Paused, Dropped). Every unofficial skin now tints
  the blurred backdrop, header, close button, row hover, selected row, status icons and the left
  selection bar: Sakura's plum/pink glass, Matsuri's night-indigo paper, Momiji's rust/amber,
  Hatsumode's lacquer-and-gold seal button, Neon District's clipped telemetry panels, Ink &
  Halftone's printed paper selected row and Pastoral Dusk's sage/cream. The open card is lifted
  above the ambient particle layer (z 45), so the menu stays clear while petals, leaves and soot
  keep moving across the rest of the site. Front hover art that overlapped the rows is suppressed:
  the flipped wrapper hides the front face, and the poster corner art now excludes the Add to List
  face itself (it shares the `overflow-hidden` class), so blossoms and leaves cannot land on the
  menu. Neon District and Hatsumode keep their corner brackets because they sit clear of the menu,
  and the close button gets a larger invisible hit area. Official skins are untouched.
- **Every anime card now wears its skin.** The poster cards in Latest Episodes, New on Site,
  Upcoming, search and list pages theme their score badge, sub/dub badge, watchlist button,
  title/meta and hover scrim, and their 48px white play disc is replaced with the same per-skin
  plate as Continue Watching: Sakura's blossom, Matsuri's lantern, Momiji's maple halo, Hatsumode's
  square seal, Neon District's clipped neon square, Ink & Halftone's print stamp and Pastoral
  Dusk's cream disc. The card badges sit above the poster art (and Ink & Halftone's full-card
  halftone was moved below the UI) so they stay crisp while the play overlay is open. Official
  skins are untouched.
- **Continue Watching now belongs to the unofficial skins.** Sakura, Summer Matsuri, Momiji,
  Hatsumode, Neon District, Ink & Halftone and Pastoral Dusk repaint the whole row using the site's
  own `group/cw` markup: the section heading and its "View all" link, the 16:9 card frame, the
  4px progress rail (themed track, gradient fill and a leading glow), the two time pills, the
  hover-only remove button, and the white circle play plate — each skin gets its own treatment
  (blossom plate with petal halo, paper lantern with cord and tassel, maple-halo amber plate,
  lacquer-and-gold seal, clipped neon square with magenta offset, square print stamp, cream disc
  with sage ring). The same card CSS also reaches the dedicated `/continue-watching` page, whose
  hero heading and subtitle are themed. Official skins (Site default, Christmas, Halloween) are
  untouched.
- **The header logo is now the theme's logo.** The wordmark is one image — lime accents, white
  letterforms — and the skins used to approximate their colour on it with `hue-rotate()`. That wheel
  simply never reaches red from lime (it runs off into cyan one way and magenta the other), so Ink &
  Halftone was stuck at greyscale and the warm skins settled for a muddy shift. The skins now repaint
  the artwork itself: `apply.js` masks the accent (`1.038 − 1.08 × blue` — lime has no blue, white is
  all blue), paints those pixels in the theme's colour on a canvas and swaps the result in, once per
  theme and cached. Each skin names two colours, `--bra-logo-ink` at rest and `--bra-logo-ink-hot` on
  hover, plus a bloom colour for each. Ink & Halftone: grey at rest, and hovering brings the stamp
  red up through a hard misprint offset. Neon District keeps its glitch on the link and now splits
  the wordmark into cyan *and* magenta, with the accent crossing to the pink. Halloween's bundled
  artwork takes an ember bloom instead of a repaint, the stock Christmas skin an ice one.
- **Logo hover is smooth now.** The first version recoloured through an SVG `filter: url(#…)`, which
  Chrome renders into a raster and then resamples: the accent lost about 16% of its edge contrast and
  the site's own hover zoom stepped, because it was scaling that buffer. Repainting the pixels
  instead leaves nothing to filter — the only things that move are the opacity of a pre-coloured copy
  fading over the real image and the bloom's colour, and the copy carries the same class list as the
  image so it zooms on exactly the same frames.
- New extension icon: the die is replaced by an angular, forward-leaning **R** in the same lime on
  the same chamfered black tile. Redrawn in Photon; `icons/source/r-mark.photon` is the editable
  master and `icons/source/icon-master-1024.png` its 1024 px render, from which `icon16/32/48/128`
  are exported.
- Halloween moved from the popup's **Unofficial** list to **Official reanime.cz**, so the picker's
  first list is the one that matters in September–October. The skin is unchanged and still this
  repository's own artwork; THIRD-PARTY.md keeps the provenance.

## [1.1.0] — 2026-12-01

Seven new skins, a theme list split into official/unofficial, and a shared particle engine.

### Added

- **Sakura** — blossom pink, drifting petals, five-petal blossoms in the poster corners.
- **Summer Matsuri** — indigo night; the header CTA becomes a paper lantern (ribs, dark caps, cord,
  tassel); fireflies rise; hanabi bursts on poster hover.
- **Momiji** — maple dusk, turning leaves over the grid, copper underglow on the header.
- **Hatsumode** — lacquer red and gold, mizuhiki knot on the CTA, gold corner brackets, rising gold
  flecks and a seigaiha band along the fold.
- **Neon District** — cyan on black, magenta offset shadows, scanlines, perspective grid horizon,
  glitching posters.
- **Ink & Halftone** — monochrome panels, permanent halftone screen, hover speed lines, red stamp.
- **Pastoral Dusk** — sage and cream, slow drifting clouds, rounded cards, a CSS soot sprite.
- `themes/fx.css` — one particle engine (fixed host, three pre-rotated depth planes, seamless
  tiling fall/rise/drift keyed off `--brafx-tile`, plus a reduced-motion kill switch).
- `harness.html` — local preview harness that runs the real theme applier against a stand-in page
  (chrome APIs stubbed), for checking skins without the login wall.
- Per-theme logo tinting via CSS filters, so a new skin needs no new logo artwork.

### Changed

- The popup's Themes tab now shows two lists — **Official reanime.cz** (Site default, Christmas) and
  **Unofficial** (everything written here). Halloween moved to Unofficial: the site has never shipped
  a Halloween skin.
- The popup palette is generated from the theme registry instead of hand-written per-theme CSS
  blocks, so a new theme repaints the panel with no extra wiring.
- `themes/apply.js` is table-driven (`FX`, `LOGO`, id → CSS file) instead of hard-coded branches for
  two themes.
- Scrollbars use themed `::-webkit-scrollbar` thumbs; the previous `scrollbar-color` shorthand was
  overriding them.
- Theme CSS sets `clip-path: none` on the header CTA where decorations deliberately hang past its
  edge — the site's chamfer was clipping them.

## [1.0.1] — 2026-12-01

### Fixed

- Restored the site's own Christmas skin when switching back to **Site default**.
- Theme applier survives the Svelte router rewriting `<html>` on navigation.

## [1.0.0] — 2026-12-01

### Added

- Random picker: formats, adult filter, recent-pick avoidance, rating floor, preview card or direct
  playback, history panel, <kbd>Alt</kbd>+<kbd>R</kbd> / <kbd>Alt</kbd>+<kbd>H</kbd>.
- **Christmas (Frost)** theme, driven from the extension so it keeps working if the site drops it.
- **Halloween** theme, original (the site never shipped one).
- Popup with autosaving settings and a theme picker.
