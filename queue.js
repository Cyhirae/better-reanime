/* Better Re:ANIME — episode queue
 *
 * A personal queue of episodes that plays across shows. Three surfaces:
 *
 *   • a queue button on every series card (browse grids, related series),
 *     which opens the episode picker — and on Latest Episodes / Continue
 *     Watching cards, which already point at one episode (`/watch/<id>?ep=N`)
 *     and are queued directly, without the picker;
 *   • the same button on the rows of the site's quick-search window, which
 *     resolve their title to an id through /api/v1/search and then open the
 *     picker (the rows carry no anchor and no id);
 *   • a queue button in the header that lists what is queued, lets items be
 *     reordered or removed, and starts playback;
 *   • the watch page, which is told to follow the queue: while a run is active
 *     the site's own Auto Next is switched off and restored afterwards, and the
 *     flixcloud player frame reports the end of an episode through
 *     themes/player.js so the queue — not the site — decides what plays next.
 *
 * State lives in chrome.storage.local (not the page), because stepping through
 * the queue uses full navigations: the site already performs a full
 * `invalidateAll` navigation for its own auto-next.
 *
 * The site is a Svelte SPA and rewrites the DOM on navigation, so cards are
 * found with a selector that every card already satisfies — `a[href*="/anime/"]`
 * with a cover image — and re-scanned by a MutationObserver plus a slow
 * interval fallback. Nothing here depends on generated class names.
 */
(() => {
  if (window.top !== window) return;
  const host = location.hostname;
  const localHarness = host === '127.0.0.1' || host === 'localhost';
  if (!localHarness && !/(^|\.)reanime\.cz$/.test(host)) return;
  if (window.__raQueueOn) return;
  window.__raQueueOn = true;

  const BRA = window.__bra;
  const API = '/api/v1';
  const KEY = 'ra_queue_v1';
  const MAX_ITEMS = 500;
  const EP_CACHE_PREFIX = 'rq_eps_';
  const PREFS_KEY = 'project_r_prefs';

  /* ------------------------------------------------------------------ icons */

  const svg = (path, extra = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${path}</svg>`;

  const QUEUE_SVG = svg('<path d="M4 6h11"/><path d="M4 12h11"/><path d="M4 18h7"/><path d="M17 12.5 21 15l-4 2.5z" fill="currentColor" stroke="none"/>');
  const PLUS_SVG = svg('<path d="M12 5v14"/><path d="M5 12h14"/>');
  const CLOSE_SVG = svg('<path d="M18 6 6 18"/><path d="M6 6l12 12"/>');
  const UP_SVG = svg('<path d="m18 15-6-6-6 6"/>');
  const DOWN_SVG = svg('<path d="m6 9 6 6 6-6"/>');
  const PLAY_SVG = svg('<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>');
  const STOP_SVG = svg('<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none"/>');
  const CHECK_SVG = svg('<path d="M20 6 9 17l-5-5"/>');

  /* ------------------------------------------------------------------ store */

  const store = {
    get(key) {
      return new Promise((resolve) => {
        try { chrome.storage.local.get([key], (o) => resolve(o ? o[key] : undefined)); }
        catch { resolve(undefined); }
      });
    },
    set(obj) {
      return new Promise((resolve) => {
        try { chrome.storage.local.set(obj, resolve); } catch { resolve(); }
      });
    }
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** The settings sheet's picker settings, or {} when storage is unavailable. */
  function readSettings() {
    return new Promise((resolve) => {
      try { chrome.storage.local.get(['settings'], (o) => resolve((o && o.settings) || {})); }
      catch { resolve({}); }
    });
  }

  /** Escape text that goes into a toast (titles come from the page). */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  /** Loose title key: case, punctuation, accents and spacing ignored. */
  function titleKey(value) {
    return String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  /* ------------------------------------------------------------------ model */

  /* Shape: { items: [...], running, cursor, autonextRestore, updatedAt }
   * An item is one episode: { id, ep, lang, title, cover, format, year, score,
   * duration, epTitle, filler, addedAt }. `id:ep:lang` is its identity. */

  let state = { items: [], running: false, cursor: 0, autonextRestore: null };
  let loaded = false;

  function cleanItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const ep = Number(raw.ep);
    if (!id || !Number.isFinite(ep) || ep < 1) return null;
    return {
      id,
      ep: Math.floor(ep),
      lang: raw.lang === 'dub' ? 'dub' : 'sub',
      title: typeof raw.title === 'string' ? raw.title : '',
      cover: typeof raw.cover === 'string' ? raw.cover : '',
      format: typeof raw.format === 'string' ? raw.format : '',
      year: typeof raw.year === 'string' || typeof raw.year === 'number' ? String(raw.year) : '',
      score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : null,
      duration: Number.isFinite(Number(raw.duration)) ? Number(raw.duration) : 0,
      epTitle: typeof raw.epTitle === 'string' ? raw.epTitle : '',
      filler: !!raw.filler,
      addedAt: Number.isFinite(Number(raw.addedAt)) ? Number(raw.addedAt) : Date.now()
    };
  }

  function normalize(raw) {
    const out = { items: [], running: false, cursor: 0, autonextRestore: null };
    if (!raw || typeof raw !== 'object') return out;
    const seen = new Set();
    for (const entry of Array.isArray(raw.items) ? raw.items : []) {
      const item = cleanItem(entry);
      if (!item) continue;
      const k = keyOf(item);
      if (seen.has(k)) continue;
      seen.add(k);
      out.items.push(item);
      if (out.items.length >= MAX_ITEMS) break;
    }
    out.running = !!raw.running && out.items.length > 0;
    const cursor = Math.floor(Number(raw.cursor) || 0);
    out.cursor = Math.min(Math.max(0, cursor), Math.max(0, out.items.length - 1));
    out.autonextRestore = raw.autonextRestore === true ? true : null;
    return out;
  }

  function keyOf(item) {
    return `${item.id}|${item.ep}|${item.lang || 'sub'}`;
  }

  async function load() {
    state = normalize(await store.get(KEY));
    loaded = true;
    renderBadge();
  }

  async function save() {
    await store.set({ [KEY]: state });
    renderBadge();
  }

  /** Append items, skipping identities already queued. Returns {added, dup}. */
  function addTo(items, incoming) {
    const have = new Set(items.map(keyOf));
    let added = 0;
    let dup = 0;
    for (const raw of incoming || []) {
      const item = cleanItem(raw);
      if (!item) continue;
      const k = keyOf(item);
      if (have.has(k)) { dup += 1; continue; }
      if (items.length >= MAX_ITEMS) break;
      have.add(k);
      items.push(item);
      added += 1;
    }
    return { added, dup };
  }

  async function addItems(incoming) {
    const res = addTo(state.items, incoming);
    if (res.added) await save();
    renderBadge();
    return res;
  }

  function nextIndex(items, cursor, dir = 1) {
    const i = cursor + dir;
    if (!items.length) return -1;
    return i >= 0 && i < items.length ? i : -1;
  }

  async function removeKey(key) {
    const idx = state.items.findIndex((it) => keyOf(it) === key);
    if (idx < 0) return;
    state.items.splice(idx, 1);
    if (state.cursor > idx) state.cursor -= 1;
    if (state.cursor >= state.items.length) state.cursor = Math.max(0, state.items.length - 1);
    if (!state.items.length) {
      state.running = false;
      state.cursor = 0;
      await restoreAutonext();
    }
    await save();
  }

  async function moveKey(key, delta) {
    const idx = state.items.findIndex((it) => keyOf(it) === key);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= state.items.length) return;
    const [item] = state.items.splice(idx, 1);
    state.items.splice(to, 0, item);
    if (state.cursor === idx) state.cursor = to;
    else if (idx < state.cursor && to >= state.cursor) state.cursor -= 1;
    else if (idx > state.cursor && to <= state.cursor) state.cursor += 1;
    await save();
    if (panelEl) renderPanel();
  }

  async function clearQueue() {
    state.items = [];
    state.cursor = 0;
    state.running = false;
    await restoreAutonext();
    await save();
    if (panelEl) renderPanel();
  }

  /* ------------------------------------------------------------------- urls */

  function watchTarget(item) {
    const lang = item.lang ? `&lang=${encodeURIComponent(item.lang)}` : '';
    return `/watch/${encodeURIComponent(item.id)}?ep=${item.ep}${lang}`;
  }

  function parseWatch() {
    const m = /^\/watch\/([^/?#]+)/.exec(location.pathname);
    if (!m) return null;
    const params = new URLSearchParams(location.search);
    const ep = Number(params.get('ep') || 1);
    const lang = params.get('lang') === 'dub' ? 'dub' : params.get('lang') === 'sub' ? 'sub' : '';
    return { id: decodeURIComponent(m[1]), ep: Number.isFinite(ep) && ep > 0 ? ep : 1, lang };
  }

  async function goTo(index) {
    const item = state.items[index];
    if (!item) return false;
    state.cursor = index;
    state.running = true;
    /* Persist before navigating: a dropped write would re-open the previous
     * cursor. syncWatch self-heals that case, but a clean store is cheaper. */
    await save();
    lastNavigation = Date.now();
    location.assign(watchTarget(item));
    return true;
  }

  /* --------------------------------------------------------------- auto-next */

  /* Auto Next is the site's own preference (localStorage.project_r_prefs plus
   * its toolbar button). The button's `text-primary` class is the live state;
   * clicking it writes the pref, and it is the only way to change the value the
   * running page already has in memory. The previous value is remembered in
   * extension storage so it can be handed back when the queue stops — including
   * on a later visit if the tab was closed mid-queue. */

  function autoNextButton() {
    return document.querySelector('button[aria-label="Auto Next"]');
  }

  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch { return {}; }
  }

  function autoNextOn() {
    const btn = autoNextButton();
    if (btn) return btn.classList.contains('text-primary');
    return readPrefs().autoNext !== false;
  }

  async function ensureAutonextOff() {
    if (!parseWatch()) return;
    const btn = autoNextButton();
    if (!btn) return;
    if (state.autonextRestore === null && btn.classList.contains('text-primary')) {
      state.autonextRestore = true;
      await save();
    }
    if (btn.classList.contains('text-primary')) btn.click();
  }

  async function restoreAutonext() {
    if (state.autonextRestore !== true) { state.autonextRestore = null; return; }
    const btn = autoNextButton();
    if (btn && !btn.classList.contains('text-primary')) {
      btn.click();
    } else if (!btn) {
      /* no watch toolbar on this page: make the next watch page load with
       * the preference back on */
      try {
        const prefs = { ...readPrefs() };
        if (prefs.autoNext === false) {
          prefs.autoNext = true;
          localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        }
      } catch { /* private mode */ }
    }
    state.autonextRestore = null;
  }

  /* -------------------------------------------------------------- playback */

  let lastNavigation = 0;
  let driftGuardUntil = 0;

  function currentItem() {
    return state.running ? state.items[state.cursor] || null : null;
  }

  function pageMatches(item) {
    const loc = parseWatch();
    return !!loc && loc.id === item.id && loc.ep === item.ep;
  }

  function findQueued(loc) {
    if (!loc) return -1;
    return state.items.findIndex((it) => it.id === loc.id && it.ep === loc.ep);
  }

  async function startQueue(index = 0) {
    if (!state.items.length) { toast('Queue is empty'); return; }
    const i = Math.min(Math.max(0, index), state.items.length - 1);
    state.autonextRestore = null;
    await goTo(i);
  }

  async function stopQueue(reason) {
    const wasRunning = state.running;
    state.running = false;
    await restoreAutonext();
    await save();
    if (panelEl) renderPanel();
    if (wasRunning && reason) toast(reason);
  }

  async function finishQueue() {
    state.running = false;
    state.cursor = 0;
    await restoreAutonext();
    await save();
    if (panelEl) renderPanel();
    toast('<b>Queue finished.</b> Added titles are still in the list.');
  }

  async function advance() {
    if (!state.running) return;
    const next = nextIndex(state.items, state.cursor, 1);
    if (next < 0) { await finishQueue(); return; }
    await goTo(next);
  }

  /** Keep the page and the queue in agreement. */
  async function syncWatch() {
    const loc = parseWatch();
    if (!loc) {
      /* left the watch page while a run was active: pause, do not fight the
       * user. A fresh start is one click away. */
      if (state.running) await stopQueue('Queue paused — you left the watch page.');
      return;
    }

    const item = currentItem();
    if (!item) {
      /* Not running, but the page was opened from the queue list before a
       * reload: nothing to do. */
      return;
    }

    if (pageMatches(item)) {
      await ensureAutonextOff();
      return;
    }

    const idx = findQueued(loc);
    if (idx >= 0) {
      /* the user opened a different queued episode: follow them */
      state.cursor = idx;
      await save();
      await ensureAutonextOff();
      return;
    }

    /* the URL is neither the queued episode nor another queue item. If we just
     * navigated, give the page a moment; otherwise this is the site's own
     * auto-next (or a manual jump) and the queue is authoritative. */
    if (Date.now() - lastNavigation < 6000) return;
    if (Date.now() < driftGuardUntil) return;
    driftGuardUntil = Date.now() + 5000;
    location.assign(watchTarget(item));
  }

  /* The site is an SPA: it can route from the grid to a watch page (and from
   * episode to episode) without a document load, so the player message is
   * listened for on every page, not only the one that booted on /watch. */
  let playerMessagesWired = false;

  function wirePlayerMessages() {
    if (playerMessagesWired) return;
    playerMessagesWired = true;
    window.addEventListener('message', (e) => {
      const data = e.data;
      if (!data || data.source !== 'better-reanime-queue') return;
      /* The player frame lives on flixcloud.cc; the page itself is trusted too
       * (the harness drives the same message from the page). Anything else is
       * ignored, so a random embed cannot advance the queue. */
      try {
        if (e.origin && e.origin !== 'null' && e.origin !== location.origin &&
            !/flixcloud\.cc$/i.test(new URL(e.origin).hostname)) return;
      } catch { return; }
      if (data.event === 'ended' && state.running && currentItem() && pageMatches(currentItem())) advance();
    });
  }

  function initWatchPage() {
    wirePlayerMessages();
    if (!parseWatch()) return;
    syncWatch();
  }

  /* ---------------------------------------------------------------- toasts */

  let toastEl = null;
  let toastTimer = null;

  function toast(html, ms = 3800) {
    if (toastEl) toastEl.remove();
    clearTimeout(toastTimer);
    toastEl = document.createElement('div');
    toastEl.className = 'rq-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.innerHTML = `<span>${html}</span>`;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'rq-toast-x';
    x.textContent = '✕';
    x.setAttribute('aria-label', 'Dismiss');
    x.addEventListener('click', () => { if (toastEl) toastEl.remove(); toastEl = null; });
    toastEl.appendChild(x);
    document.documentElement.appendChild(toastEl);
    toastTimer = setTimeout(() => { if (toastEl) toastEl.remove(); toastEl = null; }, ms);
  }

  /* ------------------------------------------------------------ header button */

  const BTN_ID = 'ra-queue-btn';

  function headerHost() {
    const cta = document.querySelector('header button.header-cta');
    if (cta && cta.parentElement) return { parent: cta.parentElement, before: cta };
    const lang = document.querySelector('header .title-lang');
    if (lang && lang.parentElement) return { parent: lang.parentElement, before: lang };
    const header = document.querySelector('header');
    if (!header) return null;
    return { parent: header.querySelector('div.relative.z-10') || header, before: null };
  }

  function buildQueueButton() {
    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.className = 'ra-random-btn ra-history-btn ra-queue-btn';
    btn.title = 'Episode queue';
    btn.setAttribute('aria-label', 'Episode queue');
    btn.innerHTML = QUEUE_SVG;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPanel();
    });
    return btn;
  }

  function mountButton() {
    if (document.getElementById(BTN_ID)) return;
    const host = headerHost();
    if (!host || !host.parent) return;
    const btn = buildQueueButton();
    const settings = document.getElementById('ra-settings-btn');
    const history = document.getElementById('ra-history-btn');
    const random = document.getElementById('ra-random-btn');
    if (settings && settings.parentElement) settings.parentElement.insertBefore(btn, settings.nextSibling);
    else if (history && history.parentElement) history.parentElement.insertBefore(btn, history.nextSibling);
    else if (random && random.parentElement) random.parentElement.insertBefore(btn, random.nextSibling);
    else if (host.before && host.before.parentElement === host.parent) host.parent.insertBefore(btn, host.before);
    else host.parent.appendChild(btn);
    renderBadge();
  }

  function renderBadge() {
    syncCardStates();
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    const remaining = state.running
      ? Math.max(0, state.items.length - state.cursor)
      : state.items.length;
    let badge = btn.querySelector('.ra-queue-count');
    if (!remaining) {
      if (badge) badge.remove();
      btn.toggleAttribute('data-running', !!state.running);
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'ra-queue-count';
      btn.appendChild(badge);
    }
    badge.textContent = String(remaining);
    btn.toggleAttribute('data-running', !!state.running);
  }

  /* ------------------------------------------------------------ card buttons */

  const CARD_ATTR = 'data-rq-card';
  const WATCH_ATTR = 'data-rq-watch';
  const SEARCH_ATTR = 'data-rq-search';

  function animeIdFromHref(href) {
    if (!href) return '';
    const m = /\/anime\/([^/?#]+)/.exec(href);
    return m ? decodeURIComponent(m[1]) : '';
  }

  /** `/watch/<id>?ep=<n>&lang=<sub|dub>` — the href the site's cards use. */
  function watchFromHref(href) {
    if (!href) return null;
    const m = /\/watch\/([^/?#]+)/.exec(href);
    if (!m) return null;
    const q = /\?([^#]*)/.exec(href);
    const params = new URLSearchParams(q ? q[1] : '');
    const raw = params.get('ep');
    const num = Number(raw);
    /* The Latest Episodes rail links to `?ep=latest`, and a bare /watch/<id>
     * also means "wherever this show is now". Treating either as episode 1
     * queued the pilot — the episode number has to be resolved before storing
     * (see resolveLatestEpisode). */
    const latest = raw === null || raw === 'latest' || !Number.isFinite(num) || num < 1;
    return {
      id: decodeURIComponent(m[1]),
      ep: latest ? null : Math.floor(num),
      latest,
      lang: params.get('lang') === 'dub' ? 'dub' : 'sub'
    };
  }

  /** Language a latest-episode add carries. `latest` links have no `lang` at
   *  all, so the queue takes it from the picker settings instead of the href;
   *  only an exact 'dub' wins and every other value is 'sub'. */
  function pickLatestLang(settings) {
    const value = settings && settings.latestLang;
    /* lib/theme.js owns the coercion; the inline copy covers a page that
     * somehow loaded this file without it. */
    const norm = BRA && typeof BRA.normalizeLatestLang === 'function'
      ? BRA.normalizeLatestLang
      : (v) => (v === 'dub' ? 'dub' : 'sub');
    return norm(value) === 'dub' ? 'dub' : 'sub';
  }

  /* ---------------------------------------------------- latest aired lookup */

  /* One public endpoint backs the Latest Episodes rail: it carries the episode
   * number each card links to through `?ep=latest`. Cached for a minute, and
   * the per-title detail is the fallback when the rail has moved on. */
  const LATEST_TTL = 60 * 1000;
  let latestMap = null;
  let latestAt = 0;

  function parseMinutes(value) {
    const n = parseInt(String(value == null ? '' : value).replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
  }

  async function loadLatestMap(force = false) {
    if (!force && latestMap && Date.now() - latestAt < LATEST_TTL) return latestMap;
    const map = new Map();
    try {
      const d = await getJSON(`${API}/home/latest-aired?limit=60`);
      for (const row of d.data || []) {
        const ep = Number(row && row.episode && row.episode.episode_number);
        if (!row || !row.anime_id || !(ep > 0)) continue;
        const title = row.title && (row.title.english || row.title.user_preferred || row.title.romaji);
        map.set(row.anime_id, {
          ep: Math.floor(ep),
          title: title || '',
          cover: (row.cover_image && (row.cover_image.large || row.cover_image.medium)) || '',
          duration: parseMinutes(row.duration)
        });
      }
      latestMap = map;
      latestAt = Date.now();
    } catch { /* keep the previous map; the detail fallback still works */ }
    return map;
  }

  /* The per-title episode list is the only source that says which language
   * each episode actually has. The rail (and `last_episode`) name one
   * language's episode, so a Sub pick on a show whose dub is behind read the
   * dub's number. Cached for a minute — "no answer" included, so a card click
   * costs at most one request. */
  const LANGS_TTL = 60 * 1000;
  const langMaps = new Map();

  /** `{ep: {sub, dub, playable}}` for a title, or null when the list is unavailable. */
  async function loadEpisodeLangs(id) {
    const cached = langMaps.get(id);
    if (cached && Date.now() - cached.at < LANGS_TTL) return cached.map;

    let map = null;
    try {
      const rows = [];
      /* limit=2000 covers a whole show; a server that caps the page anyway is
       * walked by offset, three pages at most. */
      for (let page = 0; page < 3; page += 1) {
        const d = await getJSON(`${API}/anime/${encodeURIComponent(id)}/episodes?limit=2000&offset=${rows.length}`);
        const data = (d && Array.isArray(d.data)) ? d.data : [];
        const total = Number(d && d.total) || data.length;
        rows.push(...data);
        if (!data.length || rows.length >= total) break;
      }
      if (rows.length) {
        map = new Map();
        for (const row of rows) {
          const ep = Number(row && row.episode_number);
          if (!(ep > 0)) continue;
          const key = Math.floor(ep);
          const prev = map.get(key) || { sub: false, dub: false, playable: false };
          map.set(key, {
            sub: prev.sub || row.subbed === true,
            dub: prev.dub || row.dubbed === true,
            playable: prev.playable || row.playable !== false
          });
        }
      }
    } catch { map = null; }
    langMaps.set(id, { at: Date.now(), map });
    return map;
  }

  /** Episode number a `?ep=latest` link currently stands for, or null.
   *
   *  `lang` 'dub' takes the newest dubbed episode, everything else the newest
   *  subbed one. Source order: episode list, title detail counts, latest-aired
   *  rail (which only knows one language, hence last). */
  async function resolveLatestEpisode(id, lang) {
    const dub = lang === 'dub';

    const map = await loadEpisodeLangs(id);
    if (map) {
      let best = 0;
      for (const [ep, flags] of map) {
        if (flags.playable === false) continue;
        if ((dub ? flags.dub : flags.sub) !== true) continue;
        if (ep > best) best = ep;
      }
      if (best > 0) return { ep: best, meta: null };
    }

    try {
      const detail = await getJSON(`${API}/anime/${encodeURIComponent(id)}`);
      const own = Number(dub ? detail.dubbed : detail.subbed);
      const other = Number(dub ? detail.subbed : detail.dubbed);
      let n = own;
      /* only trust `last_episode` when the detail knows neither language's
       * count — otherwise it would hand a dub pick the sub's number again */
      if (!(n > 0) && !(other > 0)) n = Number(detail.last_episode) || Number(detail.episodes_total);
      if (n > 0) return { ep: Math.floor(n), meta: null };
    } catch {}

    const hit = (await loadLatestMap()).get(id);
    if (hit) return { ep: hit.ep, meta: hit };
    return null;
  }

  function cardMeta(anchor) {
    const titleEl = anchor.querySelector('[data-anime-title], h4, h3');
    const img = anchor.querySelector('img');
    return {
      title: (titleEl && titleEl.textContent.trim()) || (img && img.alt) || 'Untitled',
      cover: img ? img.currentSrc || img.src : ''
    };
  }

  /** A card is a poster/link we can hang the button on, not header chrome. */
  function usableCard(anchor) {
    if (!anchor.querySelector('img')) return false;
    if (anchor.closest('#ra-queue-panel, .rq-stage, header, nav, footer')) return false;
    return true;
  }

  /* Buttons go in six per frame instead of all at once. Appending three dozen
   * of them in a single pass restyles every card at the same moment, which cost
   * the page ~300 ms to a full grid on /home; six per frame is invisible, since
   * a button only appears when its card is hovered. */
  const insertQueue = [];
  let insertFrame = 0;

  function pumpInserts() {
    if (insertFrame) return;
    insertFrame = requestAnimationFrame(() => {
      insertFrame = 0;
      for (const job of insertQueue.splice(0, 6)) {
        try { job(); } catch { /* card went away mid-queue */ }
      }
      if (insertQueue.length) pumpInserts();
    });
  }

  function enqueueButton(anchor, btn) {
    insertQueue.push(() => placeButton(anchor, btn));
    pumpInserts();
  }

  /* Placing the button must not read layout or computed style: with a skin's
   * stylesheet loaded, getComputedStyle() forces a synchronous restyle of the
   * whole grid (~100 ms on a 250-card page) and this runs once per card. The
   * host is made relative by `.rq-host` in queue.css, so no read is needed. */
  function placeButton(anchor, btn) {
    anchor.classList.add('rq-host');
    anchor.appendChild(btn);
    queueMeasure(btn);
  }

  function scanCards() {
    const anchors = document.querySelectorAll(`a[href*="/anime/"]:not([${CARD_ATTR}])`);
    for (const anchor of anchors) {
      anchor.setAttribute(CARD_ATTR, '1');
      if (!usableCard(anchor)) continue;
      const id = animeIdFromHref(anchor.getAttribute('href'));
      if (!id) continue;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rq-add';
      btn.title = 'Add episodes to queue';
      btn.setAttribute('aria-label', 'Add to queue');
      btn.innerHTML = PLUS_SVG;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPicker(id, cardMeta(anchor));
      });
      enqueueButton(anchor, btn);
    }
  }

  /* Latest Episodes / Continue Watching cards already point at one episode.
   * Queuing that episode needs no picker: parse the href and store one item. */
  function scanWatchCards() {
    const anchors = document.querySelectorAll(`a[href*="/watch/"]:not([${WATCH_ATTR}])`);
    for (const anchor of anchors) {
      anchor.setAttribute(WATCH_ATTR, '1');
      if (!usableCard(anchor)) continue;
      if (anchor.querySelector('.rq-add')) continue;
      const loc = watchFromHref(anchor.getAttribute('href'));
      if (!loc) continue;
      /* Only cards: an episode-list chip or a "resume" link is not a card.
       * Every AnimeCard the site renders carries a title element. The watch
       * page's own episode list (a.ep-card) is a full-width row with a date
       * column at the right edge — a disc there would sit on the date, and the
       * row already is the episode. */
      if (anchor.matches('.ep-card') || anchor.closest('.ep-card')) continue;
      if (!anchor.querySelector('[data-anime-title], h4, h3')) continue;
      const meta = cardMeta(anchor);
      if (!meta.title || meta.title === 'Untitled') continue;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rq-add rq-add-ep';
      btn.dataset.rqEp = loc.latest ? `${loc.id}|latest` : `${loc.id}|${loc.ep}`;
      btn.title = loc.latest ? 'Queue the latest episode' : `Queue episode ${loc.ep}`;
      btn.setAttribute('aria-label', loc.latest
        ? `Queue the latest episode of ${meta.title}`
        : `Queue episode ${loc.ep} of ${meta.title}`);
      const queued = !loc.latest && state.items.some((it) => it.id === loc.id && it.ep === loc.ep);
      if (queued) { btn.setAttribute('data-added', '1'); btn.innerHTML = CHECK_SVG; }
      else btn.innerHTML = PLUS_SVG;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        addEpisodeFromCard(btn, loc, meta);
      });
      enqueueButton(anchor, btn);
    }
  }

  async function addEpisodeFromCard(btn, loc, meta) {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';

    /* Settings once, up front: a `?ep=latest` card has no language of its own,
     * so the number and the language have to come from the same decision. */
    const settings = await readSettings();
    const lang = loc.latest ? pickLatestLang(settings) : loc.lang;

    let res = { added: 0, dup: 0 };
    let ep = loc.ep;
    let title = meta.title;
    let cover = meta.cover;
    let duration = 0;

    try {
      if (loc.latest) {
        /* `?ep=latest` (Latest Episodes) and bare /watch links: ask the site
         * which episode that is now. Never silently fall back to 1 — that is
         * what queued the pilot instead of the episode on the card. */
        const resolved = await resolveLatestEpisode(loc.id, lang);
        if (!resolved) {
          toast(`Couldn’t work out the latest episode of <b>${esc(meta.title)}</b>. Open the title and queue it there.`);
          return;
        }
        ep = resolved.ep;
        if (resolved.meta) {
          cover = cover || resolved.meta.cover;
          title = title || resolved.meta.title;
          duration = resolved.meta.duration || 0;
        }
      }

      res = await addItems([{ id: loc.id, ep, lang, title, cover, duration }]);
    } catch {
      toast(`Couldn’t add <b>${esc(title)}</b> to the queue.`);
      return;
    } finally {
      delete btn.dataset.busy;
    }

    if (res.added) {
      toast(`<b>${esc(title)}</b> · EP ${ep} queued.`);
      btn.setAttribute('data-added', '1');
      btn.innerHTML = CHECK_SVG;
    } else if (res.dup) {
      toast(`<b>${esc(title)}</b> · EP ${ep} is already in the queue.`);
    }
  }

  /** Keep the direct-add buttons in step with the stored queue. */
  function syncCardStates() {
    for (const btn of document.querySelectorAll('.rq-add[data-rq-ep]')) {
      const [id, ep] = String(btn.dataset.rqEp || '').split('|');
      if (!id) continue;
      const queued = state.items.some((it) => it.id === id && it.ep === Number(ep));
      const marked = btn.hasAttribute('data-added');
      if (queued === marked) continue;
      if (queued) { btn.setAttribute('data-added', '1'); btn.innerHTML = CHECK_SVG; }
      else { btn.removeAttribute('data-added'); btn.innerHTML = PLUS_SVG; }
    }
  }

  /* ------------------------------------------------------- quick-search rows */

  /* Rows are `li.search-row[role="option"]` with a cover, a title and a
   * chevron — no anchor and no id. The id is looked up once per title through
   * the public search API and remembered for the session. */

  const ID_CACHE_KEY = 'rq_search_ids';
  const idCache = new Map();

  function readIdCache() {
    try {
      const raw = sessionStorage.getItem(ID_CACHE_KEY);
      const map = raw ? JSON.parse(raw) : null;
      return map && typeof map === 'object' ? map : {};
    } catch { return {}; }
  }

  function writeIdCache(key, id) {
    const map = readIdCache();
    map[key] = { id, at: Date.now() };
    const keys = Object.keys(map);
    if (keys.length > 240) for (const k of keys.slice(0, keys.length - 240)) delete map[k];
    try { sessionStorage.setItem(ID_CACHE_KEY, JSON.stringify(map)); } catch {}
  }

  function rowTitle(row) {
    const label = (row.getAttribute('aria-label') || '').trim();
    if (label) return label;
    const el = row.querySelector('[data-anime-title], h3, h4');
    return el ? el.textContent.trim() : '';
  }

  async function resolveAnimeId(title) {
    const key = titleKey(title);
    if (!key) return '';
    if (idCache.has(key)) return idCache.get(key);

    const stored = readIdCache()[key];
    if (stored && stored.id && Date.now() - Number(stored.at || 0) < 12 * 60 * 60 * 1000) {
      idCache.set(key, stored.id);
      return stored.id;
    }

    const data = await getJSON(`${API}/search?q=${encodeURIComponent(title)}&limit=5`).catch(() => null);
    const results = (data && Array.isArray(data.results)) ? data.results : [];
    if (!results.length) return '';

    const names = (row) => {
      const t = row && row.title;
      if (!t) return [];
      if (typeof t === 'string') return [t];
      return [t.english, t.romaji, t.native].filter((v) => typeof v === 'string' && v);
    };
    const hit = results.find((r) => names(r).some((n) => titleKey(n) === key))
      /* a row may carry a year suffix or drop a subtitle the catalogue keeps */
      || results.find((r) => names(r).some((n) => {
        const k = titleKey(n);
        return k.length > 3 && (k.startsWith(key) || key.startsWith(k));
      }))
      || results[0];
    const id = hit && (hit.anime_id || hit.id);
    if (!id) return '';
    const out = String(id);
    idCache.set(key, out);
    writeIdCache(key, out);
    return out;
  }

  function scanSearchRows() {
    const rows = document.querySelectorAll(`li.search-row[role="option"]:not([${SEARCH_ATTR}])`);
    for (const row of rows) {
      row.setAttribute(SEARCH_ATTR, '1');
      if (row.closest('#ra-queue-panel, .rq-stage')) continue;
      if (row.querySelector('.rq-add')) continue;
      const title = rowTitle(row);
      if (!title) continue;
      const img = row.querySelector('img');

      row.classList.add('rq-host');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rq-add rq-add-row rq-add-search';
      btn.title = `Add episodes of ${title} to the queue`;
      btn.setAttribute('aria-label', `Add ${title} to the queue`);
      btn.innerHTML = PLUS_SVG;
      /* the row itself navigates on click; keep our click out of its handlers */
      for (const type of ['pointerdown', 'mousedown', 'click']) {
        btn.addEventListener(type, (e) => e.stopPropagation());
      }
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        if (btn.dataset.busy === '1') return;
        btn.dataset.busy = '1';
        let id = '';
        try { id = await resolveAnimeId(title); } finally { delete btn.dataset.busy; }
        if (!id) {
          toast(`Could not find <b>${esc(title)}</b> in the catalogue.`);
          return;
        }
        openPicker(id, { title, cover: img ? img.currentSrc || img.src : '' });
      });
      /* Put the button in the row's flex flow, just before the chevron: an
       * absolutely positioned disc would sit on top of a long title. As a flex
       * item the title truncates to make room, like any other trailing control. */
      const chevron = row.lastElementChild;
      if (chevron && chevron !== btn && !chevron.querySelector('img')) row.insertBefore(btn, chevron);
      else row.appendChild(btn);
    }
  }

  function scanSurfaces() {
    scanCards();
    scanWatchCards();
    scanSearchRows();
  }

  /* The queue button on every card is chrome, not content. Inserting three dozen
   * of them (each a DOM node, a class and a measured rect) while the site is
   * still rendering its grid costs the page its first frames — the cards finish
   * ~1.6 s later than the same page with no buttons. So card decoration waits
   * for the grid to settle: idle time, or 600 ms at the latest. The header
   * button, which is what a user reaches for first, still mounts immediately. */
  let surfaceScanQueued = false;
  function deferSurfaceScan() {
    if (surfaceScanQueued) return;
    surfaceScanQueued = true;
    const run = () => { surfaceScanQueued = false; scanSurfaces(); };
    /* Waiting for `load` matters: requestIdleCallback alone fires in the gaps
     * between the site's own card batches, so the buttons still land in the
     * middle of the grid render (~2.0 s to a full grid). After load the grid is
     * up, and the buttons cost the page nothing it can see — they are invisible
     * until hover anyway. */
    const later = () => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 800 });
      else setTimeout(run, 400);
    };
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', () => setTimeout(later, 250), { once: true });
  }

  /* Measuring is batched: queue the buttons, then read every rect in one frame
   * (all reads, then all writes) instead of one rAF and one forced layout per
   * card. Cards that are not laid out yet are retried by refineRowButtons(). */
  const pendingMeasure = new Set();
  let measureFrame = 0;

  function queueMeasure(btn) {
    pendingMeasure.add(btn);
    if (measureFrame) return;
    measureFrame = requestAnimationFrame(() => {
      measureFrame = 0;
      const batch = [...pendingMeasure];
      pendingMeasure.clear();
      const marks = [];
      for (const b of batch) {
        if (!b || b.dataset.measured === '1') continue;
        const anchor = b.parentElement;
        if (!anchor) continue;
        const r = anchor.getBoundingClientRect();
        if (!r.height) continue; /* not laid out yet — refineRowButtons retries */
        marks.push([b, r.height < 96 || r.width / r.height > 1.7]);
      }
      for (const [b, isRow] of marks) {
        b.dataset.measured = '1';
        if (isRow) b.classList.add('rq-add-row');
      }
    });
  }

  function measureCard(btn) { queueMeasure(btn); }

  function refineRowButtons() {
    for (const btn of document.querySelectorAll('.rq-add')) {
      if (btn.dataset.measured === '1') continue;
      queueMeasure(btn);
    }
  }

  /* ------------------------------------------------------------ episode data */

  const epCache = new Map();

  async function getJSON(url) {
    const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res.json();
  }

  function readEpCache(id) {
    if (epCache.has(id)) return epCache.get(id);
    try {
      const raw = sessionStorage.getItem(EP_CACHE_PREFIX + id);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.list)) return null;
      if (parsed.at && Date.now() - parsed.at > 30 * 60 * 1000) return null;
      epCache.set(id, parsed);
      return parsed;
    } catch { return null; }
  }

  function writeEpCache(id, value) {
    epCache.set(id, value);
    try { sessionStorage.setItem(EP_CACHE_PREFIX + id, JSON.stringify({ ...value, at: Date.now() })); } catch {}
  }

  /** Detail + first page of episodes. Returns {detail, list, total, next}. */
  async function loadEpisodes(id) {
    const cached = readEpCache(id);
    const detailP = getJSON(`${API}/anime/${encodeURIComponent(id)}`).catch(() => null);

    if (cached && cached.complete && cached.list.length) {
      return { detail: await detailP, list: cached.list, total: cached.total, next: null, complete: true };
    }

    const [detail, page] = await Promise.all([
      detailP,
      getJSON(`${API}/anime/${encodeURIComponent(id)}/episodes?limit=100&offset=0`).catch(() => null)
    ]);

    const list = (page && Array.isArray(page.data)) ? page.data.slice() : [];
    const total = (page && Number(page.total)) || list.length;
    const next = list.length < total ? list.length : null;
    if (list.length) writeEpCache(id, { list, total, complete: !next });

    /* a movie can honestly return zero episodes; offer the single playable
     * item the site itself uses */
    if (!list.length) {
      const count = Number(detail && (detail.episodes_total || detail.subbed || detail.dubbed)) || 0;
      if (count <= 1) {
        list.push({ episode_number: 1, title: 'Movie', duration: (detail && detail.duration) || 0, subbed: true, dubbed: !!detail && !!detail.dubbed, playable: true });
      }
    }
    return { detail, list, total: Math.max(total, list.length), next, complete: !next };
  }

  async function loadMoreEpisodes(id) {
    const cached = readEpCache(id);
    const have = cached ? cached.list.length : 0;
    const page = await getJSON(`${API}/anime/${encodeURIComponent(id)}/episodes?limit=100&offset=${have}`).catch(() => null);
    if (!page) return null;
    const merged = (cached ? cached.list : []).concat(Array.isArray(page.data) ? page.data : []);
    const total = Number(page.total) || merged.length;
    const next = merged.length < total ? merged.length : null;
    writeEpCache(id, { list: merged, total, complete: !next });
    return { list: merged, total, next };
  }

  /* -------------------------------------------------------------- modal shell */

  let stageEl = null;

  function closeStage() {
    if (stageEl) { stageEl.remove(); stageEl = null; }
    document.documentElement.style.removeProperty('overflow');
    panelEl = null;
    pickerEl = null;
  }

  function openStage(extraClass = '') {
    closeStage();
    stageEl = document.createElement('div');
    stageEl.className = 'rq-stage';
    stageEl.addEventListener('mousedown', (e) => { if (e.target === stageEl) closeStage(); });
    const card = document.createElement('div');
    card.className = `rq-card ${extraClass}`.trim();
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    stageEl.appendChild(card);
    document.documentElement.appendChild(stageEl);
    document.documentElement.style.overflow = 'hidden';
    return card;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function button(label, cls, onClick, html) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `rq-btn ${cls || ''}`.trim();
    if (html) btn.innerHTML = html;
    if (label) btn.appendChild(document.createTextNode(label));
    btn.addEventListener('click', onClick);
    return btn;
  }

  /* ------------------------------------------------------------ picker modal */

  let pickerEl = null;

  function yearOf(detail) {
    const y = detail && (detail.season_year || (detail.start_date && String(detail.start_date).slice(0, 4)));
    return y ? String(y) : '';
  }

  function scoreOf(detail) {
    const s = Number(detail && detail.average_score);
    return Number.isFinite(s) && s > 0 ? (s / 10).toFixed(1) : '';
  }

  async function openPicker(animeId, meta) {
    const card = openStage();
    card.innerHTML = '';
    const head = el('div', 'rq-head');
    head.append(el('span', 'rq-kicker', 'Add to queue'), el('h2', '', meta.title || ''));
    const close = el('button', 'rq-x rq-grow');
    close.type = 'button';
    close.innerHTML = CLOSE_SVG;
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeStage);
    head.appendChild(close);
    card.appendChild(head);

    const body = el('div', 'rq-body');
    body.textContent = 'Loading episodes…';
    card.appendChild(body);
    const foot = el('div', 'rq-foot');
    card.appendChild(foot);

    let data;
    try {
      data = await loadEpisodes(animeId);
    } catch (err) {
      body.textContent = '';
      body.appendChild(el('p', 'rq-empty', 'Could not load this title. Try again in a moment.'));
      foot.appendChild(button('Close', 'rq-ghost', closeStage));
      return;
    }

    const detail = data.detail || {};
    const title = (detail.title && (detail.title.english || detail.title.user_preferred || detail.title.romaji)) || meta.title || 'Untitled';
    const cover = (detail.cover_image && (detail.cover_image.large || detail.cover_image.medium)) || meta.cover || '';
    const subCount = Number(detail.subbed) || 0;
    const dubCount = Number(detail.dubbed) || 0;

    head.querySelector('h2').textContent = title;

    const selected = new Set();
    let lang = subCount > 0 || !dubCount ? 'sub' : 'dub';
    let list = data.list;
    let next = data.next;

    const chosen = () => {
      const numbers = [...selected].sort((a, b) => a - b);
      return numbers;
    };

    function rowPlayable(ep) {
      if (ep.playable === false) return false;
      if (lang === 'dub') return ep.dubbed !== false;
      return ep.subbed !== false;
    }

    function renderHead() {
      const wrap = el('div', 'rq-picker-head');
      if (cover) {
        const img = el('img', 'rq-cover');
        img.src = cover;
        img.alt = '';
        img.loading = 'lazy';
        wrap.appendChild(img);
      } else {
        wrap.appendChild(el('div', 'rq-cover'));
      }
      const right = el('div');
      right.appendChild(el('h2', '', title));
      const metaRow = el('div', 'rq-picker-meta');
      if (detail.format) metaRow.appendChild(el('span', 'rq-pill', String(detail.format)));
      if (yearOf(detail)) metaRow.appendChild(el('span', 'rq-pill', yearOf(detail)));
      if (scoreOf(detail)) metaRow.appendChild(el('span', 'rq-pill rq-acc', `★ ${scoreOf(detail)}`));
      if (data.total) metaRow.appendChild(el('span', 'rq-pill', `${data.total} ep`));
      right.appendChild(metaRow);

      const langRow = el('div', 'rq-lang');
      langRow.style.marginTop = '10px';
      for (const [id, label, count] of [['sub', 'Sub', subCount], ['dub', 'Dub', dubCount]]) {
        const chip = el('button', 'rq-chip', count ? `${label} · ${count}` : `${label} · none`);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(lang === id));
        chip.disabled = !count;
        if (!count) chip.style.opacity = '0.4';
        chip.addEventListener('click', () => {
          if (!count) return;
          lang = id;
          renderHead();
          renderList();
        });
        langRow.appendChild(chip);
      }
      right.appendChild(langRow);
      wrap.appendChild(right);
      return wrap;
    }

    function renderList() {
      body.innerHTML = '';
      body.appendChild(renderHead());

      const tools = el('div', 'rq-chips');
      tools.style.margin = '0 0 10px';
      const quick = [
        ['All', () => list.forEach((ep) => { if (rowPlayable(ep)) selected.add(Number(ep.episode_number)); })],
        ['First 12', () => list.slice(0, 12).forEach((ep) => { if (rowPlayable(ep)) selected.add(Number(ep.episode_number)); })],
        ['Last 5', () => list.slice(-5).forEach((ep) => { if (rowPlayable(ep)) selected.add(Number(ep.episode_number)); })],
        ['None', () => selected.clear()]
      ];
      for (const [label, fn] of quick) {
        const chip = el('button', 'rq-chip', label);
        chip.type = 'button';
        chip.addEventListener('click', () => { fn(); renderList(); });
        tools.appendChild(chip);
      }

      const from = document.createElement('input');
      from.type = 'number';
      from.min = '1';
      from.max = String(data.total || list.length);
      from.placeholder = 'from ep';
      from.setAttribute('aria-label', 'First episode');
      const to = document.createElement('input');
      to.type = 'number';
      to.min = '1';
      to.max = String(data.total || list.length);
      to.placeholder = 'to ep';
      to.setAttribute('aria-label', 'Last episode');
      const range = el('div', 'rq-range');
      const applyRange = el('button', 'rq-chip', 'Add range');
      applyRange.type = 'button';
      applyRange.addEventListener('click', () => {
        const a = Math.max(1, Number(from.value) || 1);
        const b = Math.max(a, Number(to.value) || a);
        list.forEach((ep) => {
          const n = Number(ep.episode_number);
          if (n >= a && n <= b && rowPlayable(ep)) selected.add(n);
        });
        renderList();
      });
      range.append(from, el('span', 'rq-range-dash', '–'), to, applyRange);
      tools.appendChild(range);
      body.appendChild(tools);

      const listEl = el('div', 'rq-ep-list');
      const shown = list.slice(0, 500);
      for (const ep of shown) {
        const n = Number(ep.episode_number);
        const playable = rowPlayable(ep);
        const row = el('div', 'rq-ep');
        row.setAttribute('role', 'checkbox');
        row.setAttribute('aria-checked', String(selected.has(n)));
        row.setAttribute('aria-disabled', String(!playable));
        row.append(el('span', 'rq-tick', selected.has(n) ? '✓' : ''));
        row.append(el('span', 'rq-epno', String(n)));
        const name = el('span', 'rq-ep-name', ep.title || `Episode ${n}`);
        row.append(name);
        const tags = el('div', 'rq-ep-tags');
        if (ep.is_filler) tags.appendChild(el('span', 'rq-pill', 'Filler'));
        if (ep.is_recap) tags.appendChild(el('span', 'rq-pill', 'Recap'));
        if (!playable) tags.appendChild(el('span', 'rq-pill', lang === 'dub' ? 'No dub' : 'Unavailable'));
        row.append(tags);
        if (playable) {
          row.addEventListener('click', () => {
            if (selected.has(n)) selected.delete(n);
            else selected.add(n);
            renderList();
          });
        }
        listEl.appendChild(row);
      }
      body.appendChild(listEl);

      if (list.length > shown.length) {
        body.appendChild(el('p', 'rq-empty', `Showing the first ${shown.length} of ${data.total} episodes. Use “Add range” for later ones.`));
      }
      if (next) {
        const more = button('Load more episodes', 'rq-ghost', async () => {
          more.disabled = true;
          const page = await loadMoreEpisodes(animeId);
          if (page) { list = page.list; next = page.next; data = { ...data, total: page.total, list: page.list }; }
          renderList();
        });
        body.appendChild(more);
      }

      renderFoot();
    }

    function renderFoot() {
      foot.innerHTML = '';
      const count = selected.size;
      foot.appendChild(el('span', 'rq-kicker', count ? `${count} selected` : 'Nothing selected'));
      const grow = el('span', 'rq-grow');
      foot.appendChild(grow);
      foot.appendChild(button('Cancel', 'rq-ghost', closeStage));
      const add = button(count === 1 ? 'Add 1 episode' : `Add ${count} episodes`, 'rq-primary', async () => {
        const numbers = chosen();
        if (!numbers.length) return;
        const items = numbers.map((n) => {
          const ep = list.find((x) => Number(x.episode_number) === n) || {};
          return {
            id: animeId,
            ep: n,
            lang,
            title,
            cover,
            format: detail.format || '',
            year: yearOf(detail),
            score: scoreOf(detail) ? Number(scoreOf(detail)) : null,
            duration: Number(ep.duration) || Number(detail.duration) || 0,
            epTitle: ep.title || '',
            filler: !!ep.is_filler
          };
        });
        const res = await addItems(items);
        closeStage();
        const bits = [`<b>${res.added}</b> episode${res.added === 1 ? '' : 's'} queued`];
        if (res.dup) bits.push(`${res.dup} already in the queue`);
        toast(bits.join(' · ') + '.');
      }, null);
      add.disabled = count === 0;
      foot.appendChild(add);
    }

    renderList();
  }

  /* --------------------------------------------------------------- queue panel */

  let panelEl = null;

  function renderPanel() {
    if (!panelEl) return;
    panelEl.innerHTML = '';

    const head = el('div', 'rq-head');
    head.appendChild(el('span', 'rq-kicker', state.running ? 'Playing queue' : 'Episode queue'));
    head.appendChild(el('h2', '', `${state.items.length} item${state.items.length === 1 ? '' : 's'}`));
    const close = el('button', 'rq-x rq-grow');
    close.type = 'button';
    close.innerHTML = CLOSE_SVG;
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeStage);
    head.appendChild(close);
    panelEl.appendChild(head);

    const body = el('div', 'rq-body');
    panelEl.appendChild(body);

    const current = state.running ? state.items[state.cursor] : null;
    if (current) {
      const now = el('div', 'rq-item');
      now.setAttribute('data-playing', '1');
      now.style.marginBottom = '12px';
      now.appendChild(el('span', 'rq-idx', '▶'));
      const img = el('img', 'rq-thumb');
      img.src = current.cover || '';
      img.alt = '';
      now.appendChild(img);
      const meta = el('div', 'rq-meta');
      meta.appendChild(el('p', 'rq-title', current.title || current.id));
      const sub = el('p', 'rq-sub');
      sub.append(el('span', 'rq-pill rq-acc', 'Now playing'), el('span', '', `EP ${current.ep}`));
      meta.appendChild(sub);
      now.appendChild(meta);
      const tools = el('div', 'rq-tools');
      const stop = el('button', 'rq-tool');
      stop.type = 'button';
      stop.title = 'Stop the queue';
      stop.innerHTML = STOP_SVG;
      stop.addEventListener('click', () => stopQueue('Queue stopped.'));
      tools.appendChild(stop);
      now.appendChild(tools);
      body.appendChild(now);
    }

    if (!state.items.length) {
      const empty = el('div', 'rq-empty');
      empty.innerHTML = '<b>Nothing queued yet.</b><br>Hover any anime card and press the <b>+</b> Queue button to pick episodes — browse pages, Continue Watching, related series and the search window all have it.';
      body.appendChild(empty);
    } else {
      const list = el('ul', 'rq-items');
      state.items.forEach((item, i) => {
        const li = el('li', 'rq-item');
        if (state.running && i === state.cursor) li.setAttribute('data-playing', '1');
        li.appendChild(el('span', 'rq-idx', String(i + 1)));

        const img = el('img', 'rq-thumb');
        img.src = item.cover || '';
        img.alt = '';
        img.loading = 'lazy';
        li.appendChild(img);

        const meta = el('div', 'rq-meta');
        const title = el('p', 'rq-title', item.title || item.id);
        title.title = 'Play from here';
        title.addEventListener('click', () => startQueue(i));
        meta.appendChild(title);
        const sub = el('p', 'rq-sub');
        sub.appendChild(el('span', 'rq-pill rq-acc', `EP ${item.ep}`));
        sub.appendChild(el('span', 'rq-pill', item.lang === 'dub' ? 'Dub' : 'Sub'));
        if (item.duration) sub.appendChild(el('span', '', `${item.duration} min`));
        if (item.epTitle) sub.appendChild(el('span', '', item.epTitle));
        meta.appendChild(sub);
        li.appendChild(meta);

        const tools = el('div', 'rq-tools');
        const up = el('button', 'rq-tool');
        up.type = 'button';
        up.title = 'Move up';
        up.innerHTML = UP_SVG;
        up.disabled = i === 0;
        up.addEventListener('click', () => moveKey(keyOf(item), -1));
        const down = el('button', 'rq-tool');
        down.type = 'button';
        down.title = 'Move down';
        down.innerHTML = DOWN_SVG;
        down.disabled = i === state.items.length - 1;
        down.addEventListener('click', () => moveKey(keyOf(item), 1));
        const rm = el('button', 'rq-tool');
        rm.type = 'button';
        rm.title = 'Remove';
        rm.setAttribute('data-danger', '1');
        rm.innerHTML = CLOSE_SVG;
        rm.addEventListener('click', () => removeKey(keyOf(item)).then(renderPanel));
        tools.append(up, down, rm);
        li.appendChild(tools);

        list.appendChild(li);
      });
      body.appendChild(list);
    }

    const foot = el('div', 'rq-foot');
    foot.appendChild(button('Clear', 'rq-ghost', async () => {
      if (!state.items.length) return;
      await clearQueue();
      renderPanel();
      toast('Queue cleared.');
    }));
    foot.appendChild(el('span', 'rq-grow'));
    if (state.running) {
      foot.appendChild(button('Stop', '', () => stopQueue('Queue stopped.')));
    } else {
      const play = button('Play queue', 'rq-primary', () => {
        startQueue(0);
        closeStage();
      }, PLAY_SVG);
      play.disabled = !state.items.length;
      foot.appendChild(play);
    }
    panelEl.appendChild(foot);
  }

  function openPanel() {
    const card = openStage('rq-card-sm');
    panelEl = card;
    renderPanel();
  }

  /* ------------------------------------------------------------------- boot */

  function wire() {
    mountButton();
    deferSurfaceScan();
    initWatchPage();

    /* The site renders grids card by card, so this observer fires constantly
     * while a page loads. It used to answer every batch with three
     * document-wide sweeps (each of which, with a skin's stylesheet loaded,
     * costs ~100 ms of style recalc). Now a burst of mutations is coalesced
     * into one scan, and batches that added nothing card-shaped are ignored
     * outright. */
    const CARDISH = 'a[href*="/anime/"], a[href*="/watch/"], li.search-row, header';
    let scanTimer = 0;
    const scheduleScan = () => {
      if (scanTimer) return;
      scanTimer = setTimeout(() => { scanTimer = 0; mountButton(); deferSurfaceScan(); }, 120);
    };
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node.nodeType !== 1) continue;
          /* our own buttons are childList records too — skip them cheaply */
          if (node.classList && node.classList.contains('rq-add')) continue;
          if (node.matches(CARDISH) || node.querySelector(CARDISH)) { scheduleScan(); return; }
        }
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });

    /* SPA fallback: attributes are rewritten constantly, and the site can swap
     * the whole grid without a childList record this observer sees in time. A
     * slow tick covers both, and a hidden tab does no work at all. */
    setInterval(() => {
      if (document.hidden) return;
      mountButton(); deferSurfaceScan(); refineRowButtons();
    }, 1800);

    /* watch page: keep auto-next off and the URL on the queued episode */
    setInterval(async () => {
      if (!state.running) return;
      if (!parseWatch()) { await stopQueue('Queue paused — you left the watch page.'); return; }
      if (autoNextOn()) await ensureAutonextOff();
      await syncWatch();
    }, 1500);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && stageEl) { e.stopPropagation(); closeStage(); }
    }, true);

    /* theme switches repaint the site; the queue chrome reads the same vars,
     * so nothing else to do — but keep the badge in step with storage edits
     * made from settings or another tab */
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[KEY]) return;
        state = normalize(changes[KEY].newValue);
        renderBadge();
        if (panelEl) renderPanel();
      });
    } catch { /* harness */ }
  }

  (async function boot() {
    await load();
    wire();
    /* restore auto-next if a previous run was interrupted off-site */
    if (!state.running && state.autonextRestore === true && parseWatch()) {
      await restoreAutonext();
      await save();
    }
    renderBadge();
  })();

  /* Public hook for the random card and settings: open the picker for a title,
   * open the queue, start/stop it. Small on purpose. */
  window.__raQueue = {
    openPicker,
    open: openPanel,
    start: startQueue,
    stop: stopQueue,
    toast,
    get state() { return state; }
  };

  /* Test hook: node --test loads this file in a vm with a stub DOM and reads
   * the pure model helpers. Absent on a real page. */
  if (window.__raQueueTest) {
    window.__raQueueTest = { normalize, cleanItem, keyOf, addTo, nextIndex, watchTarget, parseWatch, watchFromHref, pickLatestLang, resolveLatestEpisode, loadLatestMap, loadEpisodeLangs, titleKey, MAX_ITEMS };
  }
})();
