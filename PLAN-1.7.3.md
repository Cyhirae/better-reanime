# Plan — 1.7.3: a real "Kept for later" list

## Why

`ra_keep_v1` holds the ids of titles kept from the random card, and `keepOnly` rolls inside them,
but nothing on screen shows *which* titles are kept: Settings → Randomizer → Your lists shows only
a number and a Clear button. The user asked where the list is — there is no viewer yet.

## Change

`settings.html` / `settings.js` / `settings.css` (Randomizer → Your lists):

- Under the "Kept for later" row, render the kept titles: 32×44 cover (or an initial tile), title,
  a link to `https://reanime.cz/anime/<id>`, and a `×` that removes that id from `ra_keep_v1`
  (storage write + repaint of the count and list).
- `ra_keep_v1` stores **ids only**, so titles are hydrated from `GET https://reanime.cz/api/v1/anime/<id>`
  (absolute — the sheet runs on a `chrome-extension://` origin) with a small concurrency limit (4)
  and an in-page cache; a failed lookup keeps the id as the label and the row stays removable.
  No ids → the existing "0" state with a one-line hint, no empty box.
- Empty list clears the block; the Clear button keeps working and re-renders.

## B. The history panel becomes the lists viewer

The header history button / <kbd>Alt</kbd>+<kbd>H</kbd> already opens the last-picks panel. It gains
three tabs in its header — **History**, **Kept**, **Banned** — with the count in each label:

- **History**: exactly today's rows (watch/Details, expand, clear).
- **Kept** / **Banned**: the ids from `ra_keep_v1` / `ra_ban_v1`, hydrated through
  `GET /api/v1/anime/<id>` (cover + title, id as fallback), with a `×` per row that removes the id
  from its list (storage write + repaint) and a `Clear` in the header acting on the current tab.
- Empty tab states name the action that fills it (★ Keep / ⊘ Ban on a random card).
- Opening from the header or Alt+H still lands on **History**; the panel remembers nothing across
  opens.
- Titles are hydrated with a small concurrency limit and an in-page cache, same as the settings
  list, so twenty ids do not fire twenty parallel requests.

Owner: agent-history (`random.js`, `random.css`) — independent of the settings files.

## Verification

- Harness: seed `bra_ra_keep_v1` with the reported style of ids (ellipsis ids and one bogus one),
  open Settings → Randomizer → Your lists: rows render with resolved titles where the API answers,
  bogus id shows as text, `×` removes and persists, count follows.
- `node --check settings.js`, `node --test tests/`, build 1.7.3, CHANGELOG/README.
