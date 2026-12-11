/* Better Re:ANIME — popup
 *
 * Two tabs: Random (the picker settings, autosaved) and Themes (site skin).
 * Theme values live in lib/theme.js so the popup, the content script and the
 * injected card can never disagree about what "Sakura" means, and the theme
 * tab is built from that registry in its two groups: skins the site itself
 * ships, and the ones this extension wrote.
 *
 * The switches in lib/features.js have no tab of their own: each group renders
 * into the tab that owns its surface — dice in Random next to the panels it
 * gates, skins in Themes next to the skin list — through renderSwitches().
 */

const BRA = window.__bra;
const FEAT = window.__braFeatures;
const { DEFAULTS, FORMATS, GENRES } = BRA;

const SCORES = [
  [0, 'Any'], [50, '5.0+'], [55, '5.5+'], [60, '6.0+'], [65, '6.5+'],
  [70, '7.0+'], [75, '7.5+'], [80, '8.0+'], [85, '8.5+'], [90, '9.0+']
];

const RUNTIMES = [[0, 'Any'], [25, '≤25m'], [45, '≤45m'], [60, '≤60m']];

const KEEP_KEY = 'ra_keep_v1';
const BAN_KEY = 'ra_ban_v1';

const DEEP_LABELS = [
  [0, 'Balanced'], [30, 'Slightly popular'], [60, 'Half & half'],
  [90, 'Leaning obscure'], [100, 'Deep cuts']
];

const store = {
  get(key) {
    return new Promise((resolve) => {
      chrome.storage.local.get([key], (o) => resolve(o ? o[key] : undefined));
    });
  },
  set(obj) {
    return new Promise((resolve) => { chrome.storage.local.set(obj, resolve); });
  },
  remove(key) {
    return new Promise((resolve) => { chrome.storage.local.remove(key, resolve); });
  }
};

let state = { ...DEFAULTS };
let theme = 'default';
let anim = 'on';
let feat = FEAT ? FEAT.defaults() : {};

/* Set only when this page runs in the header gear's iframe (see the framed
 * block at the bottom); the tabs and the gates call it so a height that changes
 * without the body's own box changing still reaches the host page. */
let frameReport = null;

/* -------------------------------------------------------------------- tabs */

function selectTab(name) {
  document.querySelectorAll('.tabs button').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.tab === name));
  });
  document.querySelectorAll('main > section, [role="tabpanel"]').forEach((panel) => {
    if (panel.id === `tab-${name}`) panel.hidden = false;
    else if (panel.id && panel.id.startsWith('tab-')) panel.hidden = true;
  });
  if (frameReport) frameReport();
}

/* ------------------------------------------------------------------ render */

function makeChip(label, value, onclick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip';
  btn.dataset.v = String(value);
  btn.textContent = label;
  btn.addEventListener('click', onclick);
  return btn;
}

function buildFormatChips() {
  const box = document.getElementById('formats');
  box.innerHTML = '';
  for (const [key, , label] of FORMATS) {
    const btn = makeChip(label, key, () => {
      const next = !state[key];
      if (!next) {
        const remaining = FORMATS.filter(([k]) => k !== key && state[k]).length;
        if (!remaining) { status('Keep one on'); return; }
      }
      state[key] = next;
      render();
      save();
    });
    btn.dataset.k = key;
    box.appendChild(btn);
  }
}

function buildScoreChips() {
  const box = document.getElementById('chips');
  box.innerHTML = '';
  for (const [value, label] of SCORES) {
    box.appendChild(makeChip(label, value, () => {
      state.minScore = value;
      render();
      save();
    }));
  }
}

function buildGenreChips() {
  const box = document.getElementById('genres');
  if (!box) return;
  box.innerHTML = '';
  for (const genre of GENRES) {
    box.appendChild(makeChip(genre, genre, () => {
      const list = Array.isArray(state.genres) ? state.genres : [];
      state.genres = list.includes(genre) ? list.filter((g) => g !== genre) : [...list, genre];
      render();
      save();
    }));
  }
}

function buildRuntimeChips() {
  const box = document.getElementById('runtime');
  if (!box) return;
  box.innerHTML = '';
  for (const [value, label] of RUNTIMES) {
    box.appendChild(makeChip(label, value, () => {
      state.maxMinutes = Number(value) || 0;
      render();
      save();
    }));
  }
}

function deepLabel(value) {
  let label = DEEP_LABELS[0][1];
  for (const [threshold, text] of DEEP_LABELS) if (value >= threshold) label = text;
  return label;
}

function render() {
  document.querySelectorAll('#filters .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#dice-filters .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#formats .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#chips .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.v) === Number(state.minScore)));
  });
  document.querySelectorAll('#genres .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String((state.genres || []).includes(c.dataset.v)));
  });
  document.querySelectorAll('#runtime .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.v) === Number(state.maxMinutes || 0)));
  });
  const genreCount = document.getElementById('genre-count');
  if (genreCount) {
    const n = (state.genres || []).length;
    genreCount.textContent = n ? `${n} on` : 'any';
  }
  document.querySelectorAll('#mode button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === state.openMode));
  });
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
  btn.addEventListener('click', () => setTheme(id));
  return btn;
}

/* Two lists, in registry order: official (the site's own skins, Halloween among
 * them) then unofficial (written here). */
function renderThemes() {
  const box = document.getElementById('themes');
  if (!box || !BRA) return;
  box.innerHTML = '';

  for (const group of BRA.GROUPS) {
    /* the generated palette only exists while its switch is on */
    let ids = BRA.inGroup(group.id);
    if (!FEAT || !FEAT.isOn(feat, 'customSkin')) ids = ids.filter((id) => id !== 'custom');
    if (!ids.length) continue;

    const panel = document.createElement('section');
    panel.className = 'panel grp';

    const label = document.createElement('div');
    label.className = 'p-lbl';
    label.innerHTML = `${group.label}<span class="n">${ids.length}</span>`;

    const stack = document.createElement('div');
    stack.className = 'stack';
    for (const id of ids) stack.appendChild(themeCard(id));

    const note = document.createElement('p');
    note.className = 'theme-note';
    note.textContent = group.note;

    panel.append(label, stack, note);
    box.appendChild(panel);
  }
}

/* The whole popup palette comes from the registry entry, so a new theme skins
 * this panel without touching popup.html. */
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

  if (BRA) {
    const t = BRA.tokens(id);
    for (const [prop, key] of Object.entries(PAINT)) {
      if (id === 'default') document.body.style.removeProperty(prop);
      else document.body.style.setProperty(prop, t[key]);
    }
  }

  document.querySelectorAll('#themes .theme-card').forEach((card) => {
    card.setAttribute('aria-pressed', String(card.dataset.id === id));
  });
}

async function setTheme(id) {
  paintTheme(id);
  status('Applied', 'theme-status');
  if (BRA) await BRA.set(id);
}

/* -------------------------------------------------------------- animations */

/* A plain switch, defaulting to on. Nothing here consults
 * prefers-reduced-motion: that flag follows Windows' "Animation effects"
 * setting, and having it off used to freeze every skin while the popup still
 * said "Follow system" — the same stored choice now means the same thing on
 * every machine. */
function paintAnim() {
  document.body.dataset.anim = anim;
  document.querySelectorAll('#anim button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === anim));
  });
}

async function setAnim(value) {
  anim = BRA ? BRA.normalizeAnim(value) : value;
  paintAnim();
  if (BRA) await BRA.setAnim(anim);
}

/* ---------------------------------------------------------------- features */

/* The switches are not a tab of their own: each group is rendered into the tab
 * whose surface it drives, and `FEAT_STATUS` picks the footer of that tab to
 * report the save in. */
const FEAT_HOSTS = { dice: 'switch-dice', skins: 'switch-skins' };
const FEAT_STATUS = { dice: 'status', skins: 'theme-status' };

/* The deep-cut slider already lives in the Discovery panel, bound to the same
 * stored value, so it is not rendered a second time next to the dice switches. */
const FEAT_SKIP = new Set(['deepCut']);

/* Which Random-tab surface a feature owns; hidden when its switch is off. */
const GATES = {
  genreRoll: ['#panel-genres'],
  airingOnly: ['[data-k="airingOnly"]'],
  preferDub: ['[data-k="preferDub"]'],
  hiddenGems: ['[data-k="hiddenGems"]'],
  runtimeBudget: ['block-runtime'],
  /* rolling the keep list needs the keep/ban lists to exist first */
  banKeep: ['#panel-lists', '[data-k="keepOnly"]']
};

function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = hidden;
  node.style.display = hidden ? 'none' : '';
}

function applyFeatureGates() {
  for (const [id, selectors] of Object.entries(GATES)) {
    const on = FEAT ? FEAT.isOn(feat, id) : true;
    for (const sel of selectors) {
      if (sel === 'block-runtime') {
        const chips = document.getElementById('runtime');
        setHidden(chips, !on);
        setHidden(chips && chips.previousElementSibling, !on);
      } else if (sel.startsWith('#')) {
        setHidden(document.getElementById(sel.slice(1)), !on);
      } else {
        setHidden(document.querySelector(sel), !on);
      }
    }
  }

  /* the discovery panel disappears when none of its rows are visible */
  const discovery = document.getElementById('panel-discovery');
  if (discovery) {
    const visible = [...discovery.querySelectorAll('.chip, .range-row, #runtime')]
      .some((node) => node && !node.hidden && node.style.display !== 'none');
    setHidden(discovery, !visible);
  }

  if (frameReport) frameReport();
}

/* One switch: the registry's label and note, and a control that writes straight
 * to the feature store. `statusId` is the footer of the tab hosting the row. */
function featureRow(f, statusId) {
  const value = feat[f.id];
  const row = document.createElement('div');
  row.className = 'feat-row';

  const name = document.createElement('div');
  name.className = 'feat-name';
  name.textContent = f.label;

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
      applyFeatureGates();
      if (f.id === 'customSkin') { renderThemes(); paintTheme(theme); }
      status('Saved', statusId);
    });
    row.append(name, chip, note);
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
      applyFeatureGates();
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
    row.append(name, wrap, note);
  }

  return row;
}

/* Each group lands in the tab that owns its surface: dice in Random, skins in
 * Themes. A group without a host is skipped, and so is a feature whose control
 * already exists there (FEAT_SKIP). */
function renderSwitches() {
  if (!FEAT) return;

  for (const group of FEAT.GROUPS) {
    const host = document.getElementById(FEAT_HOSTS[group.id]);
    if (!host) continue;
    const items = FEAT.FEATURES.filter((f) => f.group === group.id && !FEAT_SKIP.has(f.id));
    if (!items.length) continue;
    const statusId = FEAT_STATUS[group.id] || 'status';

    const panel = document.createElement('section');
    panel.className = 'panel';
    const label = document.createElement('div');
    label.className = 'p-lbl';
    label.innerHTML = `${group.label}<span class="n">${items.length}</span>`;
    panel.appendChild(label);
    for (const f of items) panel.appendChild(featureRow(f, statusId));
    const note = document.createElement('p');
    note.className = 'theme-note';
    note.textContent = group.note;
    panel.appendChild(note);

    host.innerHTML = '';
    host.appendChild(panel);
  }

  paintFeatures();
}

/* Draws the stored state back onto every switch on both tabs. reloadFeatures()
 * runs this after FEAT.watch, so a change made in the other tab or another
 * window lands here without a reload. */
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
  applyFeatureGates();
}

/* -------------------------------------------------------------- keep / ban */

async function paintLists() {
  const [keeps, bans] = await Promise.all([
    store.get(KEEP_KEY).then((x) => x || []),
    store.get(BAN_KEY).then((x) => x || [])
  ]);
  const k = document.getElementById('keep-count');
  const b = document.getElementById('ban-count');
  if (k) k.textContent = String(keeps.length);
  if (b) b.textContent = String(bans.length);
}

/* ------------------------------------------------------------------ status */

/* Each footer's resting text, restored after the flash. */
const IDLE = { status: 'Autosave', 'theme-status': 'Saved as you pick' };

/* One timer per footer: the two tabs are used in the same session, and a flash
 * in one must not strand the other on "Saved". */
const statusTimers = {};
function status(text, id = 'status') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(statusTimers[id]);
  statusTimers[id] = setTimeout(() => {
    el.classList.remove('on');
    el.textContent = IDLE[id] || '';
  }, 1500);
}

/* -------------------------------------------------------------------- save */

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await store.set({ settings: { ...state } });
    status('Saved');
  }, 120);
}

/* -------------------------------------------------------------------- wire */

function wire() {
  document.querySelectorAll('.tabs button').forEach((btn) => {
    btn.addEventListener('click', () => selectTab(btn.dataset.tab));
  });

  document.querySelectorAll('#filters .chip, #dice-filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.k;
      state[k] = !state[k];
      render();
      save();
    });
  });

  const deepInput = document.getElementById('deepcut');
  if (deepInput) {
    deepInput.addEventListener('input', () => {
      const n = Number(deepInput.value);
      const out = document.getElementById('deepcut-out');
      if (out) out.textContent = String(n);
      const lbl = document.getElementById('deepcut-lbl');
      if (lbl) lbl.textContent = deepLabel(n);
    });
    deepInput.addEventListener('change', async () => {
      const n = Number(deepInput.value);
      feat = { ...feat, deepCut: n };
      if (FEAT) await FEAT.set({ deepCut: n });
      status('Saved');
    });
  }

  const clearKeep = document.getElementById('clear-keep');
  if (clearKeep) clearKeep.addEventListener('click', async () => {
    await store.remove(KEEP_KEY);
    await paintLists();
    status('Keep list cleared');
  });
  const clearBan = document.getElementById('clear-ban');
  if (clearBan) clearBan.addEventListener('click', async () => {
    await store.remove(BAN_KEY);
    await paintLists();
    status('Ban list cleared');
  });

  document.querySelectorAll('#mode button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.openMode = btn.dataset.v;
      render();
      save();
    });
  });

  document.querySelectorAll('#anim button').forEach((btn) => {
    btn.addEventListener('click', () => setAnim(btn.dataset.v));
  });

  document.getElementById('reset').addEventListener('click', async () => {
    state = { ...DEFAULTS };
    await store.set({ settings: { ...state } });
    await store.remove('recent');
    render();
    status('Reset');
  });
}

/* -------------------------------------------------------------------- boot */

(async function boot() {
  buildFormatChips();
  buildScoreChips();
  buildGenreChips();
  buildRuntimeChips();
  wire();

  const saved = await store.get('settings');
  state = { ...DEFAULTS, ...(saved || {}) };
  if (!SCORES.some(([v]) => Number(v) === Number(state.minScore))) state.minScore = 0;
  if (!FORMATS.some(([k]) => state[k])) state.tv = true;
  if (!Array.isArray(state.genres)) state.genres = [];
  state.genres = state.genres.filter((g) => GENRES.includes(g));
  if (!RUNTIMES.some(([v]) => Number(v) === Number(state.maxMinutes))) state.maxMinutes = 0;
  render();

  if (FEAT) {
    feat = await FEAT.get();
    renderSwitches();
    await reloadFeatures();
    try { FEAT.watch((next) => { feat = next; reloadFeatures(); }); } catch {}
  }
  await paintLists();

  let stored = 'default';
  try { stored = BRA ? await BRA.get() : 'default'; } catch {}
  paintTheme(stored);
  renderThemes();

  try { anim = BRA ? await BRA.getAnim() : 'on'; } catch {}
  paintAnim();

  if (BRA) BRA.watch((next) => paintTheme(next));
  if (BRA) BRA.watchAnim((next) => { anim = next; paintAnim(); });

  if (frameReport) frameReport();
})().catch(() => {});

/* ------------------------------------------------------------------ framed */

/* random.js can also open this page in an iframe under the header gear, so the
 * extension works without being pinned. There the frame has no natural size:
 * report the content height to the host page, and hand Esc back so it closes
 * the panel like the toolbar popup would. Height is all that crosses over. */
if (window.top !== window) {
  document.documentElement.classList.add('framed');
  const report = () => {
    window.parent.postMessage({ type: 'bra-popup-size', height: document.body.scrollHeight }, '*');
  };
  /* The observer misses the swaps that keep the body box but change which
   * panels are open, so selectTab, applyFeatureGates and the end of boot call
   * the same report as well. */
  frameReport = report;
  new ResizeObserver(report).observe(document.body);
  report();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.parent.postMessage({ type: 'bra-popup-close' }, '*');
  });
}
