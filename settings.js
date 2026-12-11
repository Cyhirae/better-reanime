/* Better Re:ANIME — settings panel logic
 *
 * One surface for everything the extension stores: the randomizer, the skins
 * and page extras, and the episode queue. It runs inside the in-page overlay
 * (settings-host.js loads this page in an iframe) and as a standalone tab from
 * the toolbar icon, so it never assumes a parent window.
 *
 * Storage: chrome.storage.local through lib/theme.js and lib/features.js, plus
 * ra_queue_v1 directly for the queue pane. When the page is opened outside an
 * extension (harness / file://), a localStorage shim keeps the same API so the
 * layout can be previewed.
 */

/* Preview without the extension (harness, file://): give this page the same
 * callback-style storage API extension pages get, backed by localStorage, so
 * lib/theme.js and lib/features.js run unchanged instead of falling back to
 * their defaults. Real extension frames have chrome.storage and skip this. */
if (!(window.chrome && window.chrome.storage && window.chrome.storage.local)) {
  const listeners = new Set();
  const slot = (key) => 'bra_' + key;
  const read = (key) => { try { return JSON.parse(localStorage.getItem(slot(key))); } catch { return null; } };
  window.chrome = window.chrome || {};
  window.chrome.runtime = window.chrome.runtime || { getURL: (path) => path };
  window.chrome.storage = {
    local: {
      get(keys, cb) {
        const out = {};
        [].concat(keys || []).forEach((key) => { const v = read(key); if (v !== null) out[key] = v; });
        setTimeout(() => cb && cb(out), 0);
      },
      set(obj, cb) {
        const changes = {};
        for (const [key, value] of Object.entries(obj || {})) {
          changes[key] = { newValue: value };
          localStorage.setItem(slot(key), JSON.stringify(value));
        }
        setTimeout(() => listeners.forEach((fn) => fn(changes, 'local')), 0);
        cb && cb();
      },
      remove(keys, cb) { [].concat(keys || []).forEach((key) => localStorage.removeItem(slot(key))); cb && cb(); }
    },
    onChanged: {
      addListener(fn) { listeners.add(fn); },
      removeListener(fn) { listeners.delete(fn); }
    }
  };
}

/* The sheet prints its version from the manifest, so a bump is one edit in
 * manifest.json instead of three strings drifting. */
const VERSION = (() => {
  try { return chrome.runtime.getManifest().version; } catch { return '1.7.1'; }
})();

const BRA = window.__bra;
const FEAT = window.__braFeatures;
const { DEFAULTS, FORMATS, GENRES } = BRA;

const KEEP_KEY = 'ra_keep_v1';
const BAN_KEY = 'ra_ban_v1';
const QUEUE_KEY = 'ra_queue_v1';

const SCORES = [
  [0, 'Any'], [50, '5.0+'], [55, '5.5+'], [60, '6.0+'], [65, '6.5+'],
  [70, '7.0+'], [75, '7.5+'], [80, '8.0+'], [85, '8.5+'], [90, '9.0+']
];

const RUNTIMES = [[0, 'Any'], [25, '≤25m'], [45, '≤45m'], [60, '≤60m']];

/* The Discovery chips are the only control for these four: each click writes
 * the picker setting and the feature registry, and boot copies the setting
 * over the registry so roll()'s featOn(...) && settings.x cannot disagree. */
const DISCOVERY_KEYS = ['airingOnly', 'preferDub', 'hiddenGems', 'keepOnly'];

/* Latest-episode language, stored in the picker settings. */
const LATEST_LANGS = ['sub', 'dub'];

function normalizeLatestLang(value) {
  return LATEST_LANGS.includes(value) ? value : 'sub';
}

const DEEP_LABELS = [
  [0, 'Balanced'], [30, 'Slightly popular'], [60, 'Half & half'],
  [90, 'Leaning obscure'], [100, 'Deep cuts']
];

/* -------------------------------------------------------------- storage api */

const store = (() => {
  const hasChrome = (() => { try { return !!(window.chrome && chrome.storage && chrome.storage.local); } catch { return false; } })();
  if (hasChrome) {
    return {
      get: (key) => new Promise((resolve) => chrome.storage.local.get([key], (o) => resolve(o ? o[key] : undefined))),
      set: (obj) => new Promise((resolve) => chrome.storage.local.set(obj, resolve)),
      remove: (key) => new Promise((resolve) => chrome.storage.local.remove(key, resolve)),
      watch: (fn) => { try { chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') fn(changes); }); } catch {} }
    };
  }
  /* preview mode: localStorage, no chrome.* */
  const read = (key) => { try { return JSON.parse(localStorage.getItem('bra_' + key) || 'null'); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem('bra_' + key, JSON.stringify(value)); } catch {} };
  return {
    get: async (key) => { const v = read(key); return v === null ? undefined : v; },
    set: async (obj) => { for (const [k, v] of Object.entries(obj)) write(k, v); },
    remove: async (key) => { try { localStorage.removeItem('bra_' + key); } catch {} },
    watch: (fn) => window.addEventListener('storage', (e) => { if (e.key && e.key.startsWith('bra_')) fn({}); })
  };
})();

let state = { ...DEFAULTS };
let theme = 'default';
let anim = 'on';
let feat = FEAT ? FEAT.defaults() : {};
let queue = { items: [], running: false, cursor: 0 };
let hostTheme = null; /* effective skin sent by the host page */

/* ---------------------------------------------------------------- painting */

const PAINT = {
  '--acc': 'acc',
  '--acc-alt': 'accAlt',
  '--acc-soft': 'accSoft',
  '--acc-ink': 'accInk',
  '--bg': 'bg',
  '--panel-a': 'panel',
  '--panel-b': 'row',
  '--chip': 'rowHi',
  '--glow-a': 'glowA',
  '--glow-b': 'glowB'
};

function paintTheme(id) {
  theme = id;
  document.body.dataset.theme = id;
  if (id === 'default') {
    for (const prop of Object.keys(PAINT)) document.body.style.removeProperty(prop);
  } else {
    const t = BRA.tokens(id);
    for (const [prop, key] of Object.entries(PAINT)) document.body.style.setProperty(prop, t[key]);
  }
  document.querySelectorAll('#themes .theme-card').forEach((card) => {
    card.setAttribute('aria-pressed', String(card.dataset.id === id));
  });
}

function paintAnim() {
  document.body.dataset.anim = anim;
  document.querySelectorAll('#anim button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === anim));
  });
}

/* ------------------------------------------------------------------- panes */

const PANES = ['random', 'themes', 'queue', 'about'];

function selectPane(name) {
  const next = PANES.includes(name) ? name : 'random';
  document.querySelectorAll('.rail-btn').forEach((btn) => {
    btn.setAttribute('aria-current', String(btn.dataset.pane === next));
  });
  for (const pane of PANES) {
    const el = document.getElementById('pane-' + pane);
    if (el) el.hidden = pane !== next;
  }
  const wrap = document.querySelector('.pane-wrap');
  if (wrap) wrap.scrollTop = 0;
  if (next === 'queue') paintQueue();
  notifyParent();
}

/* ------------------------------------------------------------------ status */

let statusTimer = null;
function status(text, id = 'rail-status') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    el.classList.remove('on');
    el.textContent = id === 'rail-status' ? 'Saved' : 'Saved as you pick';
  }, 1500);
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await store.set({ settings: { ...state } });
    status('Saved');
  }, 120);
}

/* ------------------------------------------------------------------- chips */

function makeChip(label, value, onclick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip';
  btn.dataset.v = String(value);
  btn.textContent = label;
  btn.addEventListener('click', onclick);
  return btn;
}

function buildFormats() {
  const box = document.getElementById('formats');
  box.innerHTML = '';
  for (const [key, , label] of FORMATS) {
    const btn = makeChip(label, key, () => {
      const next = !state[key];
      if (!next && FORMATS.filter(([k]) => k !== key && state[k]).length === 0) { status('Keep one on'); return; }
      state[key] = next;
      paintStates();
      save();
    });
    btn.dataset.k = key;
    box.appendChild(btn);
  }
}

function buildScores() {
  const box = document.getElementById('scores');
  box.innerHTML = '';
  for (const [value, label] of SCORES) {
    box.appendChild(makeChip(label, value, () => { state.minScore = value; paintStates(); save(); }));
  }
}

function buildGenres() {
  const box = document.getElementById('genres');
  box.innerHTML = '';
  for (const genre of GENRES) {
    box.appendChild(makeChip(genre, genre, () => {
      const list = Array.isArray(state.genres) ? state.genres : [];
      state.genres = list.includes(genre) ? list.filter((g) => g !== genre) : [...list, genre];
      paintStates();
      save();
    }));
  }
}

function buildRuntime() {
  const box = document.getElementById('runtime');
  box.innerHTML = '';
  for (const [value, label] of RUNTIMES) {
    box.appendChild(makeChip(label, value, () => { state.maxMinutes = Number(value) || 0; paintStates(); save(); }));
  }
}

function deepLabel(value) {
  let label = DEEP_LABELS[0][1];
  for (const [threshold, text] of DEEP_LABELS) if (value >= threshold) label = text;
  return label;
}

function paintStates() {
  document.querySelectorAll('#filters .chip, #dice-filters .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#formats .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#scores .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.v) === Number(state.minScore)));
  });
  document.querySelectorAll('#genres .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String((state.genres || []).includes(c.dataset.v)));
  });
  document.querySelectorAll('#runtime .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.v) === Number(state.maxMinutes || 0)));
  });
  document.querySelectorAll('#mode button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === state.openMode));
  });
  document.querySelectorAll('#latest-lang button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === normalizeLatestLang(state.latestLang)));
  });
  const genreCount = document.getElementById('genre-count');
  if (genreCount) {
    const n = (state.genres || []).length;
    genreCount.textContent = n ? `${n} on` : 'any';
  }
}

/* ------------------------------------------------------------------ themes */

function themeCard(id) {
  const t = BRA.tokens(id);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'theme-card';
  btn.dataset.id = id;
  btn.setAttribute('aria-pressed', String(id === theme));
  btn.innerHTML = `
    <span class="sw" style="background:${t.swatch}"></span>
    <span><span class="name">${t.label}</span><span class="note">${t.note}</span></span>
    <span class="tick">✓</span>`;
  btn.addEventListener('click', async () => {
    paintTheme(id);
    status('Applied', 'theme-status');
    await BRA.set(id);
  });
  return btn;
}

function themeGroup(group) {
  let ids = BRA.inGroup(group.id);
  if (!FEAT || !FEAT.isOn(feat, 'customSkin')) ids = ids.filter((id) => id !== 'custom');
  if (!ids.length) return null;

  const panel = document.createElement('section');
  panel.className = 'panel';
  const label = document.createElement('div');
  label.className = 'p-lbl';
  label.innerHTML = `${group.label}<span class="n">${ids.length}</span>`;
  const grid = document.createElement('div');
  grid.className = 'theme-grid';
  for (const id of ids) grid.appendChild(themeCard(id));
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = group.note;
  panel.append(label, grid, note);
  return panel;
}

function renderThemes() {
  if (!BRA) return;
  const box = document.getElementById('themes');
  box.innerHTML = '';
  for (const group of BRA.GROUPS) {
    const panel = themeGroup(group);
    if (panel) box.appendChild(panel);
  }
}

/* ------------------------------------------------------------------ extras */

/* Only the skins/page extras still have switches; the dice extras are the
 * Randomizer pane's own chips (Discovery, genres, runtime, lists). */
const FEAT_GROUP_HOSTS = { skins: { host: 'switch-skins', status: 'theme-status', count: 'skin-count' } };

function featureRow(f, statusId) {
  const value = feat[f.id];
  const row = document.createElement('div');
  row.className = 'feat-row';

  const name = document.createElement('div');
  name.className = 'feat-name';
  name.textContent = f.label;
  row.appendChild(name);

  const note = document.createElement('div');
  note.className = 'feat-note';
  note.textContent = f.note;

  if (f.type === 'bool') {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.feat = f.id;
    chip.setAttribute('aria-pressed', String(!!value));
    chip.textContent = value ? 'On' : 'Off';
    chip.addEventListener('click', async () => {
      const next = !feat[f.id];
      feat = { ...feat, [f.id]: next };
      if (FEAT) await FEAT.set({ [f.id]: next });
      paintFeatures();
      if (f.id === 'customSkin') { renderThemes(); paintTheme(theme); }
      status('Saved', statusId);
    });
    row.append(chip, note);
  } else if (f.type === 'range') {
    const wrap = document.createElement('div');
    wrap.className = 'range-row';
    const head = document.createElement('div');
    head.className = 'range-head';
    const label = document.createElement('span');
    label.textContent = f.label;
    const unit = f.id === 'dim' ? '%' : '';
    const out = document.createElement('output');
    out.textContent = String(value) + unit;
    head.append(label, out);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(f.min);
    input.max = String(f.max);
    input.step = String(f.step);
    input.value = String(value);
    input.dataset.feat = f.id;
    input.setAttribute('aria-label', f.label);
    input.addEventListener('input', () => { out.textContent = String(Number(input.value)) + unit; });
    input.addEventListener('change', async () => {
      const n = Number(input.value);
      feat = { ...feat, [f.id]: n };
      if (FEAT) await FEAT.set({ [f.id]: n });
      status('Saved', statusId);
    });
    wrap.append(head, input);
    row.append(wrap, note);
  } else if (f.type === 'color') {
    const wrap = document.createElement('div');
    wrap.className = 'color-row';
    const input = document.createElement('input');
    input.type = 'color';
    input.value = value;
    input.dataset.feat = f.id;
    input.setAttribute('aria-label', f.label);
    const code = document.createElement('code');
    code.textContent = value;
    input.addEventListener('input', () => { code.textContent = input.value; });
    input.addEventListener('change', async () => {
      feat = { ...feat, [f.id]: input.value };
      if (FEAT) await FEAT.set({ [f.id]: input.value });
      status('Saved', statusId);
    });
    wrap.append(input, code);
    row.append(wrap, note);
  }

  return row;
}

function renderSwitches() {
  if (!FEAT) return;
  for (const [groupId, cfg] of Object.entries(FEAT_GROUP_HOSTS)) {
    const host = document.getElementById(cfg.host);
    if (!host) continue;
    host.innerHTML = '';
    for (const f of FEAT.FEATURES.filter((x) => x.group === groupId)) {
      host.appendChild(featureRow(f, cfg.status));
    }
    const count = document.getElementById(cfg.count);
    if (count) count.textContent = String(host.querySelectorAll('.feat-row').length);
  }
}

function paintFeatures() {
  if (!FEAT) return;
  document.querySelectorAll('[data-feat]').forEach((el) => {
    const f = FEAT.byId[el.dataset.feat];
    const value = feat[el.dataset.feat];
    if (!f || typeof value === 'undefined') return;
    if (f.type === 'bool') {
      el.setAttribute('aria-pressed', String(!!value));
      el.textContent = value ? 'On' : 'Off';
    } else if (f.type === 'range') {
      if (document.activeElement !== el) el.value = String(value);
      const out = el.parentElement && el.parentElement.querySelector('output');
      const unit = f.id === 'dim' ? '%' : '';
      if (out) out.textContent = String(value) + unit;
    } else if (f.type === 'color') {
      if (document.activeElement !== el) el.value = value;
      const code = el.parentElement && el.parentElement.querySelector('code');
      if (code) code.textContent = value;
    }
  });
}

/* ------------------------------------------------------------- discovery --- */

/* The Discovery chips are the single control for airingOnly / preferDub /
 * hiddenGems / keepOnly. The feature registry keeps its own copy so the dice
 * can read it; boot copies the stored picker settings over the registry so
 * roll()'s `featOn(...) && settings.x` cannot disagree. */
async function syncDiscoveryRegistry() {
  if (!FEAT) return;
  const patch = {};
  for (const key of DISCOVERY_KEYS) {
    const value = !!state[key];
    if (!!feat[key] !== value) patch[key] = value;
  }
  if (!Object.keys(patch).length) return;
  feat = { ...feat, ...patch };
  await FEAT.set(patch);
}

/* genreRoll, runtimeBudget and banKeep lost their switch with the Dice
 * features panel. Their UI (genres, episode length, keep/ban lists) is always
 * shown, so pin the registry on rather than leaving a stale "off" to silently
 * disable those controls. */
async function enableUnmanagedFeatures() {
  if (!FEAT) return;
  const patch = {};
  for (const key of ['genreRoll', 'runtimeBudget', 'banKeep']) {
    if (!FEAT.isOn(feat, key)) patch[key] = true;
  }
  if (!Object.keys(patch).length) return;
  feat = { ...feat, ...patch };
  await FEAT.set(patch);
}

async function setDiscovery(key, value) {
  const on = !!value;
  state[key] = on;
  feat = { ...feat, [key]: on };
  paintStates();
  save();
  if (FEAT) await FEAT.set({ [key]: on });
}

async function reloadFeatures() {
  if (!FEAT) return;
  feat = await FEAT.get();
  const input = document.getElementById('deepcut');
  if (input) {
    input.value = String(feat.deepCut);
    const out = document.getElementById('deepcut-out');
    if (out) out.textContent = String(feat.deepCut);
    const lbl = document.getElementById('deepcut-lbl');
    if (lbl) lbl.textContent = deepLabel(Number(feat.deepCut));
  }
  paintFeatures();
}

/* ------------------------------------------------------- kept for later --- */

/* ra_keep_v1 is ids only, so each row hydrates its title from the public API.
 * This page also runs on a chrome-extension:// origin inside the site's
 * iframe, where a relative URL would 404 — hence the absolute host. The cache
 * is per page: a repaint (every remove) reads it instead of refetching, and a
 * failed lookup is cached as null so one dead id cannot retry forever. */
const KEEP_API = 'https://reanime.cz/api/v1/anime/';
const KEEP_FETCH_MAX = 4;
const keepCache = new Map(); /* id -> { title, cover } | null */
const keepPending = new Map(); /* id -> in-flight promise, dedupes repaints */
let keepStamp = 0; /* bumped by every paint; stale hydration workers bail on it */

function keepTitleOf(detail) {
  const title = detail && detail.title;
  if (!title) return '';
  return title.user_preferred || title.english || title.romaji || '';
}

function keepCoverOf(detail) {
  const cover = detail && detail.cover_image;
  return cover ? (cover.large || cover.medium || '') : '';
}

function keepDetail(id) {
  const key = String(id);
  if (keepCache.has(key)) return Promise.resolve(keepCache.get(key));
  if (keepPending.has(key)) return keepPending.get(key);
  const task = (async () => {
    try {
      const res = await fetch(KEEP_API + encodeURIComponent(key), { headers: { accept: 'application/json' } });
      if (!res.ok) return null;
      const data = await res.json();
      const title = keepTitleOf(data);
      return title ? { title, cover: keepCoverOf(data) } : null;
    } catch { return null; }
  })();
  keepPending.set(key, task);
  return task;
}

/* Replace a broken or absent cover with the title's initial. */
function keepCoverNode(detail, id) {
  const label = String((detail && detail.title) || id || '?');
  const letter = ([...label.trim()][0] || '?').toUpperCase();
  const fallback = () => {
    const span = document.createElement('span');
    span.className = 'keep-cover fallback';
    span.textContent = letter;
    return span;
  };
  if (!detail || !detail.cover) return fallback();
  const img = document.createElement('img');
  img.className = 'keep-cover';
  img.alt = '';
  img.loading = 'lazy';
  img.src = detail.cover;
  img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  return img;
}

function keepRow(id, kind = 'keep') {
  const detail = keepCache.get(id) || null;
  const key = kind === 'ban' ? BAN_KEY : KEEP_KEY;
  const noun = kind === 'ban' ? 'banned list' : 'kept list';
  const row = document.createElement('div');
  row.className = 'keep-item';
  row.dataset.id = id;

  const link = document.createElement('a');
  link.className = detail ? 'keep-title' : 'keep-title pending';
  link.href = `https://reanime.cz/anime/${encodeURIComponent(id)}`;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = detail ? detail.title : id;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'keep-remove';
  remove.textContent = '×';
  remove.setAttribute('aria-label', `Remove from ${noun}`);
  remove.addEventListener('click', async () => {
    const current = await store.get(key);
    const next = (Array.isArray(current) ? current : []).filter((x) => String(x) !== String(id));
    await store.set({ [key]: next });
    await paintLists();
    status(`Removed from ${noun}`);
  });

  row.append(keepCoverNode(detail, id), link, remove);
  return row;
}

function applyKeepDetail(row, id, detail) {
  if (!detail) return; /* the id stays the label and the row stays removable */
  const link = row.querySelector('.keep-title');
  if (link) {
    link.textContent = detail.title;
    link.classList.remove('pending');
  }
  const cover = row.querySelector('.keep-cover');
  if (cover) cover.replaceWith(keepCoverNode(detail, id));
}

/* Resolve titles at most KEEP_FETCH_MAX at a time. Rows are already on screen
 * with the id as their label, so this never blocks the paint. */
function hydrateKeeps(jobs, stamp) {
  let next = 0;
  const run = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const detail = await keepDetail(job.id);
      if (stamp !== keepStamp) return; /* a newer paint owns the DOM */
      applyKeepDetail(job.row, job.id, detail);
    }
  };
  const workers = [];
  for (let n = 0; n < Math.min(KEEP_FETCH_MAX, jobs.length); n++) workers.push(run());
  return Promise.all(workers);
}

async function paintLists() {
  const [keeps, bans] = await Promise.all([
    store.get(KEEP_KEY).then((x) => (Array.isArray(x) ? x : [])),
    store.get(BAN_KEY).then((x) => (Array.isArray(x) ? x : []))
  ]);
  const k = document.getElementById('keep-count');
  const b = document.getElementById('ban-count');
  if (k) k.textContent = String(keeps.length);
  if (b) b.textContent = String(bans.length);

  keepStamp += 1; /* invalidates any hydration pass still in flight */
  const stamp = keepStamp;
  const jobs = [];

  for (const [listId, hintId, ids, kind] of [
    ['keep-list', 'keep-empty', keeps, 'keep'],
    ['ban-list', 'ban-empty', bans, 'ban']
  ]) {
    const list = document.getElementById(listId);
    if (!list) continue;
    const hint = document.getElementById(hintId);
    list.innerHTML = '';
    list.hidden = ids.length === 0;
    if (hint) hint.hidden = ids.length > 0;
    for (const id of ids.map(String)) {
      list.appendChild(keepRow(id, kind));
      if (!keepCache.has(id)) jobs.push({ id, row: list.lastElementChild });
    }
  }

  if (jobs.length) hydrateKeeps(jobs, stamp).catch(() => {});
}

/* ------------------------------------------------------------------- queue */

function queueItemRow(item, index) {
  const li = document.createElement('li');
  li.className = 'queue-item';

  const idx = document.createElement('span');
  idx.className = 'idx';
  idx.textContent = String(index + 1);

  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.src = item.cover || '';
  img.addEventListener('error', () => {
    const fallback = document.createElement('span');
    fallback.className = 'cover-fallback';
    fallback.textContent = (item.title || item.id || '?').slice(0, 1).toUpperCase();
    img.replaceWith(fallback);
  }, { once: true });

  const meta = document.createElement('div');
  const title = document.createElement('p');
  title.className = 'title';
  title.textContent = item.title || item.id;
  const sub = document.createElement('p');
  sub.className = 'sub';
  const ep = document.createElement('span');
  ep.className = 'queue-pill acc';
  ep.textContent = 'EP ' + item.ep;
  const lang = document.createElement('span');
  lang.className = 'queue-pill';
  lang.textContent = item.lang === 'dub' ? 'Dub' : 'Sub';
  sub.append(ep, lang);
  if (item.duration) {
    const d = document.createElement('span');
    d.textContent = item.duration + ' min';
    sub.appendChild(d);
  }
  if (item.epTitle) {
    const t = document.createElement('span');
    t.textContent = item.epTitle;
    sub.appendChild(t);
  }
  meta.append(title, sub);

  const rm = document.createElement('button');
  rm.type = 'button';
  rm.title = 'Remove';
  rm.setAttribute('aria-label', 'Remove from queue');
  rm.textContent = '✕';
  rm.addEventListener('click', async () => {
    const next = (queue.items || []).filter((it, i) => i !== index);
    queue = { ...queue, items: next, running: queue.running && next.length > 0, cursor: Math.min(queue.cursor || 0, Math.max(0, next.length - 1)) };
    await store.set({ [QUEUE_KEY]: queue });
    paintQueue();
    status('Removed');
  });

  li.append(idx, img, meta, rm);
  return li;
}

function paintQueue() {
  const list = document.getElementById('queue-list');
  const empty = document.getElementById('queue-empty');
  const count = document.getElementById('queue-count');
  const badge = document.getElementById('rail-queue-count');
  if (!list) return;

  const items = queue.items || [];
  list.innerHTML = '';
  items.forEach((item, i) => list.appendChild(queueItemRow(item, i)));

  const remaining = queue.running ? Math.max(0, items.length - (queue.cursor || 0)) : items.length;
  if (count) count.textContent = queue.running ? `playing · ${remaining} left` : `${items.length} queued`;
  if (empty) empty.hidden = items.length > 0;
  if (badge) { badge.hidden = items.length === 0; badge.textContent = String(remaining); }

  const play = document.getElementById('queue-play');
  const stop = document.getElementById('queue-stop');
  const clear = document.getElementById('queue-clear');
  if (play) { play.disabled = items.length === 0; play.textContent = queue.running ? 'Resume' : 'Play queue'; }
  if (stop) stop.disabled = !queue.running;
  if (clear) clear.disabled = items.length === 0;
}

function queueCommand(action) {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'bra-settings-queue', action }, '*');
    status(action === 'play' ? 'Playing…' : 'Stopped');
    return;
  }
  location.href = 'https://reanime.cz/home';
}

/* ---------------------------------------------------------------- messaging */

function notifyParent() {
  if (window.parent === window) return;
  try { window.parent.postMessage({ type: 'bra-settings-resize', height: document.body.scrollHeight }, '*'); } catch {}
}

function wirePanels() {
  document.querySelectorAll('.rail-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectPane(btn.dataset.pane));
  });

  document.getElementById('close-btn').addEventListener('click', () => {
    if (window.parent !== window) window.parent.postMessage({ type: 'bra-settings-close' }, '*');
    else if (history.length > 1) history.back();
    else window.close();
  });

  document.querySelectorAll('#filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state[btn.dataset.k] = !state[btn.dataset.k];
      paintStates();
      save();
    });
  });

  /* Discovery: one control for both the picker setting and the feature registry */
  document.querySelectorAll('#dice-filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => setDiscovery(btn.dataset.k, !state[btn.dataset.k]));
  });

  document.querySelectorAll('#latest-lang button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.latestLang = normalizeLatestLang(btn.dataset.v);
      paintStates();
      save();
    });
  });

  document.querySelectorAll('#mode button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.openMode = btn.dataset.v;
      paintStates();
      save();
    });
  });

  document.querySelectorAll('#anim button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      anim = BRA.normalizeAnim(btn.dataset.v);
      paintAnim();
      await BRA.setAnim(anim);
      status('Saved', 'theme-status');
    });
  });

  const deep = document.getElementById('deepcut');
  if (deep) {
    deep.addEventListener('input', () => {
      const n = Number(deep.value);
      const out = document.getElementById('deepcut-out');
      if (out) out.textContent = String(n);
      const lbl = document.getElementById('deepcut-lbl');
      if (lbl) lbl.textContent = deepLabel(n);
    });
    deep.addEventListener('change', async () => {
      const n = Number(deep.value);
      feat = { ...feat, deepCut: n };
      if (FEAT) await FEAT.set({ deepCut: n });
      status('Saved');
    });
  }

  const clearKeep = document.getElementById('clear-keep');
  if (clearKeep) clearKeep.addEventListener('click', async () => { await store.remove(KEEP_KEY); await paintLists(); status('Keep list cleared'); });
  const clearBan = document.getElementById('clear-ban');
  if (clearBan) clearBan.addEventListener('click', async () => { await store.remove(BAN_KEY); await paintLists(); status('Ban list cleared'); });

  const reset = document.getElementById('reset');
  if (reset) reset.addEventListener('click', async () => {
    state = { ...DEFAULTS };
    state.latestLang = normalizeLatestLang(state.latestLang);
    await store.set({ settings: { ...state } });
    await store.remove('recent');
    await syncDiscoveryRegistry();
    await enableUnmanagedFeatures();
    paintStates();
    status('Reset picker');
  });

  const play = document.getElementById('queue-play');
  if (play) play.addEventListener('click', () => queueCommand('play'));
  const stop = document.getElementById('queue-stop');
  if (stop) stop.addEventListener('click', () => queueCommand('stop'));
  const clear = document.getElementById('queue-clear');
  if (clear) clear.addEventListener('click', async () => {
    queue = { items: [], running: false, cursor: 0, autonextRestore: null };
    await store.set({ [QUEUE_KEY]: queue });
    paintQueue();
    status('Queue cleared');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && window.parent !== window) window.parent.postMessage({ type: 'bra-settings-close' }, '*');
  });
}

/* -------------------------------------------------------------------- boot */

(async function boot() {
  document.querySelectorAll('[data-version]').forEach((el) => { el.textContent = VERSION; });
  buildFormats();
  buildScores();
  buildGenres();
  buildRuntime();
  wirePanels();

  const saved = await store.get('settings');
  state = { ...DEFAULTS, ...(saved || {}) };
  if (!SCORES.some(([v]) => Number(v) === Number(state.minScore))) state.minScore = 0;
  if (!FORMATS.some(([k]) => state[k])) state.tv = true;
  if (!Array.isArray(state.genres)) state.genres = [];
  state.genres = state.genres.filter((g) => GENRES.includes(g));
  if (!RUNTIMES.some(([v]) => Number(v) === Number(state.maxMinutes))) state.maxMinutes = 0;
  state.latestLang = normalizeLatestLang(state.latestLang);
  paintStates();

  if (FEAT) {
    feat = await FEAT.get();
    renderSwitches();
    await reloadFeatures();
    /* the Discovery chips are the source of truth for those four features */
    await syncDiscoveryRegistry();
    await enableUnmanagedFeatures();
    try { FEAT.watch((next) => { feat = next; reloadFeatures(); }); } catch {}
  }
  await paintLists();

  let stored = 'default';
  try { stored = await BRA.get(); } catch {}
  paintTheme(hostTheme || stored);
  renderThemes();

  try { anim = await BRA.getAnim(); } catch {}
  paintAnim();
  BRA.watch((next) => paintTheme(next));
  BRA.watchAnim((next) => { anim = next; paintAnim(); });

  queue = (await store.get(QUEUE_KEY)) || { items: [], running: false, cursor: 0 };
  paintQueue();

  store.watch((changes) => {
    if (changes && changes[QUEUE_KEY]) {
      queue = changes[QUEUE_KEY].newValue || { items: [], running: false, cursor: 0 };
      paintQueue();
    }
    if (changes && changes.settings) {
      state = { ...DEFAULTS, ...(changes.settings.newValue || {}) };
      paintStates();
    }
    /* a ★ Keep / ✕ on the page behind the sheet keeps this list live */
    if (changes && changes[KEEP_KEY]) paintLists();
  });

  /* the host page can ask for a section (e.g. the queue badge) */
  window.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'bra-settings-open' && d.pane) selectPane(d.pane);
    /* the effective skin on the page, so the sheet matches what is on screen */
    else if (d.type === 'bra-settings-theme' && d.theme) { hostTheme = d.theme; paintTheme(d.theme); }
  });

  selectPane((location.hash || '').replace('#', '') || 'random');
  if (window.parent !== window) {
    try { window.parent.postMessage({ type: 'bra-settings-ready' }, '*'); } catch {}
  }
  notifyParent();
  if (window.parent === window) document.body.classList.add('standalone');
})().catch((err) => {
  console.error('Better Re:ANIME settings failed to boot', err);
});
