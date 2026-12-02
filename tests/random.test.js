/* Pick-logic tests for random.js — zero dependencies, no package.json.
 *
 *   node --test tests/
 *
 * random.js is a content script: it expects the page globals (window, document,
 * fetch, chrome.storage, sessionStorage) and lib/theme.js loaded before it, as
 * manifest.json orders them. This file builds a small vm context with those,
 * then loads the two real files in that order so the test runs the shipped
 * code, not a copy.
 *
 * Test hook: tests park `window.__raRandomTest = true` on the context before
 * random.js runs; random.js then replaces it with its internals. On a real
 * page the flag is absent, so the cost is one property read and nothing else.
 * Set RA_RANDOM_JS=<path> to run the same assertions against another build.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const RANDOM_JS = process.env.RA_RANDOM_JS || path.join(ROOT, 'random.js');
const THEME_JS = path.join(ROOT, 'lib', 'theme.js');

const SETTINGS = (over) => Object.assign({
  tv: true,
  movie: false,
  ova: false,
  ona: false,
  special: false,
  excludeAdult: true,
  avoidRecent: false,
  minScore: 0,
  openMode: 'card'
}, over || {});

const hosted = (id) => ({
  anime_id: id,
  title: { romaji: 'Title ' + id },
  format: 'TV',
  subbed: 12,
  dubbed: 0,
  average_score: 75
});

/* Just enough element for the overlay flow: no layout, no events, but the
 * properties random.js touches (style, innerHTML, appendChild, remove). */
function makeEl() {
  const el = {
    isConnected: true,
    innerHTML: '',
    className: '',
    id: '',
    dataset: {},
    textContent: '',
    children: [],
    style: {
      cssText: '',
      display: '',
      overflow: '',
      setProperty() {},
      removeProperty() {}
    },
    appendChild(child) { el.children.push(child); return child; },
    insertBefore(child) { el.children.push(child); return child; },
    removeChild() {},
    remove() { el.isConnected = false; },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    attachShadow() { return { children: [], appendChild(child) { this.children.push(child); } }; },
    querySelector() { return makeElStub(); },
    querySelectorAll() { return []; }
  };
  return el;
}

/* What querySelector hands back for .close / .poster img / a.btn.primary. */
function makeElStub() {
  return { isConnected: true, addEventListener() {}, remove() {}, focus() {} };
}

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
    _map: map
  };
}

function makeChrome(seed) {
  const local = new Map(Object.entries(seed || {}));
  return {
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          for (const k of [].concat(keys)) if (local.has(k)) out[k] = local.get(k);
          cb(out);
        },
        set(obj, cb) {
          for (const [k, v] of Object.entries(obj)) local.set(k, v);
          if (cb) cb();
        }
      },
      onChanged: { addListener() {} }
    },
    _local: local
  };
}

/* respond(url) -> { data } (200), { status } (error), { reject: true } (network)
 * or { wait, data } to pause inside the request (for mid-roll assertions). */
function loadRandom(respond, seedSettings) {
  const calls = [];
  const sessionStorage = makeStorage();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    sessionStorage,
    localStorage: makeStorage(),
    chrome: makeChrome(seedSettings),
    location: { href: 'https://reanime.cz/' },
    Element: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    document: {
      readyState: 'loading', /* keeps boot() waiting for a DOMContentLoaded we never fire */
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeEl(),
      documentElement: makeEl()
    },
    async fetch(url) {
      calls.push(String(url));
      const r = respond(String(url)) || {};
      if (r.reject) throw new Error('network down');
      if (r.wait) await r.wait;
      const status = r.status || 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => r.data
      };
    },
    __raRandomTest: true
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext('globalThis.window = globalThis;', ctx);
  /* manifest.json runs lib/theme.js before random.js in the same script. */
  vm.runInContext(fs.readFileSync(THEME_JS, 'utf8'), ctx, { filename: 'lib/theme.js' });
  vm.runInContext(fs.readFileSync(RANDOM_JS, 'utf8'), ctx, { filename: 'random.js' });

  const api = sandbox.__raRandomTest;
  assert.ok(api && typeof api.roll === 'function',
    'random.js did not install the test hook (missing window.__raRandomTest branch?)');
  return { api, calls, sessionStorage, ctx, chromeLocal: sandbox.chrome._local };
}

/* ------------------------------------------------- finding 1: fail closed */

test('a failed detail request rejects the pick (adult filter is on)', async () => {
  const { api } = loadRandom((url) => {
    if (url.includes('/anime/')) return { status: 500 };
    return { data: { total: 100, results: [hosted(1)] } };
  });

  assert.equal(await api.confirm({ anime_id: 1 }, { excludeAdult: true }), null);

  await assert.rejects(api.roll(SETTINGS()), /No playable TV/);
});

/* ------------------------------------------------- finding 1: is_adult */

test('is_adult is rejected while the filter is on, allowed when it is off', async () => {
  const { api } = loadRandom((url) => {
    if (url.includes('/anime/')) return { data: { can_watch: true, is_adult: true } };
    return { data: { total: 100, results: [hosted(1)] } };
  });

  assert.equal(await api.confirm({ anime_id: 1 }, { excludeAdult: true }), null);
  const allowed = await api.confirm({ anime_id: 1 }, { excludeAdult: false });
  assert.ok(allowed, 'filter off must still allow an adult title');

  await assert.rejects(api.roll(SETTINGS({ excludeAdult: true })), /No playable TV/);
});

/* -------------------------------------------- finding 2: totals caching */

test('a failed totals request is not cached as 0', async () => {
  const { api, calls, sessionStorage } = loadRandom((url) => {
    if (url.includes('format=MOVIE')) return { status: 500 };
    return { data: { total: 4700 } };
  });

  const first = await api.getTotals(['TV', 'MOVIE']);
  assert.equal(first.TV, 4700);
  assert.equal(typeof first.MOVIE, 'undefined', 'a failed format must stay unset, not 0');
  assert.equal(sessionStorage.getItem(api.TOTALS_KEY), null,
    'a partial totals answer must not be cached');

  const before = calls.length;
  const second = await api.getTotals(['TV', 'MOVIE']);
  assert.equal(second.TV, 4700);
  assert.ok(calls.slice(before).some((u) => u.includes('format=MOVIE')),
    'the failed format must be asked again on the next roll');
});

test('a complete totals answer is cached and reused', async () => {
  const { api, calls, sessionStorage } = loadRandom(() => ({ data: { total: 42 } }));

  const first = await api.getTotals(['TV', 'MOVIE']);
  assert.deepEqual({ ...first }, { TV: 42, MOVIE: 42 });
  assert.ok(sessionStorage.getItem(api.TOTALS_KEY), 'a complete answer is cached');

  const before = calls.length;
  const second = await api.getTotals(['TV', 'MOVIE']);
  assert.deepEqual({ ...second }, { TV: 42, MOVIE: 42 });
  assert.equal(calls.length, before, 'a fresh complete cache makes no requests');
});

test('a format with no total is left out of the weighting for that roll', () => {
  const { api, ctx } = loadRandom(() => ({ data: { total: 1 } }));
  /* The worst case for the old code: the dice land at the top of the range,
   * where a format weighted 1 still wins. */
  vm.runInContext('Math.random = () => 0.999999;', ctx);
  assert.equal(api.weightedFormat(['TV', 'MOVIE'], { TV: 5000 }), 'TV');
});

/* --------------------------------------- finding 3: high-rating offsets */

test('the high-rating pool walks offsets 0,100,200,... with no gaps', async () => {
  const { api, calls } = loadRandom(() => ({ data: { total: 5000, results: [] } }));

  await assert.rejects(api.roll(SETTINGS({ minScore: 85 })), /No playable TV/);

  const offsets = calls.filter((u) => u.includes('limit=100'))
    .map((u) => Number(/offset=(\d+)/.exec(u)[1]));
  assert.deepEqual(offsets, Array.from({ length: 31 }, (_, i) => i * 100));
});

/* ------------------------------------- finding 10: close while rolling */

test('closing the overlay mid-roll does not re-open it with the result', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  const { api, chromeLocal } = loadRandom((url) => {
    if (url.includes('/anime/')) return { wait: gate, data: { can_watch: true, is_adult: false } };
    return { data: { total: 100, results: [hosted(1)] } };
  }, { settings: SETTINGS() });

  const rolling = api.triggerRoll();
  const tick = () => new Promise((r) => setTimeout(r, 0));
  await tick(); /* overlay is open and the detail request is hanging */

  api.closeOverlay(); /* what Esc / the close button does */
  release();
  await rolling;

  assert.equal(chromeLocal.get('history'), undefined,
    'an unseen pick must not be written to history');
  assert.equal(chromeLocal.get('recent'), undefined,
    'an unseen pick must not count as recent');
});

test('card html escapes cover, year, status and format', () => {
  const { api } = loadRandom(() => ({ data: {} }));

  const html = api.cardHTML({
    id: '1',
    title: 'Show',
    cover: 'https://cdn.example/a"onerror="alert(1).jpg',
    format: 'TV" onload="x',
    year: '2024"',
    status: '<b>Ongoing</b>',
    score: 8.1,
    genres: ['Action'],
    episodes: 12,
    subbed: 12,
    dubbed: 0,
    desc: '',
    ep: 12,
    lang: 'sub'
  }, null);

  assert.ok(html.includes('a&quot;onerror=&quot;alert(1).jpg'), 'cover is escaped');
  assert.ok(!html.includes('"onerror="'), 'no raw quote from the cover survives');
  assert.ok(html.includes('2024&quot;'), 'year is escaped');
  assert.ok(html.includes('&lt;b&gt;Ongoing&lt;/b&gt;'), 'status is escaped');
  assert.ok(html.includes('TV&quot; onload=&quot;x'), 'format is escaped');
});
