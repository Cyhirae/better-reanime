# Better Re:ANIME — Firefox build

Firefox (Gecko) needs a different manifest from Chromium, so this folder holds
**only what differs**. The extension itself is not duplicated here: the
repository root stays the single source of truth and `tools/build.mjs` merges
the two into a loadable build.

```
firefox/manifest.json        Gecko manifest: browser_specific_settings, no Chromium-only keys
firefox/themes/firefox.css   Gecko equivalents for the rules Chromium ignores (scrollbars, range thumb)
```

## Build

```bash
node tools/build.mjs firefox    # dist/firefox/ + dist/better-reanime-firefox-<version>.zip
node tools/build.mjs            # both Firefox and Chromium
```

The build copies the shared runtime files (`manifest.json` excepted, `settings*`,
`random.*`, `queue.*`, `lib/`, `themes/`, `icons/`, `LICENSE`), overlays the two files
above, checks every path the manifest references, and writes a zip with
`manifest.json` at its root. `dist/` is gitignored — releases attach the zip.

## Load it

- `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick
  `dist/firefox/manifest.json` or the zip. Temporary; reload it after a restart.
- Unbranded/developer builds: `xpinstall.signatures.required = false` in
  `about:config`, then `about:addons` → gear → **Install Add-on From File**.

## What differs from the Chromium build

| | Chromium | Firefox |
|---|---|---|
| Manifest | `manifest.json` | adds `browser_specific_settings.gecko` (`id`, `strict_min_version` 140, `data_collection_permissions: none`, `gecko_android` 142) |
| Scrollbars | `::-webkit-scrollbar*` in the skins | `themes/firefox.css`: `scrollbar-width` / `scrollbar-color` derived from each skin's `--bra-*` palette |
| Player slider | `::-webkit-slider-thumb` | `::-moz-range-thumb` / `-track` / `-progress` |
| Storage | `chrome.storage.local` | same `chrome.*` API; Gecko ships the callback-style aliases, so no code change |
| Settings sheet | `chrome-extension://…/settings.html` in the overlay | `moz-extension://…/settings.html` via `web_accessible_resources`; the framed page keeps its extension API subset, so `storage` and `runtime.getURL` work |
| Toolbar icon | `background.service_worker` | same `background.js`, declared as `background.scripts` (Gecko has no MV3 service workers) |

Everything else — the theme registry, the skins, the random picker, the settings
sheet — is byte-identical to the Chromium build.

## Verified

Checked in a real Gecko 161 browser (Ablaze Floorp 12.21, same engine as Firefox
140+), driving the built zip over WebDriver BiDi:

- unsigned zip installs; content scripts run on `reanime.cz`; header buttons mount
- the settings panel loads in its iframe and gets `chrome.storage` + `chrome.runtime`
- storage write → `storage.onChanged` → skin applies live, no reload
- skin stylesheet parsed, palette applied (`html` background, `--sk-petal`), particle layers injected
- `scrollbar-color` from `themes/firefox.css` applied (the Chromium scrollbar rules are inert here)
- skin art fetches from `moz-extension:` through `web_accessible_resources` (200)
- "Site default" restores the untouched site, animations switch reaches the page
- random pick renders a card from the live API, poster included

Not automatable without an account: the real logged-in header, the toolbar
popup itself (`browser_action` chrome), and flixcloud playback — check those once
after loading the zip.

## AMO notes

- `browser_specific_settings.gecko.id` is permanent once published:
  `better-reanime@cyhirae.dev`.
- `data_collection_permissions.required: ["none"]` is accurate — the extension
  makes no network calls beyond reanime.cz's own API from its content script and
  stores settings locally.
- `web-ext lint` reports 0 errors; the 9 `UNSAFE_VAR_ASSIGNMENT` warnings are the
  static-innerHTML heuristic on the existing UI code (same in the Chromium build).
