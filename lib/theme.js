/* Better Re:ANIME — shared theme registry
 *
 * One table that every surface reads: the site skin (themes/apply.js), the
 * injected random card (random.js), the header buttons (random.css) and the
 * settings sheet. Adding a theme is a single entry here plus a themes/<id>.css file.
 *
 * `group` decides which list the settings sheet shows it in:
 *   official   — the skins reanime.cz itself ships, plus Halloween.
 *   unofficial — written by this extension; the site has never had them.
 *
 * Halloween sits in `official` by request; the skin is this repository's own
 * artwork, not the site's — THIRD-PARTY.md has the provenance.
 *
 * Two stored keys: `theme` (which skin) and `animations` ('on' or 'off').
 * Animations are a straight switch: the skins never ask the OS what it prefers,
 * so the same setting looks identical on every machine and "off" always means
 * the particle layers are gone, never a Windows switch nobody remembers
 * flipping.
 */

(() => {
  if (window.__bra) return;

  const THEMES = {
    default: {
      id: 'default',
      group: 'official',
      label: 'Site default',
      note: 'Whatever reanime.cz itself is wearing. Nothing is injected.',
      acc: 'oklch(76.8% .233 130.85)',
      accAlt: '#c8ff3d',
      accInk: '#04140a',
      accSoft: 'oklch(76.8% .233 130.85 / .16)',
      bg: '#0b0d0b',
      panel: '#141614',
      row: '#101410',
      rowHi: '#161b16',
      glowA: 'oklch(76.8% .233 130.85 / .10)',
      glowB: 'oklch(76.8% .233 130.85 / .05)',
      swatch: 'linear-gradient(135deg, #131a10, #7bd12a)'
    },
    xmas: {
      id: 'xmas',
      group: 'official',
      label: 'Christmas (Frost)',
      note: "The site's own winter skin: icy chrome, snow caps, falling snow.",
      acc: 'oklch(.76 .14 236)',
      accAlt: '#e6f2ff',
      accInk: '#04233f',
      accSoft: 'oklch(.76 .14 236 / .18)',
      bg: '#061019',
      panel: '#0c1a26',
      row: '#0a1621',
      rowHi: '#102232',
      glowA: 'oklch(.76 .14 236 / .12)',
      glowB: 'oklch(.64 .215 23 / .10)',
      swatch: 'linear-gradient(135deg, #0b2030, #8ed1f8 58%, #c8402f)'
    },
    halloween: {
      id: 'halloween',
      group: 'official',
      label: 'Halloween',
      note: 'Pumpkin and plum, cobwebbed posters, falling bats.',
      acc: 'oklch(.76 .17 58)',
      accAlt: '#c084fc',
      accInk: '#1c0d02',
      accSoft: 'oklch(.76 .17 58 / .18)',
      bg: '#0c070d',
      panel: '#171018',
      row: '#120d15',
      rowHi: '#1c1322',
      glowA: 'oklch(.76 .17 58 / .12)',
      glowB: 'oklch(.55 .2 305 / .14)',
      swatch: 'linear-gradient(135deg, #1a0d22, #f0862a 58%, #8a2be2)'
    },
    sakura: {
      id: 'sakura',
      group: 'unofficial',
      label: 'Sakura',
      note: 'Blossom pink, petals drifting over the grid, blossom corners.',
      acc: 'oklch(.80 .13 352)',
      accAlt: '#ffe6f0',
      accInk: '#2b0714',
      accSoft: 'oklch(.80 .13 352 / .18)',
      bg: '#120a10',
      panel: '#1a1017',
      row: '#150c12',
      rowHi: '#22121d',
      glowA: 'oklch(.80 .13 352 / .12)',
      glowB: 'oklch(.72 .16 340 / .06)',
      swatch: 'linear-gradient(135deg, #1a0d14, #f7a8c8 58%, #c2416d)'
    },
    matsuri: {
      id: 'matsuri',
      group: 'unofficial',
      label: 'Summer Matsuri',
      note: 'Indigo night, paper-lantern buttons, fireflies rising.',
      acc: 'oklch(.82 .13 78)',
      accAlt: '#ffe4b5',
      accInk: '#26130a',
      accSoft: 'oklch(.82 .13 78 / .16)',
      bg: '#080f1c',
      panel: '#0f1a2e',
      row: '#0b1526',
      rowHi: '#16233c',
      glowA: 'oklch(.82 .13 78 / .10)',
      glowB: 'oklch(.55 .14 285 / .10)',
      swatch: 'linear-gradient(150deg, #070e1c 0%, #1b2a4a 32%, #ffc46b 64%, #e2483c 100%)'
    },
    momiji: {
      id: 'momiji',
      group: 'unofficial',
      label: 'Momiji',
      note: 'Maple dusk: rust and amber, leaves across the poster grid.',
      acc: 'oklch(.74 .17 38)',
      accAlt: '#ffd9b0',
      accInk: '#24100a',
      accSoft: 'oklch(.74 .17 38 / .18)',
      bg: '#120b08',
      panel: '#1b120d',
      row: '#160f0a',
      rowHi: '#241811',
      glowA: 'oklch(.74 .17 38 / .12)',
      glowB: 'oklch(.45 .14 25 / .08)',
      swatch: 'linear-gradient(150deg, #170c07 0%, #8a2410 38%, #f2793f 74%, #ffb066 100%)'
    },
    hatsumode: {
      id: 'hatsumode',
      group: 'unofficial',
      label: 'Hatsumode',
      note: 'New Year lacquer red and gold, gold flecks, seigaiha waves.',
      acc: 'oklch(.66 .19 27)',
      accAlt: '#f5c96a',
      accInk: '#1b0603',
      accSoft: 'oklch(.66 .19 27 / .18)',
      bg: '#140808',
      panel: '#1d0d0b',
      row: '#180a09',
      rowHi: '#2a1210',
      glowA: 'oklch(.66 .19 27 / .12)',
      glowB: 'oklch(.82 .13 82 / .08)',
      swatch: 'linear-gradient(135deg, #1a0705, #d93a2b 52%, #f5c96a)'
    },
    cyberpunk: {
      id: 'cyberpunk',
      group: 'unofficial',
      label: 'Neon District',
      note: 'Cyan and magenta, scanlines, a grid horizon under the fold.',
      acc: 'oklch(.86 .16 195)',
      accAlt: '#ff2ea6',
      accInk: '#04121a',
      accSoft: 'oklch(.86 .16 195 / .16)',
      bg: '#06070d',
      panel: '#0c1020',
      row: '#090c18',
      rowHi: '#101733',
      glowA: 'oklch(.86 .16 195 / .14)',
      glowB: 'oklch(.66 .26 342 / .12)',
      swatch: 'linear-gradient(135deg, #06080f, #34e8ff 30%, #ff2ea6)'
    },
    manga: {
      id: 'manga',
      group: 'unofficial',
      label: 'Ink & Halftone',
      note: 'Monochrome panels, printed dots, one red stamp.',
      acc: '#f2f2f2',
      accAlt: 'oklch(.60 .21 26)',
      accInk: '#111214',
      accSoft: 'rgb(242 242 242 / .14)',
      bg: '#0b0b0c',
      panel: '#131316',
      row: '#0f0f11',
      rowHi: '#1a1a1e',
      glowA: 'rgb(255 255 255 / .05)',
      glowB: 'oklch(.60 .21 26 / .06)',
      swatch: 'linear-gradient(135deg, #0d0d0f, #f2f2f2 62%, #e02b2b)'
    },
    ghibli: {
      id: 'ghibli',
      group: 'unofficial',
      label: 'Pastoral Dusk',
      note: 'Sage and cream, slow clouds, a soot sprite or two.',
      acc: 'oklch(.80 .08 148)',
      accAlt: '#f3e6c8',
      accInk: '#101a0e',
      accSoft: 'oklch(.80 .08 148 / .16)',
      bg: '#101310',
      panel: '#171b16',
      row: '#131711',
      rowHi: '#1d2319',
      glowA: 'oklch(.80 .08 148 / .10)',
      glowB: 'oklch(.86 .06 92 / .05)',
      swatch: 'linear-gradient(135deg, #101510, #a8c79a 56%, #f3e6c8)'
    },

    /* Generated at runtime from the two colours in the Extras tab
     * (themes/apply.js writes the palette, chrome and scrollbar rules). The
     * tokens here are the defaults the settings sheet paints with, and the
     * "off" state of the feature. */
    custom: {
      id: 'custom',
      group: 'unofficial',
      label: 'Palette',
      note: 'The site’s own design in your two colours.',
      acc: '#8dff2e',
      accAlt: '#d8ffa0',
      accInk: '#05100a',
      accSoft: 'rgb(141 255 46 / .16)',
      bg: '#0b0d0b',
      panel: '#141614',
      row: '#121412',
      rowHi: '#1b1e1b',
      glowA: 'rgb(141 255 46 / .10)',
      glowB: 'rgb(141 255 46 / .04)',
      swatch: 'linear-gradient(135deg, #0b0d0b, #8dff2e)'
    }
  };

  const ORDER = [
    'default', 'xmas',
    'halloween', 'sakura', 'matsuri', 'momiji', 'hatsumode', 'cyberpunk', 'manga', 'ghibli', 'custom'
  ];

  const GROUPS = [
    {
      id: 'official',
      label: 'Official reanime.cz',
      note: 'Skins the site itself ships, plus Halloween — THIRD-PARTY.md says where that one came from.'
    },
    {
      id: 'unofficial',
      label: 'Unofficial',
      note: 'Written by this extension. The site has never shipped these.'
    }
  ];

  const KEY = 'theme';
  const ANIM_KEY = 'animations';

  /* Picker settings. The settings sheet's Randomizer pane and the content script's roll()
   * both read this table, so a new key is one edit, not two that can drift.
   * The whole object is stored under `settings`. */
  const DEFAULTS = {
    tv: true,
    movie: true,
    ova: false,
    ona: false,
    special: false,
    excludeAdult: true,
    avoidRecent: true,
    minScore: 0,
    openMode: 'card',
    /* 1.6.0 picker options. Genres is the list of AniList genre names to roll
     * inside; maxMinutes is an episode-length ceiling (0 = any). */
    genres: [],
    airingOnly: false,
    preferDub: false,
    hiddenGems: false,
    keepOnly: false,
    maxMinutes: 0,
    /* 1.7.1: the language a Latest Episodes card is queued in. Those cards
     * carry no `lang` at all, so the queue needs an explicit choice. */
    latestLang: 'sub'
  };

  /* The genres the site's catalogue is tagged with. The search API takes one
   * `genre=` at a time, which is why the picker fetches per genre. */
  const GENRES = [
    'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror',
    'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance',
    'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'
  ];

  /* [settings key, API `format` value, label]. The API wants the upper
   * case code; settings shows prose. */
  const FORMATS = [
    ['tv', 'TV', 'TV'],
    ['movie', 'MOVIE', 'Movies'],
    ['ova', 'OVA', 'OVA'],
    ['ona', 'ONA', 'ONA'],
    ['special', 'SPECIAL', 'Specials']
  ];

  const hasStorage = () => {
    try { return !!(chrome && chrome.storage && chrome.storage.local); } catch { return false; }
  };

  function get() {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve('default'); return; }
      try {
        chrome.storage.local.get([KEY], (o) => resolve(normalize(o && o[KEY])));
      } catch { resolve('default'); }
    });
  }

  function set(value) {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve(); return; }
      try { chrome.storage.local.set({ [KEY]: normalize(value) }, resolve); } catch { resolve(); }
    });
  }

  function normalize(id) {
    return THEMES[id] ? id : 'default';
  }

  function watch(fn) {
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[KEY]) return;
        fn(normalize(changes[KEY].newValue));
      });
    } catch { /* no storage API (preview page) */ }
  }

  /* Animations are the extension's own switch, not the OS's. Browsers read
   * Windows' "Animation effects" setting for prefers-reduced-motion, and with
   * it off every particle layer and every hover transition died — which reads
   * as a broken skin, not as a preference. 'on' is the default so a fresh
   * install looks the way the skins were designed; the CSS keys off
   * data-bra-anim="on"/"off" and never asks the media query. Anything stored
   * under the old key ('auto' or 'on') normalises to 'on'. */
  function normalizeAnim(value) {
    return value === 'off' ? 'off' : 'on';
  }

  /* Latest Episodes language. The site has exactly two tracks, so a stored
   * junk value ('DUB ', 'multi', a missing key) must not reach the queue as
   * a third state — anything that is not an exact 'dub' is 'sub'. */
  function normalizeLatestLang(value) {
    return value === 'dub' ? 'dub' : 'sub';
  }

  function getAnim() {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve('on'); return; }
      try {
        chrome.storage.local.get([ANIM_KEY], (o) => resolve(normalizeAnim(o && o[ANIM_KEY])));
      } catch { resolve('on'); }
    });
  }

  function setAnim(value) {
    return new Promise((resolve) => {
      if (!hasStorage()) { resolve(); return; }
      try { chrome.storage.local.set({ [ANIM_KEY]: normalizeAnim(value) }, resolve); } catch { resolve(); }
    });
  }

  function watchAnim(fn) {
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[ANIM_KEY]) return;
        fn(normalizeAnim(changes[ANIM_KEY].newValue));
      });
    } catch { /* no storage API (preview page) */ }
  }

  function tokens(id) {
    return THEMES[normalize(id)];
  }

  /** Theme ids in one group, in picker order. */
  function inGroup(group) {
    return ORDER.filter((id) => THEMES[id].group === group);
  }

  /** CSS custom properties for an element that hosts themed markup. */
  function vars(id) {
    const t = tokens(id);
    return {
      '--bra-acc': t.acc,
      '--bra-acc-alt': t.accAlt,
      '--bra-acc-ink': t.accInk,
      '--bra-acc-soft': t.accSoft,
      '--bra-bg': t.bg,
      '--bra-panel': t.panel,
      '--bra-row': t.row,
      '--bra-row-hi': t.rowHi,
      '--bra-glow-a': t.glowA,
      '--bra-glow-b': t.glowB
    };
  }

  window.__bra = {
    KEY, ANIM_KEY, DEFAULTS, FORMATS, GENRES, THEMES, ORDER, GROUPS,
    tokens, vars, get, set, watch, normalize, inGroup,
    getAnim, setAnim, watchAnim, normalizeAnim, normalizeLatestLang
  };
})();
