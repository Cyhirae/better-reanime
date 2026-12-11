# Plan — 1.7.2: latest episode follows the chosen language

## Cause (verified against the live API)

Title in the report: **The Exiled Heavy Knight Knows How to Game the System**
(`the-exiled-heavy-knight-knows-how-to-game-the-system-fx3zx4`).

- `/api/v1/home/latest-aired` → `subbed: 24`, `dubbed: 22`,
  `episode.episode_number: 22`. The rail advertises the **dub** episode.
- `resolveLatestEpisode()` used that rail first and ignored the language, so a **Sub** pick
  queued EP 22 even though the sub track is at 24.
- The authoritative source is the per-title list: `GET /api/v1/anime/<id>/episodes`
  (default `limit=30`, accepts `limit=2000`; `data[].subbed` / `data[].dubbed` booleans,
  `episode_number`, `playable`). For this title EP 24 is `subbed: true, dubbed: false`.

## Change

`queue.js`:

- `resolveLatestEpisode(id, lang)` takes the language: **sub** → highest episode with
  `subbed === true` (and `playable`), **dub** → highest with `dubbed === true`.
- Source order: the episode list (cached 60 s, paged until `total` is reached, `limit=2000`),
  then the title detail's `subbed`/`dubbed` counts, then the latest-aired rail (only as a last
  resort, since it names one language's episode). No answer → `null`, as today.
- `addEpisodeFromCard()` reads `settings.latestLang` **before** resolving and passes it, so the
  picker language and the resolved number can never disagree.
- Export the new helpers on `window.__raQueueTest`.

`tests/queue.test.js`:

- rail says 22 while the list has sub→24/dub→22: sub resolves 24, dub resolves 22;
- list unavailable → detail counts decide; everything unavailable → rail; nothing → `null`;
- pagination (`total > limit`) is walked; junk `lang` behaves as sub.

## Docs / release (parent)

- CHANGELOG 1.7.2, README line under the queue section, versions in both manifests, build,
  commit.

## Verification

- Live: inject queue with `settings.latestLang = 'sub'` on `/home`, click the Exiled Heavy
  Knight card → **EP 24**; repeat with `dub` → **EP 22**.
- `node --test tests/`, `node --check queue.js`, `node tools/build.mjs` → 1.7.2 zips.
