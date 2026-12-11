/* Better Re:ANIME — feature switches
 *
 * One registry for the optional behaviour added in 1.6.0, so the settings sheet,
 * the dice, the queue and the skin applier can never disagree about what is on.
 *
 * Every entry is a row in the settings sheet's Randomizer or Themes pane. `type` decides the control:
 *   bool   — a chip that toggles
 *   range  — a slider, where `def` (the minimum) means "off"
 *   color  — a colour input (custom palette skin)
 *
 * Storage is one flat object under FEAT_KEY. Content scripts read it at start
 * and re-read on change, so flipping a switch applies without a reload.
 *
 * Defaults: the dice extras are additive options inside the picker, so they
 * start ON; the skins/page extras change what the user sees, so they start OFF
 * and "everything off" reproduces the 1.5.0 behaviour exactly.
 */
(() => {
  const KEY = 'ra_features_v1';

  const FEATURES = [
    /* ---------------------------------------------------------------- dice */
    {
      id: 'genreRoll', group: 'dice', type: 'bool', def: true,
      label: 'Genre rolls',
      note: 'Pick genres in settings and the dice stays inside them. The random card also offers “more like this”.'
    },
    {
      id: 'airingOnly', group: 'dice', type: 'bool', def: true,
      label: 'Airing only',
      note: 'A toggle in the picker settings: roll only titles that are still releasing.'
    },
    {
      id: 'hiddenGems', group: 'dice', type: 'bool', def: true,
      label: 'Hidden gems',
      note: 'A picker mode that prefers highly rated titles with low popularity — what the trending rail never shows.'
    },
    {
      id: 'runtimeBudget', group: 'dice', type: 'bool', def: true,
      label: 'Runtime budget',
      note: 'Filter by episode length (≤ 25 / 45 / 60 min) for a lunch break or a proper evening.'
    },
    {
      id: 'preferDub', group: 'dice', type: 'bool', def: true,
      label: 'Dub preference',
      note: 'Only roll titles with an English dub, and open the dub track.'
    },
    {
      id: 'banKeep', group: 'dice', type: 'bool', def: true,
      label: 'Keep / ban lists',
      note: '★ keeps a pick, ✕ bans it for good. The picker can roll only your keep list.'
    },
    {
      id: 'deepCut', group: 'dice', type: 'range', def: 0, min: 0, max: 100, step: 10,
      label: 'Popular ↔ deep cut',
      note: '0 rolls the mainstream; higher values weight the dice toward obscure, well-rated titles.'
    },
    {
      id: 'sharePick', group: 'dice', type: 'bool', def: true,
      label: 'Share a pick',
      note: 'A copy button on the random card: “Title (year, ★8.4) — link” to the clipboard.'
    },

    /* --------------------------------------------------------------- skins */
    {
      id: 'autoTheme', group: 'skins', type: 'bool', def: false,
      label: 'Seasonal auto theme',
      note: 'Switches the skin by date: October Halloween, December Christmas, April Sakura, August Matsuri, November Momiji. Off hands the look back to whatever theme you picked.'
    },
    {
      id: 'dim', group: 'skins', type: 'range', def: 0, min: 0, max: 60, step: 5,
      label: 'Night dim',
      note: 'Dims every skin for late-night browsing. The watch page is left alone so the picture keeps its brightness.'
    },
    {
      id: 'blurAdult', group: 'skins', type: 'bool', def: false,
      label: 'Blur 18+ covers',
      note: 'Adult covers stay blurred until you hover them. Ratings are fetched once per title and cached.'
    },
    {
      id: 'compactGrid', group: 'skins', type: 'bool', def: false,
      label: 'Compact grid',
      note: 'More posters per row on browsing pages.'
    },
    {
      id: 'customSkin', group: 'skins', type: 'bool', def: false,
      label: 'Custom palette skin',
      note: 'A generated skin from two colours: an accent and a page background. Pick it as a theme once enabled.'
    },
    {
      id: 'customAccent', group: 'skins', type: 'color', def: '#8dff2e',
      label: 'Palette accent',
      note: 'Buttons, badges, spinners and the logo accent of the generated skin.'
    },
    {
      id: 'customBg', group: 'skins', type: 'color', def: '#0b0d0b',
      label: 'Palette background',
      note: 'Page background of the generated skin.'
    }
  ];

  const GROUPS = [
    { id: 'dice', label: 'Dice & discovery', note: 'Added options in the random picker. All off behaves exactly like 1.5.0.' },
    { id: 'skins', label: 'Skins & page', note: 'Look-and-feel extras. All off leaves the site as the skin alone renders it.' }
  ];

  const byId = {};
  for (const f of FEATURES) byId[f.id] = f;

  function defaults() {
    const out = {};
    for (const f of FEATURES) out[f.id] = f.def;
    return out;
  }

  function normalize(value) {
    const out = defaults();
    if (!value || typeof value !== 'object') return out;
    for (const f of FEATURES) {
      if (!(f.id in value)) continue;
      const v = value[f.id];
      if (f.type === 'bool') out[f.id] = !!v;
      else if (f.type === 'range') {
        const n = Number(v);
        out[f.id] = Number.isFinite(n) ? Math.min(f.max, Math.max(f.min, n)) : f.def;
      } else if (f.type === 'color') {
        out[f.id] = typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : f.def;
      }
    }
    return out;
  }

  const hasStorage = () => {
    try { return !!(chrome && chrome.storage && chrome.storage.local); } catch { return false; }
  };

  function get() {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve(defaults()); return; }
      try {
        chrome.storage.local.get([KEY], (o) => resolve(normalize(o ? o[KEY] : null)));
      } catch { resolve(defaults()); }
    });
  }

  function set(patch) {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve(); return; }
      chrome.storage.local.get([KEY], (o) => {
        const next = normalize({ ...normalize(o ? o[KEY] : null), ...(patch || {}) });
        try { chrome.storage.local.set({ [KEY]: next }, resolve); } catch { resolve(); }
      });
    });
  }

  function watch(fn) {
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[KEY]) return;
        fn(normalize(changes[KEY].newValue));
      });
    } catch { /* no storage API (harness / preview) */ }
  }

  /** True when a range feature is above its minimum, or a bool/color is set. */
  function isOn(features, id) {
    const f = byId[id];
    if (!f) return false;
    const v = features ? features[id] : undefined;
    if (typeof v === 'undefined') return !!f.def && f.type === 'bool';
    if (f.type === 'bool') return !!v;
    if (f.type === 'range') return Number(v) > Number(f.min);
    return !!v;
  }

  window.__braFeatures = {
    KEY, FEATURES, GROUPS, defaults, normalize, get, set, watch, isOn, byId
  };
})();
