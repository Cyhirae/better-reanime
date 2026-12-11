/* Better Re:ANIME — random picker
 *
 * Adds a RANDOM button (and a history button) to the reanime.cz header. A pick
 * is only offered when the site reports hosted episodes for it (subbed > 0 ||
 * dubbed > 0) and the detail endpoint confirms can_watch.
 *
 * Data source: https://reanime.cz/api/v1/search?q=&format=<FMT>&limit=50&offset=<N>
 *   - `format` filters server-side (TV, MOVIE, OVA, ONA, SPECIAL, MUSIC)
 *   - `subbed` / `dubbed` > 0 means the site actually hosts episodes
 *   - `/api/v1/anime/<id>` `can_watch` is the authoritative check, done per pick
 *
 * Adapted from Cyhirae/ReAnimeRandom (MIT) — see THIRD-PARTY.md. The card and
 * history panel follow the extension's selected theme via --ra-* custom
 * properties pushed onto the shadow host by applyTheme().
 */
(() => {
  if (window.__raRandomLoaded) return;
  window.__raRandomLoaded = true;

  const API = '/api/v1';
  const TOTALS_KEY = 'ra_totals_v1';
  const RECENT_KEY = 'recent';
  const HISTORY_KEY = 'history';
  const HISTORY_MAX = 40;
  const TOTALS_TTL = 6 * 60 * 60 * 1000; // 6h
  const RECENT_MAX = 40;
  const KEEP_KEY = 'ra_keep_v1';
  const BAN_KEY = 'ra_ban_v1';
  const KEEP_MAX = 200;
  const BAN_MAX = 400;

  /* 1.6.0 extras. lib/features.js is loaded just before this script, and every
   * extra is gated on its own switch, so "all off" runs the 1.5.0 planner. */
  const FEAT = window.__braFeatures || null;
  let features = FEAT ? FEAT.defaults() : null;

  const featOn = (id) => (FEAT && features ? FEAT.isOn(features, id) : false);

  async function loadFeatures() {
    if (!FEAT) return;
    try { features = await FEAT.get(); } catch { features = FEAT.defaults(); }
    try { FEAT.watch((next) => { features = next; }); } catch {}
  }

  /* Picker settings live in lib/theme.js, which the manifest loads first in
   * this content script — the popup's Random tab reads the same tables. */
  const DEFAULTS = window.__bra.DEFAULTS;
  const FORMATS = window.__bra.FORMATS;
  const GENRES = window.__bra.GENRES || [];

  const FORMAT_LABEL = {
    TV: 'TV series',
    MOVIE: 'movie',
    OVA: 'OVA',
    ONA: 'ONA',
    SPECIAL: 'special'
  };

  /* ---------------------------------------------------------------- storage */

  const store = {
    get(key) {
      return new Promise((resolve) => {
        chrome.storage.local.get([key], (o) => resolve(o ? o[key] : undefined));
      });
    },
    set(key, value) {
      chrome.storage.local.set({ [key]: value });
    }
  };

  async function getSettings() {
    const saved = (await store.get('settings')) || {};
    return { ...DEFAULTS, ...saved };
  }

  /* ------------------------------------------------------------------ utils */

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getJSON(url) {
    const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    return res.json();
  }

  function stripHTML(s) {
    if (!s) return '';
    const div = document.createElement('div');
    div.innerHTML = String(s).replace(/<br\s*\/?>/gi, ' ');
    return (div.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function prettyTitle(t) {
    if (!t) return 'Untitled';
    return t.english || t.user_preferred || t.romaji || t.native || 'Untitled';
  }

  function isHosted(item) {
    return (item.subbed || 0) > 0 || (item.dubbed || 0) > 0;
  }

  /** "24m" / "24 min" / 24 -> 24. Unparseable runs cost nothing. */
  function durationMinutes(value) {
    const n = parseInt(String(value == null ? '' : value).replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
  }

  function normalizeGenres(list) {
    const known = new Set(GENRES);
    return (Array.isArray(list) ? list : []).filter((g) => known.has(g));
  }

  /* Keep / ban lists hold anime ids. Keep is a shortlist the picker can roll
   * from; ban is permanent for the dice (the site itself is untouched). */
  async function toggleId(key, id, max) {
    const list = (await store.get(key)) || [];
    const has = list.includes(id);
    const next = has ? list.filter((x) => x !== id) : [id, ...list].slice(0, max);
    await store.set(key, next);
    return { on: !has, list: next };
  }

  async function getTotals(formats, extra = '') {
    const cacheKey = extra ? `${TOTALS_KEY}:${extra}` : TOTALS_KEY;
    let cache = null;
    try { cache = JSON.parse(sessionStorage.getItem(cacheKey)); } catch {}
    const cached = cache && typeof cache.totals === 'object' ? cache.totals : null;
    if (cached && cache.at && Date.now() - cache.at < TOTALS_TTL &&
        formats.every((f) => typeof cached[f] === 'number')) {
      return cached;
    }
    const totals = cached ? { ...cached } : {};
    await Promise.all(formats.map(async (fmt) => {
      if (typeof totals[fmt] === 'number') return;
      try {
        const d = await getJSON(`${API}/search?q=&format=${fmt}&limit=1${extra}`);
        totals[fmt] = d.total || 0;
      } catch { /* leave the key unset: a failure must not become a 0 for 6h */ }
    }));
    /* Only a complete answer is worth caching. A partial write would either
     * hide the failed format until the TTL ends, or re-stamp stale numbers
     * with a fresh `at` on every failed retry. */
    if (formats.every((f) => typeof totals[f] === 'number')) {
      try { sessionStorage.setItem(TOTALS_KEY, JSON.stringify({ at: Date.now(), totals })); } catch {}
    }
    return totals;
  }

  /* ------------------------------------------------------------------- roll */

  const OFFSET_CAP = { TV: 4700, MOVIE: 3000, OVA: 1900, ONA: 2400, SPECIAL: 1100 };

  function weightedFormat(formats, totals) {
    /* A format whose total never arrived has no weight — picking it at 1
     * against thousands would make it a 1-in-N accident, so leave it out of
     * this roll instead of pretending it is empty. */
    const known = formats.filter((f) => typeof totals[f] === 'number' && totals[f] > 0);
    const pool = known.length ? known : formats;
    const weights = pool.map((f) => Math.max(totals[f] || 0, 1));
    const sum = weights.reduce((a, b) => a + b, 0);
    let roll = Math.random() * sum;
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  const POOL_TTL = 10 * 60 * 1000;

  async function confirm(pick, settings) {
    let detail = null;
    try { detail = await getJSON(`${API}/anime/${pick.anime_id}`); } catch {}
    /* No detail means no can_watch and no is_adult answer. Fail closed: let
     * the roll try another title instead of showing something unchecked. */
    if (!detail) return null;
    if (detail.can_watch === false) return null;
    if (settings.excludeAdult && detail.is_adult) return null;
    return { pick, detail };
  }

  async function harvestPool(formats, minScore, extra = '', keep = null) {
    const key = `ra_pool_v2_${minScore}_${formats.join('-')}_${extra}`;
    let cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(key)); } catch {}
    if (cached && cached.at && Date.now() - cached.at < POOL_TTL && Array.isArray(cached.items)) {
      return cached.items;
    }

    const jobs = [];
    for (const fmt of formats) {
      const cap = Math.min(OFFSET_CAP[fmt] || 3000, 3100);
      /* Step one page (100), not three: search positions 100-299 used to be
       * unreachable, so an 8.5-rated show at 150 could never be picked. */
      for (let off = 0; off < cap; off += 100) jobs.push([fmt, off]);
    }

    const found = new Map();
    for (let i = 0; i < jobs.length; i += 6) {
      const batch = jobs.slice(i, i + 6);
      const pages = await Promise.all(batch.map(([fmt, off]) =>
        getJSON(`${API}/search?q=&format=${fmt}&limit=100&offset=${off}${extra}`).catch(() => null)));
      pages.forEach((page) => {
        if (!page) return;
        for (const item of page.results || []) {
          if (!isHosted(item)) continue;
          if ((item.average_score || 0) < minScore) continue;
          if (keep && !keep(item)) continue;
          if (!found.has(item.anime_id)) found.set(item.anime_id, item);
        }
      });
    }

    const items = [...found.values()];
    if (items.length) {
      try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), items })); } catch {}
    }
    return items;
  }

  /* Order a confirmed-hosting pool for the extras. `deepCut` 0 keeps the old
   * uniform draw; above 0 the ranking mixes rating with obscurity (1 - share of
   * the pool's most popular title), and a little noise keeps it from being the
   * same list in the same order every time. Hidden gems is the same idea with
   * the bias floored, so it always leans obscure. */
  function rankCandidates(list, { gems = false, deepCut = 0 } = {}) {
    if (!gems && !deepCut) {
      const copy = list.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }
    const maxPop = Math.max(1, ...list.map((x) => Number(x.popularity) || 0));
    const bias = Math.min(1, Math.max(gems ? 0.7 : 0, deepCut / 100));
    const scored = list.map((x) => {
      const pop = (Number(x.popularity) || 0) / maxPop;
      const score = (Number(x.average_score) || 0) / 100;
      const mix = score * (1 - bias) + (1 - pop) * bias;
      return { x, mix, noise: Math.random() * 0.05 };
    });
    scored.sort((a, b) => (b.mix + b.noise) - (a.mix + a.noise));
    return scored.map((s) => s.x);
  }

  async function roll(settings, opts = {}) {
    const formats = FORMATS.filter(([key]) => settings[key]).map(([, fmt]) => fmt);
    if (!formats.length) formats.push('TV');

    const minScore = Number(settings.minScore) || 0;
    const recent = settings.avoidRecent ? ((await store.get(RECENT_KEY)) || []) : [];
    const bans = featOn('banKeep') ? ((await store.get(BAN_KEY)) || []) : [];
    const keeps = featOn('banKeep') ? ((await store.get(KEEP_KEY)) || []) : [];

    const genres = featOn('genreRoll')
      ? (opts.genre ? [opts.genre] : normalizeGenres(settings.genres))
      : [];
    const airing = featOn('airingOnly') && !!settings.airingOnly;
    const preferDub = featOn('preferDub') && !!settings.preferDub;
    const gems = featOn('hiddenGems') && !!settings.hiddenGems;
    const maxMinutes = featOn('runtimeBudget') ? Math.max(0, Number(settings.maxMinutes) || 0) : 0;
    const deepCut = featOn('deepCut') && features ? Math.max(0, Math.min(100, Number(features.deepCut) || 0)) : 0;
    const keepOnly = featOn('banKeep') && !!settings.keepOnly;

    const floor = minScore ? ` rated ${(minScore / 10).toFixed(1)}+` : '';
    const what = formats.map((f) => FORMAT_LABEL[f] || f).join(' / ');
    const inGenres = genres.length ? ` in ${genres.join(' / ')}` : '';
    const noMatch = () => new Error(`No playable ${what}${floor}${inGenres} found. Roll again, or loosen the filters in the extension settings.`);

    /** One predicate for both planner paths, so they cannot disagree. */
    const accepts = (x) => {
      if (!isHosted(x)) return false;
      if ((x.average_score || 0) < minScore) return false;
      if (recent.includes(x.anime_id)) return false;
      if (bans.includes(x.anime_id)) return false;
      if (airing && x.status !== 'Releasing') return false;
      if (preferDub && !(Number(x.dubbed) > 0)) return false;
      if (maxMinutes && durationMinutes(x.duration) > maxMinutes) return false;
      if (gems && (x.average_score || 0) < 75) return false;
      return true;
    };

    /* Keep-list mode: roll only the shortlist, newest first. */
    if (keepOnly) {
      const ids = keeps.filter((id) => !bans.includes(id));
      if (!ids.length) throw new Error('Your keep list is empty. Keep a pick on the random card first, or turn “keep list only” off.');
      for (const id of ids.slice(0, 20)) {
        const confirmed = await confirm({ anime_id: id, title: {} }, settings);
        if (confirmed) return confirmed;
      }
      throw new Error('Nothing on your keep list is playable right now.');
    }

    const wantsPool = minScore >= 80 || genres.length || airing || preferDub || maxMinutes || gems || deepCut > 0;

    if (wantsPool) {
      const baseExtra = [
        airing ? '&status=Releasing' : '',
        minScore ? `&min_score=${minScore}` : ''
      ].join('');

      const pools = genres.length
        ? await Promise.all(genres.map((g) =>
            harvestPool(formats, minScore, `&genre=${encodeURIComponent(g)}${baseExtra}`, accepts).catch(() => [])))
        : [await harvestPool(formats, minScore, baseExtra, accepts)];

      const merged = new Map();
      for (const pool of pools) for (const item of pool) if (!merged.has(item.anime_id)) merged.set(item.anime_id, item);
      const list = [...merged.values()];
      if (!list.length) throw noMatch();

      const ranked = rankCandidates(list, { gems, deepCut });
      for (const candidate of ranked.slice(0, 18)) {
        const confirmed = await confirm(candidate, settings);
        if (confirmed) return confirmed;
      }
      throw noMatch();
    }

    /* Unchanged 1.5.0 path: one weighted format, one offset page. */
    const totals = await getTotals(formats);
    let lastError = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const fmt = weightedFormat(formats, totals);
      const cap = OFFSET_CAP[fmt] || 3000;
      const span = Math.max(40, Math.min(totals[fmt] || cap, cap));
      const scale = attempt < 3 ? 1 : attempt < 5 ? 0.55 : 0.25;
      const offset = Math.floor(Math.random() * span * scale);

      let page;
      try {
        page = await getJSON(`${API}/search?q=&format=${fmt}&limit=50&offset=${offset}`);
      } catch (err) {
        lastError = err;
        await sleep(150 + Math.random() * 200);
        continue;
      }

      const pool = (page.results || []).filter(accepts);
      if (!pool.length) continue;

      const confirmed = await confirm(pool[Math.floor(Math.random() * pool.length)], settings);
      if (confirmed) return confirmed;
    }
    throw lastError || noMatch();
  }

  const FORMAT_BADGE = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' };

  function candidateView(pick, detail, preferDub = false) {
    const d = detail || {};
    const title = prettyTitle(d.title || pick.title);
    const cover = (d.cover_image && (d.cover_image.large || d.cover_image.extra_large)) ||
                  (pick.cover_image && (pick.cover_image.large || pick.cover_image.extra_large)) || '';
    const fmt = d.format || pick.format;
    const startDate = d.start_date || pick.start_date;
    let year = d.season_year || pick.season_year || '';
    if (!year && startDate) {
      year = typeof startDate === 'object' ? (startDate.year || '') : String(startDate).slice(0, 4);
    }
    year = year ? String(year) : '';
    const score = typeof (d.average_score || pick.average_score) === 'number'
      ? (d.average_score || pick.average_score) / 10 : null;
    const genres = (d.genres || pick.genres || []).slice(0, 3);
    const subbed = d.subbed ?? pick.subbed ?? 0;
    const dubbed = d.dubbed ?? pick.dubbed ?? 0;
    const episodes = d.episodes_total || pick.episodes || null;
    const useDub = preferDub && dubbed > 0;
    const lang = useDub ? 'dub' : subbed > 0 ? 'sub' : dubbed > 0 ? 'dub' : '';
    const ep = lang === 'sub' ? Number(subbed) : lang === 'dub' ? Number(dubbed) : 0;
    const desc = stripHTML(d.description || '');
    return {
      id: pick.anime_id,
      title,
      cover,
      format: FORMAT_BADGE[fmt] || fmt || 'TV',
      year: year || '',
      score,
      genres,
      subbed,
      dubbed,
      ep,
      lang,
      episodes,
      status: d.status || pick.status || '',
      desc: desc.length > 460 ? desc.slice(0, 457).trimEnd() + '…' : desc
    };
  }

  function watchHref(view) {
    const id = encodeURIComponent(view.id);
    const lang = view.lang ? `&lang=${view.lang}` : '';
    return `/watch/${id}?ep=1${lang}`;
  }

  async function remember(view) {
    const id = view.id;
    const list = (await store.get(RECENT_KEY)) || [];
    store.set(RECENT_KEY, [id, ...list.filter((x) => x !== id)].slice(0, RECENT_MAX));

    const history = (await store.get(HISTORY_KEY)) || [];
    const entry = {
      id,
      title: view.title || 'Untitled',
      cover: view.cover || '',
      format: view.format || '',
      year: view.year || '',
      score: view.score || null,
      ep: view.ep || 0,
      lang: view.lang || '',
      at: Date.now()
    };
    store.set(HISTORY_KEY, [entry, ...history.filter((x) => x && x.id !== id)].slice(0, HISTORY_MAX));
  }

  /* ------------------------------------------------------------------ icons */

  const DICE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="3"></rect>
    <circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"></circle>
    <circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"></circle>
    <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"></circle>
    <circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"></circle>
    <circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"></circle>
  </svg>`;

  const HISTORY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
    <path d="M3 3v5h5"></path>
    <path d="M12 7v5l3 3"></path>
  </svg>`;

  const SETTINGS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path>
    <circle cx="12" cy="12" r="3"></circle>
  </svg>`;

  /* ---------------------------------------------------------- header buttons */

  const BTN_ID = 'ra-random-btn';
  const HISTORY_BTN_ID = 'ra-history-btn';
  const SETTINGS_BTN_ID = 'ra-settings-btn';

  function headerHost() {
    const cta = document.querySelector('header button.header-cta');
    if (cta && cta.parentElement) return { parent: cta.parentElement, before: cta };
    const lang = document.querySelector('header .title-lang');
    if (lang && lang.parentElement) return { parent: lang.parentElement, before: lang };
    const header = document.querySelector('header');
    if (!header) return null;
    const row = header.querySelector('div.relative.z-10') || header;
    return { parent: row, before: null };
  }

  function buildButton() {
    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.className = 'ra-random-btn';
    btn.title = 'Random anime — Alt+R';
    btn.innerHTML = `${DICE_SVG}<span class="ra-lbl">Random</span>`;
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); triggerRoll(btn); });
    return btn;
  }

  function buildHistoryButton() {
    const btn = document.createElement('button');
    btn.id = HISTORY_BTN_ID;
    btn.type = 'button';
    btn.className = 'ra-random-btn ra-history-btn';
    btn.title = 'Random history — last 40 picks (Alt+H)';
    btn.setAttribute('aria-label', 'Random history');
    btn.innerHTML = HISTORY_SVG;
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openHistory(); });
    return btn;
  }

  function buildSettingsButton() {
    const btn = document.createElement('button');
    btn.id = SETTINGS_BTN_ID;
    btn.type = 'button';
    btn.className = 'ra-random-btn ra-history-btn ra-settings-btn';
    btn.title = 'Better Re:ANIME settings';
    btn.setAttribute('aria-label', 'Better Re:ANIME settings');
    btn.innerHTML = SETTINGS_SVG;
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); toggleSettings(btn); });
    return btn;
  }

  function insertAfter(id, el, host) {
    const anchor = document.getElementById(id);
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(el, anchor.nextSibling);
    else if (host.before && host.before.parentElement === host.parent) host.parent.insertBefore(el, host.before);
    else host.parent.appendChild(el);
  }

  function mountButton() {
    const host = headerHost();
    if (!host || !host.parent) return;

    if (!document.getElementById(BTN_ID)) {
      const btn = buildButton();
      if (host.before && host.before.parentElement === host.parent) host.parent.insertBefore(btn, host.before);
      else host.parent.appendChild(btn);
    }

    if (!document.getElementById(HISTORY_BTN_ID)) insertAfter(BTN_ID, buildHistoryButton(), host);
    if (!document.getElementById(SETTINGS_BTN_ID)) insertAfter(HISTORY_BTN_ID, buildSettingsButton(), host);
  }

  let observer = null;
  function watchHeader() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (!document.getElementById(BTN_ID) || !document.getElementById(HISTORY_BTN_ID) ||
          !document.getElementById(SETTINGS_BTN_ID)) mountButton();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  /* ----------------------------------------------------------------- theme */

  /* lib/theme.js runs first in this content script (manifest.json), so
   * window.__bra is always defined; a second palette here would only drift. */
  const BRA = window.__bra;

  function applyTheme(name) {
    if (!host) return;
    const t = BRA.tokens(name);
    const map = {
      '--ra-acc': t.acc,
      '--ra-acc-ink': t.accInk,
      '--ra-bg': t.bg,
      '--ra-panel': t.panel,
      '--ra-row': t.row,
      '--ra-row-hi': t.rowHi,
      '--ra-glow-a': t.glowA,
      '--ra-glow-b': t.glowB
    };
    for (const [key, value] of Object.entries(map)) host.style.setProperty(key, value);
  }

  /* ------------------------------------------------------------------ modal */

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .stage {
      position: fixed; inset: 0; z-index: 2147483000;
      display: flex; align-items: center; justify-content: center;
      padding: 24px;
      background: rgba(3, 5, 4, .74);
      backdrop-filter: blur(10px) saturate(.9);
      font-family: "Inter Variable", Inter, system-ui, sans-serif;
      animation: fade .16s ease-out;
    }
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    /* Settings: the extension popup in an iframe, dropped under the gear like
     * a menu. No dim/blur — the theme you pick repaints the page behind it. */
    .stage.settings { display: block; padding: 0; background: transparent; backdrop-filter: none; animation: none; }
    .settings-frame {
      position: fixed; width: 340px; height: 480px; border: 0; display: block;
      background: var(--ra-bg, #0b0d0b);
      box-shadow: 0 18px 50px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.12);
      animation: rise .16s ease-out;
    }
    @keyframes rise { from { opacity: 0; transform: translateY(10px) scale(.99) } to { opacity: 1; transform: none } }
    @keyframes spin { to { transform: rotate(360deg) } }
    @keyframes shimmer { 0% { background-position: -320px 0 } 100% { background-position: 320px 0 } }

    .card {
      position: relative;
      width: 100%; max-width: 760px;
      max-height: calc(100dvh - 40px); overflow: auto;
      display: grid; grid-template-columns: 196px 1fr;
      gap: 22px;
      padding: 20px;
      background: var(--ra-bg, #0b0d0b);
      border: 1px solid rgba(255,255,255,.12);
      clip-path: polygon(16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%, 0 16px);
      box-shadow: 0 30px 90px rgba(0,0,0,.7);
      animation: rise .2s cubic-bezier(.2,.7,.3,1);
      transition: background .25s ease;
    }
    .card::after {
      content: ""; position: absolute; inset: 0; pointer-events: none;
      background: linear-gradient(135deg, var(--ra-glow-a, transparent), transparent 42%);
    }
    .poster {
      position: relative; width: 100%; align-self: stretch; min-height: 264px;
      background: var(--ra-panel, #141614); border: 1px solid rgba(255,255,255,.08); overflow: hidden;
    }
    .poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .poster.skeleton, .sk {
      background-image: linear-gradient(90deg, var(--ra-panel, #141614) 0%, var(--ra-row-hi, #1e211e) 40%, var(--ra-panel, #141614) 80%);
      background-size: 320px 100%; background-repeat: no-repeat;
      animation: shimmer 1.1s linear infinite;
    }
    .body { min-width: 0; display: flex; flex-direction: column; }
    .kicker {
      display: flex; align-items: center; gap: 8px; margin-bottom: 10px;
      font-size: 10px; font-weight: 800; letter-spacing: 1.6px; text-transform: uppercase;
      color: rgba(255,255,255,.42);
    }
    .badge {
      padding: 3px 7px; color: var(--ra-acc-ink, #04140a); background: var(--ra-acc, #8dff2e);
      font-size: 10px; font-weight: 800; letter-spacing: 1.2px;
      clip-path: polygon(4px 0, 100% 0, 100% calc(100% - 4px), calc(100% - 4px) 100%, 0 100%, 0 4px);
    }
    h2 {
      margin: 0 0 8px; color: #fff; font-size: 25px; line-height: 1.16;
      font-weight: 800; letter-spacing: -.4px;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
    .pill {
      padding: 4px 8px; border: 1px solid rgba(255,255,255,.18); border-radius: 3px;
      font-size: 11px; font-weight: 600; color: rgba(255,255,255,.78);
    }
    .pill.score { color: var(--ra-acc, #8dff2e); border-color: var(--ra-acc, #8dff2e); border-color: color-mix(in oklch, var(--ra-acc, #8dff2e) 45%, transparent); }
    /* genre chips double as reroll buttons for that genre */
    .pill-btn {
      cursor: pointer; background: transparent; font: inherit;
      transition: color .16s ease, border-color .16s ease, background-color .16s ease;
    }
    .pill-btn:hover {
      color: var(--ra-acc, #8dff2e);
      border-color: color-mix(in oklch, var(--ra-acc, #8dff2e) 55%, transparent);
      background: color-mix(in oklch, var(--ra-acc, #8dff2e) 10%, transparent);
    }
    .btn[aria-pressed="true"] {
      color: var(--ra-acc, #8dff2e);
      border-color: color-mix(in oklch, var(--ra-acc, #8dff2e) 55%, transparent);
      background: color-mix(in oklch, var(--ra-acc, #8dff2e) 12%, transparent);
    }
    .desc {
      margin: 0 0 16px; color: rgba(255,255,255,.62); font-size: 13px; line-height: 1.62;
      display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden;
    }
    .actions { margin-top: auto; display: flex; flex-wrap: wrap; gap: 9px; align-items: center; }
    .btn {
      display: inline-flex; align-items: center; gap: 7px;
      height: 38px; padding: 0 15px; cursor: pointer;
      font: 800 11px/1 inherit; letter-spacing: 1.1px; text-transform: uppercase; text-decoration: none;
      border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.04); color: #eaeaea;
      clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
      transition: background .16s ease, color .16s ease, border-color .16s ease;
    }
    .btn:hover { border-color: rgba(255,255,255,.4); color: #fff; background: rgba(255,255,255,.09); }
    .btn.primary {
      background: var(--ra-acc, #8dff2e); color: var(--ra-acc-ink, #04140a); border-color: transparent;
    }
    .btn.primary:hover { filter: brightness(1.1); color: var(--ra-acc-ink, #04140a); }
    .btn svg { width: 14px; height: 14px; }
    .close {
      position: absolute; top: 14px; right: 14px; width: 32px; height: 32px; z-index: 3;
      display: grid; place-items: center; cursor: pointer;
      background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.14); color: #ccc;
      font-size: 16px; line-height: 1;
    }
    .close:hover { color: #fff; border-color: rgba(255,255,255,.4); }
    .hint { margin-left: auto; font-size: 10px; letter-spacing: .8px; color: rgba(255,255,255,.3); text-transform: uppercase; }
    .spinner {
      width: 15px; height: 15px; border-radius: 50%;
      border: 2px solid rgba(255,255,255,.2); border-top-color: var(--ra-acc, #8dff2e);
      animation: spin .8s linear infinite;
    }
    .rolling { display: flex; align-items: center; gap: 10px; color: rgba(255,255,255,.6); font-size: 13px; }
    .err { color: #ff8585; font-size: 13px; line-height: 1.5; }

    .hist {
      width: 100%; max-width: 540px;
      display: flex; flex-direction: column;
      max-height: calc(100dvh - 40px);
      padding: 15px 15px 11px;
      background: var(--ra-bg, #0b0d0b);
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.10), 0 30px 90px rgba(0,0,0,.7);
      clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
      animation: rise .18s cubic-bezier(.2,.7,.3,1);
      transition: background .25s ease;
    }
    .hist-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; row-gap: 6px; }
    .hist-title {
      font-size: 10px; font-weight: 800; letter-spacing: 1.7px;
      text-transform: uppercase; color: #fff;
    }
    .hist-count {
      padding: 2px 6px; font-size: 9px; font-weight: 800; letter-spacing: .8px;
      color: var(--ra-acc, #8dff2e);
      box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ra-acc, #8dff2e) 45%, transparent);
    }
    .hist-clear { margin-left: auto; }
    .hist .close { position: static; top: auto; right: auto; width: 28px; height: 28px; font-size: 13px; }
    .hist-list { display: flex; flex-direction: column; gap: 5px; overflow-y: auto; padding-right: 2px; }
    .hist-list::-webkit-scrollbar { width: 6px; }
    .hist-list::-webkit-scrollbar-thumb { background: color-mix(in oklch, var(--ra-acc, #8dff2e) 30%, transparent); }
    .hist-row {
      display: grid; grid-template-columns: 34px 1fr auto 10px;
      grid-template-areas: "thumb text time chev";
      column-gap: 9px; align-items: center;
      padding: 5px 8px 5px 5px; color: inherit; cursor: pointer;
      background: var(--ra-row, #101410); box-shadow: inset 0 0 0 1px rgba(255,255,255,.055);
      clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px);
      transition: background .14s ease, box-shadow .14s ease;
    }
    .hist-row:hover { background: var(--ra-row-hi, #151a15); box-shadow: inset 0 0 0 1px rgba(255,255,255,.22); }
    .hist-row:focus-visible { outline: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.5); }
    .hist-row[aria-expanded="true"] {
      grid-template-columns: 64px 1fr auto 10px;
      grid-template-areas: "thumb text time chev" "acts acts acts acts";
      row-gap: 7px; padding-bottom: 7px;
      background: var(--ra-row-hi, #161b16);
      box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ra-acc, #8dff2e) 50%, transparent);
    }
    .hist-text { grid-area: text; min-width: 0; }
    .hist-chev {
      grid-area: chev; width: 10px; height: 10px;
      color: rgba(255,255,255,.3);
      transition: transform .16s ease, color .16s ease;
    }
    .hist-row[aria-expanded="true"] .hist-chev { transform: rotate(90deg); color: var(--ra-acc, #8dff2e); }
    .hist-actions { grid-area: acts; display: none; gap: 6px; }
    .hist-row[aria-expanded="true"] .hist-actions { display: flex; }
    .mini {
      display: inline-flex; align-items: center; gap: 6px;
      height: 28px; padding: 0 11px; cursor: pointer; text-decoration: none;
      border: 0; appearance: none; -webkit-appearance: none;
      font-family: inherit; font-size: 10px; font-weight: 800; line-height: 1; letter-spacing: .9px; text-transform: uppercase;
      background: rgba(255,255,255,.04); color: #eaeaea;
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.16);
      clip-path: polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px);
      transition: background .14s ease, color .14s ease, box-shadow .14s ease;
    }
    .mini:hover { color: #fff; background: rgba(255,255,255,.09); box-shadow: inset 0 0 0 1px rgba(255,255,255,.4); }
    .mini.primary {
      background: var(--ra-acc, #8dff2e); color: var(--ra-acc-ink, #04140a);
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.18);
    }
    .mini.primary:hover { filter: brightness(1.1); color: var(--ra-acc-ink, #04140a); }
    .hist-thumb {
      grid-area: thumb;
      width: 34px; height: 46px; object-fit: cover; display: block;
      background: var(--ra-panel, #0d100d); box-shadow: inset 0 0 0 1px rgba(255,255,255,.06);
      transition: width .16s ease, height .16s ease;
    }
    .hist-row[aria-expanded="true"] .hist-thumb { width: 64px; height: 84px; }
    .hist-name {
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
      font-size: 12px; font-weight: 600; line-height: 1.25; color: #f0f0f0;
    }
    .hist-meta {
      margin-top: 2px; font-size: 9px; font-weight: 700; letter-spacing: .7px;
      text-transform: uppercase; color: rgba(255,255,255,.34);
    }
    .hist-time {
      font-size: 9px; font-weight: 700; letter-spacing: .5px;
      color: rgba(255,255,255,.28); white-space: nowrap;
    }
    .hist-empty { padding: 26px 10px; text-align: center; font-size: 12px; line-height: 1.7; color: rgba(255,255,255,.42); }
    .hist-empty b { color: #fff; font-weight: 800; }
    .hist-foot {
      display: flex; align-items: center; gap: 8px; margin-top: 9px;
      font-size: 9px; letter-spacing: .9px; text-transform: uppercase; color: rgba(255,255,255,.22);
    }
    /* Tabs: History / ★ Kept / ⊘ Banned, counts in the label. The accent is
     * the same --ra-acc the rest of the panel uses, so every skin inherits. */
    .hist-tabs { display: flex; align-items: center; gap: 6px; flex: 1 1 auto; min-width: 0; flex-wrap: wrap; }
    .hist-tab {
      display: inline-flex; align-items: center; gap: 5px;
      height: 26px; padding: 0 8px; cursor: pointer; white-space: nowrap;
      border: 0; appearance: none; -webkit-appearance: none;
      font-family: inherit; font-size: 10px; font-weight: 800; line-height: 1; letter-spacing: 1.1px;
      text-transform: uppercase; background: transparent; color: rgba(255,255,255,.46);
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.13);
      clip-path: polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px);
      transition: background .14s ease, color .14s ease, box-shadow .14s ease;
    }
    .hist-tab:hover { color: #fff; box-shadow: inset 0 0 0 1px rgba(255,255,255,.32); }
    .hist-tab:focus-visible { outline: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.55); }
    .hist-tab[aria-selected="true"] {
      color: var(--ra-acc-ink, #04140a); background: var(--ra-acc, #8dff2e);
      box-shadow: none;
    }
    .hist-n { font-size: 9px; font-weight: 800; letter-spacing: .5px; opacity: .72; }
    /* Kept / banned rows: history look, no expand — 40x56 cover, title link,
     * a meta line and a × that removes the id. */
    .hist-item {
      grid-template-columns: 40px 1fr auto;
      grid-template-areas: "thumb text acts";
      cursor: default;
    }
    .hist-item .hist-thumb { width: 40px; height: 56px; }
    .hist-plate {
      display: grid; place-items: center;
      font-size: 15px; font-weight: 800; color: rgba(255,255,255,.45);
      text-transform: uppercase;
    }
    .hist-link { color: inherit; text-decoration: none; }
    .hist-link:hover { color: var(--ra-acc, #8dff2e); }
    .hist-remove {
      grid-area: acts; width: 26px; height: 26px; padding: 0;
      justify-content: center; font-size: 13px; letter-spacing: 0;
      color: rgba(255,255,255,.55);
    }
    .hist-remove:hover {
      color: #ff8585; background: rgba(255,255,255,.06);
      box-shadow: inset 0 0 0 1px color-mix(in oklch, #ff8585 55%, transparent);
    }

    @media (max-width: 640px) {
      .card { grid-template-columns: 1fr; max-height: 88vh; overflow: auto; }
      .poster { max-width: 132px; }
      h2 { font-size: 20px; }
      .hint { display: none; }
      .hist { max-height: 88vh; padding: 13px 12px 10px; }
      .hist-time { display: none; }
      .hist-tabs { gap: 4px; }
      .hist-tab { padding: 0 6px; letter-spacing: .7px; }
    }
  `;

  let host = null;
  let root = null;
  let overlay = null;

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = 'ra-random-host';
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483000; display: none;';
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);
    document.documentElement.appendChild(host);
    applyTheme(currentTheme);
  }

  function closeOverlay() {
    rollSeq++; /* a roll still in flight must not re-open the stage */
    settingsFrame = null;
    if (overlay) { overlay.remove(); overlay = null; }
    if (host) host.style.display = 'none';
    document.documentElement.style.removeProperty('overflow');
  }

  function openOverlay() {
    ensureHost();
    host.style.display = 'block';
    settingsFrame = null;
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.className = 'stage';
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { closeOverlay(); return; }
      const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!link) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      closeOverlay();
    });
    root.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';
    return overlay;
  }

  /* ---------------------------------------------------------------- settings */

  /* The gear opens the settings sheet owned by settings-host.js — the same
   * surface the site's own Settings button and the toolbar icon open, so there
   * is one menu, not a second popup wedged under the button. */
  function toggleSettings() {
    if (window.__raSettings && typeof window.__raSettings.open === 'function') {
      window.__raSettings.open('random');
      return;
    }
    try { window.open(chrome.runtime.getURL('settings.html'), '_blank'); } catch {}
  }

  function renderLoading() {
    if (!overlay) return;
    overlay.innerHTML = `
      <div class="card" role="dialog" aria-modal="true" aria-label="Random anime">
        <div class="poster skeleton"></div>
        <div class="body">
          <div class="kicker">Random pick</div>
          <div class="sk" style="height:26px;width:78%;margin:2px 0 10px;"></div>
          <div class="sk" style="height:14px;width:46%;margin-bottom:16px;"></div>
          <div class="sk" style="height:12px;width:100%;margin-bottom:8px;"></div>
          <div class="sk" style="height:12px;width:92%;margin-bottom:8px;"></div>
          <div class="sk" style="height:12px;width:64%;margin-bottom:18px;"></div>
          <div class="rolling"><span class="spinner"></span> Rolling the dice…</div>
        </div>
      </div>`;
  }

  function cardHTML(view, error) {
    const meta = [];
    if (view) {
      if (view.year) meta.push(`<span class="pill">${escapeHTML(view.year)}</span>`);
      if (view.status) meta.push(`<span class="pill">${escapeHTML(view.status)}</span>`);
      if (view.score) meta.push(`<span class="pill score">★ ${view.score.toFixed(1)}</span>`);
      if (view.episodes) meta.push(`<span class="pill">${view.episodes} ep</span>`);
      if (view.subbed) meta.push(`<span class="pill">${view.lang === 'dub' ? 'DUB' : 'SUB'} ${view.ep}</span>`);
      if (view.dubbed && view.lang !== 'dub') meta.push(`<span class="pill">DUB ${view.dubbed}</span>`);
    }
    const genres = view && view.genres.length
      ? view.genres.map((g) => (featOn('genreRoll')
          ? `<button class="pill pill-btn" type="button" data-genre="${escapeHTML(g)}" title="Roll another ${escapeHTML(g)}">↻ ${escapeHTML(g)}</button>`
          : `<span class="pill">${escapeHTML(g)}</span>`)).join('')
      : '';

    const extras = [];
    if (view) {
      if (featOn('banKeep')) {
        extras.push('<button class="btn" type="button" data-act="keep" aria-pressed="false">★ Keep</button>');
        extras.push('<button class="btn" type="button" data-act="ban" aria-pressed="false">✕ Ban</button>');
      }
      if (featOn('sharePick')) extras.push('<button class="btn" type="button" data-act="share">⧉ Copy</button>');
      if (window.__raQueue && window.__raQueue.openPicker) {
        extras.push('<button class="btn" type="button" data-act="queue">＋ Queue</button>');
      }
    }

    return `
      <div class="card" role="dialog" aria-modal="true" aria-label="Random anime">
        <button class="close" type="button" aria-label="Close">✕</button>
        <div class="poster">${view && view.cover ? `<img alt="" src="${escapeHTML(view.cover)}">` : ''}</div>
        <div class="body">
          <div class="kicker">Random pick <span class="badge">${escapeHTML(view ? view.format : '—')}</span></div>
          <h2>${view ? escapeHTML(view.title) : 'No luck'}</h2>
          <div class="meta">${meta.join('')}${genres}</div>
          <p class="desc">${error ? `<span class="err">${escapeHTML(error)}</span>` : escapeHTML(view ? view.desc : '')}</p>
          <div class="actions">
            ${view ? `<a class="btn primary" href="${watchHref(view)}">▶ Watch now</a>
            <a class="btn" href="/anime/${encodeURIComponent(view.id)}">Details</a>` : ''}
            <button class="btn" type="button" data-act="reroll">⟳ Reroll</button>
            ${extras.join('')}
            <span class="hint">Alt+R · Esc</span>
          </div>
        </div>
      </div>`;
  }

  function renderCard(view, error) {
    if (!overlay) return;
    overlay.innerHTML = cardHTML(view, error);

    overlay.querySelector('.close').addEventListener('click', closeOverlay);
    const posterImg = overlay.querySelector('.poster img');
    if (posterImg) posterImg.addEventListener('error', () => posterImg.remove());
    const reroll = overlay.querySelector('[data-act="reroll"]');
    if (reroll) reroll.addEventListener('click', () => triggerRoll(reroll));

    for (const chip of overlay.querySelectorAll('[data-genre]')) {
      chip.addEventListener('click', () => triggerRoll(chip, { genre: chip.dataset.genre }));
    }

    if (view) wireCardExtras(view);

    const first = overlay.querySelector('a.btn.primary') || reroll;
    if (first) first.focus({ preventScroll: true });
  }

  /** Keep / ban / share / queue, wired per rendered card. */
  async function wireCardExtras(view) {
    const keepBtn = overlay && overlay.querySelector('[data-act="keep"]');
    const banBtn = overlay && overlay.querySelector('[data-act="ban"]');

    if (keepBtn || banBtn) {
      const [keeps, bans] = await Promise.all([
        store.get(KEEP_KEY).then((x) => x || []),
        store.get(BAN_KEY).then((x) => x || [])
      ]);
      if (keepBtn) {
        const on = keeps.includes(view.id);
        keepBtn.setAttribute('aria-pressed', String(on));
        keepBtn.textContent = on ? '★ Kept' : '★ Keep';
      }
      if (banBtn) banBtn.setAttribute('aria-pressed', String(bans.includes(view.id)));
    }

    if (keepBtn) {
      keepBtn.addEventListener('click', async () => {
        const res = await toggleId(KEEP_KEY, view.id, KEEP_MAX);
        keepBtn.setAttribute('aria-pressed', String(res.on));
        keepBtn.textContent = res.on ? '★ Kept' : '★ Keep';
      });
    }

    if (banBtn) {
      banBtn.addEventListener('click', async () => {
        const res = await toggleId(BAN_KEY, view.id, BAN_MAX);
        if (res.on) {
          toast(`Banned <b>${escapeHTML(view.title)}</b> from the dice.`);
          triggerRoll();
        } else {
          banBtn.setAttribute('aria-pressed', 'false');
        }
      });
    }

    const share = overlay && overlay.querySelector('[data-act="share"]');
    if (share) {
      share.addEventListener('click', async () => {
        const score = view.score ? `, ★${view.score.toFixed(1)}` : '';
        const year = view.year ? ` (${view.year}${score})` : score ? ` (${score.slice(2)})` : '';
        const text = `${view.title}${year} — https://reanime.cz/anime/${encodeURIComponent(view.id)}`;
        try {
          await navigator.clipboard.writeText(text);
          share.textContent = '✓ Copied';
          setTimeout(() => { share.textContent = '⧉ Copy'; }, 1400);
        } catch {
          toast(`Copy failed — the pick is: ${escapeHTML(text)}`, 6000);
        }
      });
    }

    const queueBtn = overlay && overlay.querySelector('[data-act="queue"]');
    if (queueBtn && window.__raQueue && window.__raQueue.openPicker) {
      queueBtn.addEventListener('click', () => {
        window.__raQueue.openPicker(view.id, { title: view.title, cover: view.cover });
      });
    }
  }

  function timeAgo(ts) {
    if (!ts) return '';
    const secs = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (secs < 60) return 'just now';
    const mins = Math.round(secs / 60);
    if (mins < 60) return mins + 'm ago';
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return hrs + 'h ago';
    return Math.round(hrs / 24) + 'd ago';
  }

  /* ------------------------------------------------------- kept / banned */

  /* Both lists store ids only, so a row's title and cover come from the
   * detail endpoint: one promise per id for the life of the page (a failed
   * id caches as null and keeps the id as its label) and four in flight, so
   * a long list does not fire one request per row. */
  const HYDRATE_MAX = 4;
  const detailCache = new Map(); /* id -> Promise<detail|null> */
  const detailReady = new Map(); /* id -> detail|null once settled */

  function detailFor(id) {
    let pending = detailCache.get(id);
    if (!pending) {
      pending = getJSON('https://reanime.cz/api/v1/anime/' + encodeURIComponent(id))
        .catch(() => null);
      detailCache.set(id, pending);
    }
    return pending;
  }

  function hydrateDetails(ids, onEach) {
    const queue = ids.slice();
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift();
        const detail = await detailFor(id);
        detailReady.set(id, detail);
        if (onEach) onEach(id, detail);
      }
    };
    const lanes = Math.min(HYDRATE_MAX, queue.length);
    return Promise.all(Array.from({ length: lanes }, worker));
  }

  function detailLabel(id, detail) {
    const d = detail || {};
    const title = d.title ? prettyTitle(d.title) : id;
    const img = d.cover_image && (d.cover_image.large || d.cover_image.medium);
    let year = d.season_year || '';
    if (!year && d.start_date) {
      year = typeof d.start_date === 'object' ? (d.start_date.year || '') : String(d.start_date).slice(0, 4);
    }
    const raw = Number(d.average_score);
    const score = d.average_score != null && raw > 0 ? raw / 10 : null;
    return {
      title: String(title || id),
      cover: img ? String(img) : '',
      meta: [
        FORMAT_BADGE[d.format] || d.format || '',
        year ? String(year) : '',
        score ? '★ ' + score.toFixed(1) : ''
      ].filter(Boolean).join(' · ')
    };
  }

  function wireThumbs(scope) {
    scope.querySelectorAll('img.hist-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        const plate = document.createElement('span');
        plate.className = 'hist-thumb hist-plate';
        plate.textContent = img.dataset.initial || '?';
        img.replaceWith(plate);
      });
    });
  }

  /* Kept / banned row: the history row's look without the expand machinery —
   * 40x56 cover, in-app title link, a meta line and a × that only removes. */
  function listRowHTML(id, detail, kind) {
    const v = detailLabel(id, detail);
    const initial = (v.title || id).slice(0, 1);
    const cover = v.cover
      ? `<img class="hist-thumb" src="${escapeHTML(v.cover)}" alt="" data-initial="${escapeHTML(initial)}" loading="lazy">`
      : `<span class="hist-thumb hist-plate" aria-hidden="true">${escapeHTML(initial)}</span>`;
    const removeLabel = kind === 'keep' ? 'Remove from kept list' : 'Remove from banned list';
    return `<div class="hist-row hist-item" data-id="${escapeHTML(id)}">
        ${cover}
        <span class="hist-text">
          <a class="hist-name hist-link" href="/anime/${encodeURIComponent(id)}" title="${escapeHTML(v.title)}">${escapeHTML(v.title)}</a>
          <span class="hist-meta">${escapeHTML(v.meta)}</span>
        </span>
        <button class="mini hist-remove" type="button" aria-label="${removeLabel}" title="${removeLabel}">×</button>
      </div>`;
  }

  function historyRowHTML(e) {
    const meta = [e.format, e.year, e.score ? '★ ' + Number(e.score).toFixed(1) : '']
      .filter(Boolean).join(' · ');
    const thumb = e.cover
      ? `<img class="hist-thumb" src="${escapeHTML(e.cover)}" alt="" loading="lazy">`
      : '<span class="hist-thumb"></span>';
    const id = encodeURIComponent(e.id);
    return `<div class="hist-row" role="button" tabindex="0" aria-expanded="false">
        ${thumb}
        <span class="hist-text">
          <span class="hist-name">${escapeHTML(e.title || 'Untitled')}</span>
          <span class="hist-meta">${escapeHTML(meta)}</span>
        </span>
        <span class="hist-time">${timeAgo(e.at)}</span>
        <svg class="hist-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>
        <div class="hist-actions">
          <a class="mini primary" href="${watchHref(e)}">▶ Watch now</a>
          <a class="mini" href="/anime/${id}">Details</a>
        </div>
      </div>`;
  }

  const HIST_TABS = [
    ['history', 'History'],
    ['keep', '★ Kept'],
    ['ban', '⊘ Banned']
  ];

  function histPanelHTML(lists, active) {
    const counts = { history: lists.history.length, keep: lists.keep.length, ban: lists.ban.length };
    const tabs = HIST_TABS.map(([id, label]) => {
      const n = id === 'history' ? counts.history + '/' + HISTORY_MAX : String(counts[id]);
      return `<button class="hist-tab" type="button" role="tab" id="ra-hist-tab-${id}" data-tab="${id}" aria-controls="ra-hist-list" aria-selected="${id === active}">${label}<span class="hist-n">${n}</span></button>`;
    }).join('');

    let list;
    if (active === 'history') {
      list = lists.history.length
        ? lists.history.map(historyRowHTML).join('')
        : '<div class="hist-empty">No rolls yet.<br>Hit <b>Random</b> or press <b>Alt+R</b>.</div>';
    } else if (counts[active]) {
      list = lists[active].map((id) => listRowHTML(id, detailReady.get(id), active)).join('');
    } else {
      list = `<div class="hist-empty">${active === 'keep'
        ? 'Nothing kept yet. Hit ★ Keep on a random pick.'
        : 'Nothing banned yet. Use ⊘ Ban on a random card.'}</div>`;
    }

    const foot = active === 'history'
      ? 'Newest first · Alt+H reopens this list'
      : active === 'keep' ? '★ Keep adds a pick · × removes it' : '⊘ Ban hides a pick from the dice';

    return `
      <div class="hist" role="dialog" aria-modal="true" aria-label="Random picks and lists">
        <div class="hist-head">
          <div class="hist-tabs" role="tablist" aria-label="Lists">${tabs}</div>
          ${counts[active] ? '<button class="mini hist-clear" type="button">Clear</button>' : ''}
          <button class="close" type="button" aria-label="Close">✕</button>
        </div>
        <div class="hist-list" id="ra-hist-list" role="tabpanel" aria-labelledby="ra-hist-tab-${active}">${list}</div>
        <div class="hist-foot">${foot}</div>
      </div>`;
  }

  async function openHistory(tab = 'history') {
    const [savedHistory, savedKeep, savedBan] = await Promise.all([
      store.get(HISTORY_KEY),
      store.get(KEEP_KEY),
      store.get(BAN_KEY)
    ]);
    const lists = {
      history: (savedHistory || []).filter((e) => e && e.id),
      keep: (savedKeep || []).filter(Boolean),
      ban: (savedBan || []).filter(Boolean)
    };
    const stage = openOverlay();
    let active = lists[tab] ? tab : 'history';

    function paint() {
      stage.innerHTML = histPanelHTML(lists, active);
      wire();
    }

    function wire() {
      const closeBtn = stage.querySelector('.hist .close');
      if (closeBtn) closeBtn.addEventListener('click', closeOverlay);

      stage.querySelectorAll('.hist-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.dataset.tab === active) return;
          active = btn.dataset.tab;
          paint();
          const sel = stage.querySelector('.hist-tab[aria-selected="true"]');
          if (sel) sel.focus({ preventScroll: true });
        });
      });

      const clear = stage.querySelector('.hist-clear');
      if (clear) {
        clear.addEventListener('click', () => {
          if (active === 'keep') { lists.keep = []; store.set(KEEP_KEY, []); }
          else if (active === 'ban') { lists.ban = []; store.set(BAN_KEY, []); }
          else { lists.history = []; store.set(HISTORY_KEY, []); store.set(RECENT_KEY, []); }
          paint();
        });
      }

      if (active === 'history') wireHistory();
      else wireList();
    }

    function wireHistory() {
      stage.querySelectorAll('img.hist-thumb').forEach((img) => {
        img.addEventListener('error', () => {
          const plate = document.createElement('span');
          plate.className = 'hist-thumb';
          img.replaceWith(plate);
        });
      });

      const rowsEls = stage.querySelectorAll('.hist-row');
      const toggleRow = (row) => {
        const isOpen = row.getAttribute('aria-expanded') === 'true';
        rowsEls.forEach((other) => other.setAttribute('aria-expanded', 'false'));
        if (!isOpen) row.setAttribute('aria-expanded', 'true');
      };

      rowsEls.forEach((row) => {
        row.addEventListener('click', (ev) => {
          if (ev.target.closest('.hist-actions')) return;
          toggleRow(row);
        });
        row.addEventListener('keydown', (ev) => {
          if (ev.target !== row) return;
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
            ev.preventDefault();
            toggleRow(row);
          }
        });
      });
      if (rowsEls.length) rowsEls[0].focus({ preventScroll: true });
    }

    function wireList() {
      const listEl = stage.querySelector('.hist-list');
      const ids = active === 'keep' ? lists.keep : lists.ban;
      const key = active === 'keep' ? KEEP_KEY : BAN_KEY;
      const rows = Array.from(listEl.querySelectorAll('.hist-item'));
      const byId = new Map(rows.map((row) => [row.dataset.id, row]));

      /* Delegated: hydration swaps a row for its hydrated copy, so a listener
       * parked on the button itself would be thrown away with the old node. */
      listEl.addEventListener('click', (ev) => {
        const btn = ev.target.closest ? ev.target.closest('.hist-remove') : null;
        if (!btn) return;
        ev.preventDefault();
        ev.stopPropagation();
        const row = btn.closest('.hist-item');
        const id = row && row.dataset.id;
        if (!id) return;
        const next = ids.filter((x) => x !== id);
        if (key === KEEP_KEY) lists.keep = next; else lists.ban = next;
        store.set(key, next);
        paint();
        /* Hydration repaints rows as answers land, so park focus on the tab
         * (stable across those repaints) instead of a row that may swap. */
        const tabBtn = stage.querySelector('.hist-tab[aria-selected="true"]');
        if (tabBtn) tabBtn.focus({ preventScroll: true });
      });

      wireThumbs(listEl);

      /* Rows are painted with the id as the label; each answer swaps that one
       * row in place, so a slow or failed id never blocks the tab. */
      hydrateDetails(ids, (id, detail) => {
        const row = byId.get(id);
        if (!row || !row.isConnected) return;
        const holder = document.createElement('div');
        holder.innerHTML = listRowHTML(id, detail, active);
        const fresh = holder.firstElementChild;
        if (!fresh) return;
        row.replaceWith(fresh);
        byId.set(id, fresh);
        wireThumbs(fresh);
      });
    }

    paint();
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Page-level toast for the card's extras (ban / copy feedback). queue.css
   * carries the .rq-toast look, so both features share one style. */
  let raToastEl = null;
  let raToastTimer = null;

  function toast(html, ms = 3200) {
    if (raToastEl) raToastEl.remove();
    clearTimeout(raToastTimer);
    raToastEl = document.createElement('div');
    raToastEl.className = 'rq-toast';
    raToastEl.setAttribute('role', 'status');
    raToastEl.innerHTML = `<span>${html}</span>`;
    document.documentElement.appendChild(raToastEl);
    raToastTimer = setTimeout(() => { if (raToastEl) raToastEl.remove(); raToastEl = null; }, ms);
  }

  /* ------------------------------------------------------------------ flow */

  let busy = false;
  let rollSeq = 0;

  async function triggerRoll(originEl, opts = {}) {
    if (busy) return;
    busy = true;
    const seq = ++rollSeq;
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.dataset.busy = '1';
    if (originEl && originEl.setAttribute) originEl.setAttribute('disabled', 'disabled');

    try {
      if (!features) await loadFeatures();
      const settings = await getSettings();
      const preferDub = featOn('preferDub') && !!settings.preferDub;

      if (settings.openMode === 'watch') {
        const { pick, detail } = await roll(settings, opts);
        const view = candidateView(pick, detail, preferDub);
        await remember(view);
        location.href = watchHref(view);
        return;
      }

      openOverlay();
      renderLoading();
      const { pick, detail } = await roll(settings, opts);
      /* Esc or a backdrop click while it was rolling bumped rollSeq: drop the
       * result instead of popping the card back open on the user. */
      if (seq !== rollSeq) return;
      const view = candidateView(pick, detail, preferDub);
      await remember(view);
      renderCard(view, null);
    } catch (err) {
      if (seq !== rollSeq) return;
      if (!overlay) openOverlay();
      renderCard(null, (err && err.message) || 'Something went wrong.');
    } finally {
      busy = false;
      if (btn) delete btn.dataset.busy;
      document.querySelectorAll('.ra-random-btn').forEach((b) => b.removeAttribute('disabled'));
    }
  }

  /* -------------------------------------------------------------- lifecycle */

  let currentTheme = 'default';

  function boot() {
    mountButton();
    watchHeader();
    loadFeatures();

    BRA.get().then((name) => { currentTheme = name; applyTheme(name); });
    BRA.watch((name) => { currentTheme = name; applyTheme(name); });

    document.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        triggerRoll();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        openHistory();
      } else if (e.key === 'Escape' && overlay) {
        closeOverlay();
      }
    });

    /* No URL timer: watchHeader's MutationObserver already remounts on every
     * header re-render, and an SPA navigation that keeps the buttons needs no
     * remount at all. */
  }

  /* Test hook: tests/random.test.js parks a sentinel on window before loading
   * this file, so a real page pays one property read and gets nothing. */
  if (window.__raRandomTest) {
    window.__raRandomTest = {
      TOTALS_KEY,
      roll, confirm, getTotals, weightedFormat, harvestPool, cardHTML, escapeHTML,
      triggerRoll, closeOverlay
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
