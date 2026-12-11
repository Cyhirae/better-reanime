## Better Re:ANIME 1.7.4

One settings surface, a queue that honours the language you pick, and lists you can actually browse.

### Settings
- **The toolbar popup is gone.** Settings live in one full-size sheet with a left rail — **Randomizer**, **Themes & page**, **Queue**, **About** — opened from the site's own **Settings** button, the header gear, or the toolbar icon. `background.js` activates an existing reanime.cz tab and asks it to open the sheet, or opens the site with `?ra=settings`.
- **Queue management is in the sheet**: the queue list with cover, EP/lang, remove, clear and Play/Stop, plus the rail badge following live.
- **Themed scrollbars** everywhere in the sheet, driven by the active skin's accent.
- The duplicate "Dice features" switches are gone — the Discovery checkboxes are the single control and write the same storage the dice reads.

### Episode queue
- **Latest Episodes queue the right episode.** The rail links to `/watch/<id>?ep=latest` with no episode number; the queue now resolves the newest **playable** episode for the chosen language from `/api/v1/anime/<id>/episodes` (falling back to the title's counts, then the rail), never to episode 1.
- **Settings → Queue → Latest episodes → Sub / Dub** picks the track, and the language also decides *which* episode is newest — e.g. a show at sub EP 24 / dub EP 22 now queues 24 for Sub and 22 for Dub.
- Card and picker adds keep the language you chose there.

### Keep / ban lists
- **Settings → Randomizer → Your lists** lists kept and banned titles with cover, title link and per-row remove; long lists scroll inside a 220 px box instead of stretching the pane.
- **History panel tabs**: the header history button / <kbd>Alt</kbd>+<kbd>H</kbd> now opens **History · ★ Kept · ⊘ Banned**, with the same rows, counts and per-row `×`.
- Lists store ids only; titles hydrate from the site's public API (four at a time, cached). An id the API cannot resolve stays visible as itself and remains removable.

### Install
- **Chromium**: download the zip below, unpack, open `chrome://extensions`, enable Developer mode, **Load unpacked** → the folder with `manifest.json`, then reload reanime.cz. Upgrading from an older version just needs the reload button on the extension card.
- **Firefox**: the `.xpi` below installs on unbranded builds (`xpinstall.signatures.required = false`) or load `dist/firefox/manifest.json` temporarily from `about:debugging`.

Requires an existing install reload: the sheet reads its version from `manifest.json`, so the header shows **1.7.4** once reloaded.

**Full changelog:** [CHANGELOG.md](https://github.com/Cyhirae/better-reanime/blob/main/CHANGELOG.md)
