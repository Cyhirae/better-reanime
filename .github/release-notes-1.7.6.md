## Better Re:ANIME 1.7.6

Loading is fixed for real this time, and the page-extras list is shorter.

### The loading regression is gone

An unofficial skin used to make the site feel like it was buffering: on `/home` (49 cards, Sakura)
the grid was only complete at **5.9 s**, with **67 % of frames stalling** and a **1.9 s** worst task.
It is now complete at **1.3 s**, with **1–2 % stalls** and a 0.26 s worst task — 1.5.0, the last
release before the regression, measured 1.0–1.15 s. The site's own theme measured ~0.9 s at every
version, which is how the culprit was found by measuring all eight releases instead of guessing:

- **The queue button was attached while the grid was still rendering** (added in 1.6.0). It now goes
  in after the page's `load`, six buttons per frame — invisible, because a button only shows on hover.
- **The feature registry landing mid-render re-painted the whole skin.** That second pass rewrote ten
  custom properties on `<html>`, and each one invalidates style for the entire document: ~330 ms of
  the card window. The registry now only re-resolves the skin (repainting solely if the seasonal
  switch moved it) and applies the page extras.

### Underneath

The same pass removed the rest of the cost: a `getComputedStyle()` per card (a synchronous restyle of
the whole grid), three document-wide sweeps per DOM mutation, a computed-style read off `<html>` on
every 1.5 s re-assert, and a seven-branch selector prefix repeated on 712 rules — those two sheets are
now scoped on one attribute and are half their size (130 KB → 62 KB, 119 KB → 56 KB). The skin sheets
also load in parallel instead of behind an `@import` chain. Style recalculation on `/home` went from
~6.3 s to ~2.7 s, and the worst task from 2.3 s to 0.26 s.

### Removed

- **Compact grid**, **Custom palette skin**, **Palette accent** and **Palette background** are gone
  from **Settings → Themes & page**, along with the generated **Palette** skin they configured.
  Night dim, Blur 18+ covers and the seasonal switch stay.
- Old stored keys for those controls are ignored, and a stored `theme: "custom"` falls back to
  **Site default** — no migration needed.

### Install

- **Chromium**: download the zip below, unpack, open `chrome://extensions`, enable Developer mode,
  **Load unpacked** → the folder with `manifest.json`, then reload reanime.cz.
- **Firefox**: the `.xpi` below installs on unbranded builds (`xpinstall.signatures.required = false`)
  or load `dist/firefox/manifest.json` temporarily from `about:debugging`.

Reload the extension, then hard-refresh reanime.cz (Ctrl+Shift+R) — a normal refresh can keep the old
skin stylesheet. The header shows **1.7.6** once the new build is live.

**Full changelog:** [CHANGELOG.md](https://github.com/Cyhirae/better-reanime/blob/main/CHANGELOG.md)
