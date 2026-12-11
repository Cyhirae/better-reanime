<div align="center">

# Better Re:ANIME

**A random anime picker and ten selectable skins for [reanime.cz](https://reanime.cz).**

![Manifest V3](https://img.shields.io/badge/manifest-v3-4c1?style=flat-square)
![Version](https://img.shields.io/badge/version-1.7.4-4c1?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="screenshots/preview-themes.jpg" alt="Nine skins: Christmas, Halloween, Sakura, Summer Matsuri, Momiji, Hatsumode, Neon District, Ink &amp; Halftone, Pastoral Dusk" width="100%">

</div>

---

## What it does

Three features, one extension:

### 🎲 Random picker

A dice button in the Re:ANIME header that rolls a random title from the site's catalogue.

- **Formats** — TV, movies, OVA, ONA, specials, any combination
- **Filters** — skip adult titles, avoid the last 40 picks, minimum rating (5.0 → 9.0)
- **Click behaviour** — open a preview card in place, or jump straight to the player
- **History** — <kbd>Alt</kbd>+<kbd>H</kbd> opens the last picks; <kbd>Alt</kbd>+<kbd>R</kbd> rerolls anywhere on the site
- **Settings in the header** — the gear next to the history button, the site's own **Settings** entry and the toolbar icon all open one full-size settings sheet, so you don't need to pin the extension

### 🎨 Themes

The site is skinned by swapping `<html>` state, so the whole page — header, posters, buttons,
badges, spinners, scrollbars — changes together. The extension's own settings sheet and random card follow
the same palette. The watch player is skinned too: the cross-origin flixcloud ArtPlayer frame gets
the current skin's controls, menus, progress bar and skip-intro/outro ranges; official skins leave
the provider player native.

Every unofficial skin also covers the rest of the site, not just the browsing grid: search and its
filters, the weekly schedule, community posts, news, Watch2Gether rooms, the leaderboard, requests,
guides, support, the shop, the whole settings area under `/profile` and public profiles (`/@name`).
The site paints those pages with hardcoded near-blacks and shadcn tokens that ignore its own
`--primary` / `--background` / `--card`, so `themes/pages.css` remaps both onto each skin's palette.

| Theme | Group | What it changes |
| --- | --- | --- |
| **Site default** | Official | Nothing is injected; whatever the site is wearing stays. |
| **Christmas (Frost)** | Official | The site's own winter skin: icy chrome, snow-capped buttons, falling snow. |
| **Halloween** | Official | Pumpkin and plum, cobwebbed poster corners, falling bats. |
| **Sakura** | Unofficial | Blossom pink, petals drifting down, a five-petal blossom in the poster corners. |
| **Summer Matsuri** | Unofficial | Indigo night; the CTA becomes a paper lantern with cord and tassel; fireflies rise; hanabi on hover. |
| **Momiji** | Unofficial | Maple dusk — rust and amber, turning leaves over the grid. |
| **Hatsumode** | Unofficial | Lacquer red and gold, a mizuhiki knot on the CTA, gold flecks, seigaiha waves along the fold. |
| **Neon District** | Unofficial | Cyan on black, magenta offset shadows, scanlines, a perspective grid horizon. |
| **Ink & Halftone** | Unofficial | Monochrome panels, a halftone screen, speed lines on hover, one red stamp. |
| **Pastoral Dusk** | Unofficial | Sage and cream, slow clouds, rounded cards, a soot sprite in the poster corner. |

The settings sheet keeps them in two lists: skins **reanime.cz ships itself**, and the ones this extension
writes. Halloween is listed with the official set; the skin itself is this repository's own artwork
(see [THIRD-PARTY.md](THIRD-PARTY.md)).

### ⏭ Episode queue

A queue of episodes that plays across shows, so a night's watching is one click from the first episode.

- **Add from anywhere** — every poster card (browse grids, Continue Watching, related series) and
  every row of the site's search window has a queue button; the **Latest Episodes** cards — each an
  `?ep=latest` link that names no episode — queue the episode they show in one click, without
  opening the picker. Any card's queue button opens an episode picker: sub/dub,
  **All**, **First 12**, a **from–to range**, or tick individual episodes (filler/recap badges, and
  rows the chosen language cannot play are disabled). Movies add a single item.
- **Its own header button** — sits with the dice, history and gear. The badge counts what is left;
  the panel lists the queue in play order with move up/down, remove, clear, and **Play queue**.
- **It follows the queue, not the site** — while a run is active the extension switches the site's
  own **Auto Next** off (remembering what it was) and restores it when the queue stops, finishes, or
  the tab is closed mid-run. Episode ends are reported by our script inside the flixcloud player
  frame, so the queue decides what plays next even across different shows.
- **Search while it plays** — the queue button works inside the search modal, so episodes can be
  added while an episode is already playing.
- **Latest episodes language** — the rail's links carry no language, so **Settings → Queue → Latest
  episodes** decides whether those adds are queued as Sub (default) or Dub. The same choice decides
  **which** episode counts as newest — the highest subbed episode or the highest dubbed one, which
  can differ when the subs run ahead of the dub.

### ✨ Extras

Optional behaviour, each with its own switch in the settings sheet: the dice switches sit in
**Randomizer** with the picker settings, the skin ones in **Themes & page** under the skin list.
With every switch off you get just the picker, the queue and the skins.

**Dice & discovery** (on by default — they are extra options in the picker)

| Extras | What it adds |
| --- | --- |
| **Genre rolls** | Pick genres in settings; the dice stays inside them. The random card also rerolls from any of its genre chips. |
| **Airing only** | Roll only titles the site is still releasing. |
| **Hidden gems** | Prefer highly rated titles with low popularity — what the trending rail never shows. |
| **Runtime budget** | Episode length ceiling: 25, 45 or 60 minutes. |
| **Dub preference** | Only titles with a dub, opened on the dub track. |
| **Keep / ban lists** | ★ keeps a pick, ⊘ bans it from the dice for good. Both lists are browsable — **Settings → Randomizer → Your lists** (cover, link, remove) and the **★ Kept / ⊘ Banned** tabs in the History panel (header history button or <kbd>Alt</kbd>+<kbd>H</kbd>). The picker can roll only your keep list. |
| **Popular ↔ deep cut** | A slider weighting the dice between the mainstream and obscure, well-rated titles. |
| **Share a pick** | Copies `Title (year, ★8.4) — link` to the clipboard. |

**Skins & page** (off by default — they change what the site looks like)

| Extras | What it adds |
| --- | --- |
| **Seasonal auto theme** | Switches the skin by date: October Halloween, December Christmas, April Sakura, August Matsuri, November Momiji. While it is on it wins over the stored pick; switch it off to get your own choice back. |
| **Night dim** | One slider dimming every skin for late-night browsing; the watch page keeps its picture bright. |
| **Blur 18+ covers** | Adult covers stay blurred until hover. Ratings are fetched once per title and cached. |
| **Compact grid** | More posters per row on browsing pages. |
| **Custom palette skin** | A generated skin from two colours, listed as **Palette** in the theme picker. |

<table>
<tr>
<td width="50%"><img src="screenshots/sakura.jpg" alt="Sakura"></td>
<td width="50%"><img src="screenshots/matsuri.jpg" alt="Summer Matsuri"></td>
</tr>
<tr>
<td><img src="screenshots/cyberpunk.jpg" alt="Neon District"></td>
<td><img src="screenshots/manga.jpg" alt="Ink &amp; Halftone"></td>
</tr>
<tr>
<td><img src="screenshots/hatsumode.jpg" alt="Hatsumode"></td>
<td><img src="screenshots/ghibli.jpg" alt="Pastoral Dusk"></td>
</tr>
</table>

<div align="center">
<img src="screenshots/settings-themes.png" alt="The settings sheet's theme picker, with its official and unofficial lists" width="760">
</div>

---

## Install

Not on any store — take a release, or load the sources unpacked. Every release carries
`better-reanime-chrome-<version>.zip` and `better-reanime-firefox-<version>.zip` / `.xpi`,
built from `dist/`. The repository root is the Chromium extension; the Firefox build is
generated from the same sources (see
[Firefox](#firefox-and-forks-floorp-zen-librewolf)).

### Chromium (Chrome, Edge, Brave, Vivaldi)

1. Download `better-reanime-chrome-<version>.zip` from the
   [latest release](https://github.com/Cyhirae/better-reanime/releases/latest) — or clone this
   repository — and unpack it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. **Load unpacked** → pick the unpacked folder (the one with `manifest.json`).
5. Reload reanime.cz.

### Firefox (and forks: Floorp, Zen, LibreWolf)

Firefox needs its own manifest (`browser_specific_settings`, no Chromium-only
keys). Take `better-reanime-firefox-<version>.xpi` from the
[latest release](https://github.com/Cyhirae/better-reanime/releases/latest), or build the
Firefox folder/zip yourself:

```bash
node tools/build.mjs firefox      # writes dist/firefox/ and dist/better-reanime-firefox-<version>.zip (+ .xpi)
```

Then either:

- **Temporary** — open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…**
  → pick `dist/firefox/manifest.json` (or the zip/.xpi). Gone on restart.
- **Permanent (unbranded builds)** — `about:config` →
  `xpinstall.signatures.required = false`, then `about:addons` → gear → **Install Add-on From File** → the .xpi.
  Regular Firefox/Floorp releases refuse unsigned add-ons; there, `about:debugging` per session is the way in.

Picking a theme applies instantly, no reload needed. The choice is stored in
`storage.local` (Chromium `chrome.storage`, Gecko `browser.storage`) and
survives restarts.

---

## How it is built

```
manifest.json
lib/theme.js            theme registry: groups, labels, colour tokens
themes/apply.js         applies the selected theme, keeps it applied across SPA navigation
themes/pages.css        shared page surfaces (search, schedule, community, news, watch2gether,
                        leaderboard, requests, guides, support, shop, /profile, /@name)
themes/fx.css           shared particle engine (tiling fall / rise / drift)
themes/logo.css         shared header-logo chrome: hover layer, crossfade, lift
themes/player.css       cross-origin flixcloud ArtPlayer skin
themes/player.js        carries the stored theme into the player iframe, reports episode end
themes/extras.css       night dim, compact grid and 18+ cover blur (any theme)
themes/<id>.css         one self-contained skin per theme
themes/img/             sprites and motifs (snow, frost, bats, petals, blossoms, maple,
                        hanabi, koban, manga burst, clouds, soot, vine, logos)
background.js           toolbar icon: opens the settings sheet on a reanime tab (no popup)
settings.html / .css / .js   the settings sheet: rail, picker, themes, queue, autosave
settings-host.js / .css  the in-page overlay; also intercepts the site's own Settings button
random.js / random.css  header buttons, preview card, history panel, dice extras
queue.js / queue.css    episode queue: card buttons, picker, panel, auto-next bridge; a
                        `?ep=latest` card resolves through `/api/v1/anime/<id>/episodes`
lib/features.js         the 1.6.0 feature switches (one registry for settings + scripts)
harness.html            local preview harness (see below)
tools/build.mjs         assembles dist/chrome and dist/firefox (+ zips) from these sources
firefox/                Gecko-only additions: manifest.json, themes/firefox.css
```

**One registry.** `lib/theme.js` holds a label, a one-line note, a group and eleven colour tokens
per theme. The site skin, the settings palette, the header buttons and the injected card all read it,
so they cannot disagree about what "Sakura" means.

**One CSS file per theme.** Each skin overrides the site's `--primary` / `--background` / `--card`
custom properties on `html[data-bra-theme="<id>"]`, then decorates the surfaces the site actually
exposes: `.header-cta`, poster cards (frame, score and sub/dub badges, watchlist button, title/meta),
their hover play plate, progress ticks, the loader spinner, the scrollbar, the Continue Watching
row — its card frame, play plate, time pills, remove button and progress rail — the Add to List
face a card flips to on `+` (blurred cover, header/close button and six status rows), the Top
Trending rail (HUD panel and Day/Week/Month tabs, ranked rows, score/format and sub/dub pills, plus
its hover play plate), the schedule panel (day switcher, timeline rows and current-time marker),
Top Posts (post cards, tags, stats and author footers), the header search trigger plus its
search window (quick-access chips, tabs, input, trending/results rows, ranks and covers), and the
left navigation rail with its active marker, tooltips and the hero/row carousel arrows.

The same play plate and scrim rules are aliased onto the AnimeCard overlay (`a.group … >
[class*="bg-black/60"]`), so Latest Episodes, New on Site, Upcoming, search and list cards reuse the
Continue Watching design rather than carrying a second copy of it.

**One particle engine.** `themes/fx.css` supplies the fixed host, three pre-rotated depth planes
and a seamless tiling animation. A theme only declares layers:

```css
.sk-near {
  --brafx-tile: 430px;   /* tile size — also the travel distance, which is what
                            makes the loop seamless */
  --brafx-dur: 24s;
  background-image: url(img/sk-petals.svg);
  opacity: .7;
}
```

**It survives the SPA.** Re:ANIME is a Svelte app that rewrites `<html>` on navigation, so a
one-shot class toggle would be forgotten on the second click. The applier watches `<html>`'s
attributes, caches the choice in `localStorage` for a flash-free first paint, and re-asserts the
header logo once a second (the header is rebuilt on client-side navigation).

**The logo belongs to the theme.** Its art is fixed — lime accents, white letterforms — so the
skins recolour it rather than ship eight copies. `apply.js` masks the accent by its missing blue
channel (`1.038 − 1.08 × blue`), paints those pixels in the theme's colour on a canvas and swaps the
result in once per theme, cached. A skin only names colours:

```css
html[data-bra-theme="manga"]:root {
  --bra-logo-ink: #d2d2d2;        /* at rest  */
  --bra-logo-ink-hot: #e02b2b;    /* hovered  */
  --bra-logo-glow: transparent;   /* bloom around the wordmark */
  --bra-logo-glow-hot: transparent;
}
```

Hover is a second, pre-coloured copy of the same image fading in (`themes/logo.css`) — it copies the
original `<img>`'s class list, so the site's own hover zoom moves both on the same frames. Nothing
filters the artwork: a `filter: url(#…)` rasterises the subtree and resamples it, which softened the
accent and made that zoom step. Themes can dress the hover further: Ink & Halftone adds a hard
misprint offset, Neon District splits the wordmark into cyan and magenta under its glitch.

### Adding a theme

1. Add an entry to `THEMES` in `lib/theme.js` — `id`, `group`, `label`, `note`, and the eleven
   tokens (`acc`, `accAlt`, `accInk`, `accSoft`, `bg`, `panel`, `row`, `rowHi`, `glowA`, `glowB`,
   `swatch`).
2. Add `themes/<id>.css` — palette override, primary chrome, poster corners, loader, scrollbar, and
   the logo's two colours. Add the id to `LOGO_TINT` in `themes/apply.js` so the filters and the
   hover layer are injected.
3. If it needs particles, add one markup string to the `FX` map in `themes/apply.js`.
4. Add motifs to `themes/img/` if the corners need new art (SVG, so it stays crisp at any size).
5. Reload the extension and check it in the harness.

The settings sheet picks the new theme up automatically — it builds its lists from the registry.

---

## Preview harness

The site is behind a login, so the repository ships a harness that dresses a page as the browsing
grid and runs the real `lib/theme.js`, `lib/features.js`, `themes/apply.js` and `queue.js` against it
(chrome APIs stubbed, the `/api/v1` catalogue mocked). The bottom-right bar flips the feature
switches, including the generated palette:

```bash
python -m http.server 8790 --bind 127.0.0.1
# then open http://127.0.0.1:8790/harness.html?theme=sakura
```

Swap `?theme=` for any id: `default`, `xmas`, `halloween`, `sakura`, `matsuri`, `momiji`,
`hatsumode`, `cyberpunk`, `manga`, `ghibli`, `custom`. Add `&flip=1` to open the Add to List back
face on every card. The cards are real `/anime/<id>` routes against the mocked catalogue, so the
queue buttons, the episode picker and the queue panel can be exercised without a login.
Every screenshot in this README was taken that way.

---

## Notes

- **No network calls, no analytics, no account access.** The extension only stores your picker
  settings and theme choice in `chrome.storage.local`.
- **Unofficial themes are original work.** The Christmas skin and the site's logo files are the
  site's own assets, bundled so they keep working if the site retires them — see
  [THIRD-PARTY.md](THIRD-PARTY.md) for provenance.
- **Animations are a switch, not a system query**: the Themes tab has **Animations → On / Off**
  (default On). On runs the particle layers, the hover eases and the site's seasonal effects even if
  Windows' *Animation effects* setting is off — that switch drives `prefers-reduced-motion`, and
  having it off used to freeze every skin with no way to tell why. Off removes the particle layers
  and the Christmas snow entirely; the logo accent then changes in one step instead of easing.
- **The queue borrows one site setting.** Auto Next is reanime.cz's own preference
  (`localStorage.project_r_prefs`, plus its toolbar button). A running queue switches it off and
  remembers the old value in the extension's storage, then hands it back when the queue stops,
  finishes, or on the next visit if the tab was closed mid-run. Nothing else on the site is changed.
- Matches `reanime.cz` and the provider's player frames on `flixcloud.cc` (plus localhost for the
  harness). The player rule exists only so the watch iframe can wear the skin it was given; it reads
  the same stored theme and nothing else.

## Credits

- Built on [**ReAnimeRandom**](https://github.com/Cyhirae/ReAnimeRandom) — the original random
  picker this grew out of.
- Site assets and the Christmas skin belong to reanime.cz; details in
  [THIRD-PARTY.md](THIRD-PARTY.md).

## License

[MIT](LICENSE) © Cyhirae
