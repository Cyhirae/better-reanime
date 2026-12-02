/* Better Re:ANIME — popup
 *
 * Two tabs: Random (the picker settings, autosaved) and Themes (site skin).
 * Theme values live in lib/theme.js so the popup, the content script and the
 * injected card can never disagree about what "Sakura" means, and the theme
 * tab is built from that registry in its two groups: skins the site itself
 * ships, and the ones this extension wrote.
 */

const BRA = window.__bra;
const { DEFAULTS, FORMATS } = BRA;

const SCORES = [
  [0, 'Any'], [50, '5.0+'], [55, '5.5+'], [60, '6.0+'], [65, '6.5+'],
  [70, '7.0+'], [75, '7.5+'], [80, '8.0+'], [85, '8.5+'], [90, '9.0+']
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

/* -------------------------------------------------------------------- tabs */

function selectTab(name) {
  document.querySelectorAll('.tabs button').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.tab === name));
  });
  document.querySelectorAll('main > section, [role="tabpanel"]').forEach((panel) => {
    if (panel.id === `tab-${name}`) panel.hidden = false;
    else if (panel.id && panel.id.startsWith('tab-')) panel.hidden = true;
  });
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

function render() {
  document.querySelectorAll('#filters .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#formats .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(!!state[c.dataset.k]));
  });
  document.querySelectorAll('#chips .chip').forEach((c) => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.v) === Number(state.minScore)));
  });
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
    const ids = BRA.inGroup(group.id);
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
  const el = document.getElementById('theme-status');
  if (el) {
    el.textContent = 'Applied';
    el.classList.add('on');
    setTimeout(() => { el.classList.remove('on'); }, 1500);
  }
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

/* ------------------------------------------------------------------ status */

let statusTimer = null;
function status(text) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    el.classList.remove('on');
    el.textContent = 'Autosave';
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

  document.querySelectorAll('#filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.k;
      state[k] = !state[k];
      render();
      save();
    });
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
  wire();

  const saved = await store.get('settings');
  state = { ...DEFAULTS, ...(saved || {}) };
  if (!SCORES.some(([v]) => Number(v) === Number(state.minScore))) state.minScore = 0;
  if (!FORMATS.some(([k]) => state[k])) state.tv = true;
  render();

  let stored = 'default';
  try { stored = BRA ? await BRA.get() : 'default'; } catch {}
  paintTheme(stored);
  renderThemes();

  try { anim = BRA ? await BRA.getAnim() : 'on'; } catch {}
  paintAnim();

  if (BRA) BRA.watch((next) => paintTheme(next));
  if (BRA) BRA.watchAnim((next) => { anim = next; paintAnim(); });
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
  new ResizeObserver(report).observe(document.body);
  report();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.parent.postMessage({ type: 'bra-popup-close' }, '*');
  });
}
