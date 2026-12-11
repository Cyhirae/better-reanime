# Contributing

Small hobby project, low ceremony. Bug reports and theme ideas are welcome.

## Before you open a PR

1. **Check it in the harness.** The site is login-walled, so this repository ships a stand-in page:

   ```bash
   python -m http.server 8790 --bind 127.0.0.1
   # http://127.0.0.1:8790/harness.html?theme=sakura
   ```

   It loads `lib/theme.js` and `themes/apply.js` unmodified against a page dressed as the site's
   browsing grid (header, the full AnimeCard with watchlist, score and sub/dub badges plus its
   hover play plate, progress ticks, loader, and a Continue Watching strip with the site's real
   `group/cw` card markup). Add `&flip=1` to open the Add to List back face. Top Trending, the
   schedule panel, Top Posts, the search dialog, the navigation rail and the carousel arrows are
   public on the real `/home`: inject the active stylesheet there to check their HUD panels, tab
   rows, timeline, post cards, search rows, rail and controls, and — while signed in — the account
   dropdown and notification tray. Anime detail pages such as `/anime/<slug>` are public too; check
   their hero, facts rail, tabs, chips, cast rows, discussions and related rail. Watch pages such as
   `/watch/<slug>` expose the shell without login; check the report banner, toolbar, server selector,
   about/rating, comments and episode rail — but leave the iframe player and its controls alone. If a
   change looks right there, it looks right on the site.

2. **Reload the unpacked extension** (`chrome://extensions` → ⟳) before testing in the real site.
   Content scripts are cached until you do.

3. **Run the picker tests** if you touched `random.js` or the settings in `lib/theme.js`:
   `node --test tests/*.test.js` (no install needed; on Node 22 a bare directory argument is treated
   as a module path and fails).

4. **Gate motion on the extension's switch.** Anything that moves belongs behind
   `html[data-bra-anim="off"]`, **Themes & page → Animations → Off**. Do not use
   `prefers-reduced-motion`: that query follows the OS, so the same stored setting would look
   different on two machines and a frozen skin would read as a bug.

## Adding a theme

1. `lib/theme.js` — one entry in `THEMES`:

   ```js
   mytheme: {
     id: 'mytheme',
     group: 'unofficial',   // 'official' = the site ships it, 'unofficial' = we wrote it
     label: 'My theme',
     note: 'One line, shown under the label in settings.',
     acc, accAlt, accInk, accSoft, bg, panel, row, rowHi, glowA, glowB, swatch
   }
   ```

   Add the id to `ORDER` too. Keep `accInk` dark — it is the text colour *on* the accent, and every
   accent here is light.

2. `themes/mytheme.css` — `@import url("fx.css"); @import url("base.css"); @import url("pages.css");`,
   then the palette override on `html[data-bra-theme="mytheme"]:root` and your skin's own decor. The
   shared structure (site chrome, poster corners, loader mask, scrollbar) lives in `themes/base.css`
   and the rest of the site's pages in `themes/pages.css`: add `[data-bra-theme="mytheme"]` to the
   `:is(...)` list at the top of each of their rules (a find/replace on the list). Start from an
   existing skin; `sakura.css` is the tidiest example with particles, `manga.css` without.

   `pages.css` needs no palette of its own: it reads the `--dt-*` tokens `base.css` derives from
   `--srch-*` in your skin, plus the site's `--card` / `--background`. Its page-scoped rules use
   `main:has(.component)`, so they only fire on the page that has that component; adding a new page
   means picking a component class the site already gives that page (`.news-card`, `.lobby-card`,
   `.req-card`, `.guide-row`, `.shop-card`, `.settings-shell`, `.sidebar-section`, `.timeline-item`,
   `.cover-canvas`) rather than guessing at Tailwind utilities.

3. Particles, if you want them — one markup string in the `FX` map in `themes/apply.js`, and layer
   classes in your CSS:

   ```css
   .mt-far { --brafx-tile: 620px; --brafx-dur: 48s; background-image: url(img/mt-confetti.svg); opacity: .34; }
   ```

   `--brafx-tile` drives both `background-size` and the travel distance in the keyframes. That is what
   makes the loop seamless — never change one without the other.

4. Art goes in `themes/img/` as SVG. It stays crisp at any tile size and doubles as a CSS mask for
   the spinner.

## Style

- Plain ES2020 in content scripts, no build step, no dependencies.
- CSS custom properties for every colour; no hard-coded hex outside the palette block.
- Comment the *why* in `apply.js` — the Svelte-router workarounds are not obvious.
- Commit messages: `theme: add …`, `fix: …`, `docs: …`.

## Reporting bugs

Include the theme id, what you expected, what happened, and — if it is visual — a screenshot and
your browser version. If it only happens on the real site, say which page you were on; Svelte
rebuilds parts of the DOM, and some bugs only appear after client-side navigation.
