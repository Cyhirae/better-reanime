/* Model tests for queue.js — zero dependencies, no package.json.
 *
 *   node --test tests/
 *
 * queue.js is a content script: it wants window, document, chrome.storage,
 * sessionStorage, location and an on-demand fetch. This file builds a small vm
 * context with stand-ins for exactly what it touches during boot, then loads
 * the shipped file so the tests exercise the real model code.
 *
 * Test hook: the context parks `window.__raQueueTest = true` before the script
 * runs; queue.js then replaces it with its internals. On a real page the flag
 * is absent.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const QUEUE_JS = process.env.RA_QUEUE_JS || path.join(ROOT, 'queue.js');
const THEME_JS = path.join(ROOT, 'lib', 'theme.js');

function el() {
  const node = {
    isConnected: true,
    id: '',
    className: '',
    innerHTML: '',
    textContent: '',
    dataset: {},
    style: { cssText: '', setProperty() {}, removeProperty() {} },
    children: [],
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    appendChild(child) { node.children.push(child); return child; },
    insertBefore(child) { node.children.push(child); return child; },
    append() {},
    remove() { node.isConnected = false; },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    hasAttribute() { return false; },
    toggleAttribute() {},
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    getBoundingClientRect() { return { width: 200, height: 300 }; }
  };
  return node;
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

function loadQueue(seedQueue, respond) {
  const sandbox = {
    console,
    setTimeout: (fn) => { /* the boot timers never need to run in a unit test */ return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    sessionStorage: makeStorage(),
    localStorage: makeStorage(),
    chrome: makeChrome(seedQueue ? { ra_queue_v1: seedQueue } : {}),
    location: { href: 'https://reanime.cz/', pathname: '/', search: '', assign() {}, hostname: 'reanime.cz' },
    Element: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: async (url) => {
      const r = respond ? respond(String(url)) : null;
      if (!r) return { ok: false, status: 404, json: async () => ({}) };
      if (r.reject) throw new Error('network down');
      const status = r.status || 200;
      return { ok: status >= 200 && status < 300, status, json: async () => r.data };
    },
    requestAnimationFrame: (fn) => fn(),
    URLSearchParams,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ position: 'relative' }),
    document: {
      readyState: 'complete',
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => el(),
      documentElement: el()
    },
    __raQueueTest: true
  };

  const ctx = vm.createContext(sandbox);
  /* queue.js bails out of a subframe; in the vm `window.top` has to exist */
  vm.runInContext('globalThis.window = globalThis; globalThis.top = globalThis;', ctx);
  vm.runInContext(fs.readFileSync(THEME_JS, 'utf8'), ctx, { filename: 'lib/theme.js' });
  vm.runInContext(fs.readFileSync(QUEUE_JS, 'utf8'), ctx, { filename: 'queue.js' });

  const api = sandbox.__raQueueTest;
  assert.ok(api && typeof api.normalize === 'function',
    'queue.js did not install the test hook (missing window.__raQueueTest branch?)');
  return { api, sandbox, ctx };
}

const item = (over) => Object.assign({ id: 'one', ep: 1, lang: 'sub', title: 'One' }, over || {});

/* ------------------------------------------------------------- cleaning */

test('a malformed item is dropped, a valid one is normalised', () => {
  const { api } = loadQueue();
  assert.equal(api.cleanItem(null), null);
  assert.equal(api.cleanItem({ id: '', ep: 1 }), null);
  assert.equal(api.cleanItem({ id: 'x', ep: 0 }), null);

  const clean = api.cleanItem({ id: 'x', ep: '3', lang: 'DUB', score: '8.4', duration: '24' });
  assert.equal(clean.ep, 3);
  assert.equal(clean.lang, 'sub', 'only "dub" is a dub');
  assert.equal(clean.score, 8.4);
  assert.equal(clean.duration, 24);
});

test('the same episode in both languages is two entries', () => {
  const { api } = loadQueue();
  assert.notEqual(api.keyOf({ id: 'x', ep: 1, lang: 'sub' }), api.keyOf({ id: 'x', ep: 1, lang: 'dub' }));
});

test('normalize dedupes, caps and clamps the cursor', () => {
  const { api } = loadQueue();
  const state = api.normalize({
    items: [item(), item(), item({ ep: 2 })],
    running: true,
    cursor: 99
  });
  assert.equal(state.items.length, 2, 'the duplicate identity is dropped');
  assert.equal(state.cursor, 1, 'cursor is clamped to the last item');
  assert.equal(state.running, true);

  const empty = api.normalize({ items: [], running: true, cursor: 5 });
  assert.equal(empty.running, false, 'an empty queue cannot be running');
  assert.equal(empty.cursor, 0);
});

test('adding skips identities already queued and reports both counts', () => {
  const { api } = loadQueue();
  const items = [];
  const first = api.addTo(items, [item(), item({ ep: 2 }), item()]);
  assert.deepEqual(first, { added: 2, dup: 1 });
  const second = api.addTo(items, [item({ ep: 2 }), item({ ep: 3, lang: 'dub' })]);
  assert.deepEqual(second, { added: 1, dup: 1 });
  assert.equal(items.length, 3);
});

test('the queue is capped', () => {
  const { api } = loadQueue();
  const many = Array.from({ length: api.MAX_ITEMS + 5 }, (_, i) => item({ id: 'a' + i }));
  const items = [];
  const res = api.addTo(items, many);
  assert.equal(items.length, api.MAX_ITEMS);
  assert.equal(res.added, api.MAX_ITEMS);
});

test('nextIndex walks the list and stops at both ends', () => {
  const { api } = loadQueue();
  const items = [item(), item({ ep: 2 }), item({ ep: 3 })];
  assert.equal(api.nextIndex(items, 0, 1), 1);
  assert.equal(api.nextIndex(items, 2, 1), -1);
  assert.equal(api.nextIndex(items, 0, -1), -1);
  assert.equal(api.nextIndex([], 0, 1), -1);
});

/* ----------------------------------------------------------------- urls */

test('an item becomes the watch URL the site itself uses', () => {
  const { api } = loadQueue();
  assert.equal(api.watchTarget({ id: 'frieren', ep: 4, lang: 'sub' }), '/watch/frieren?ep=4&lang=sub');
  assert.equal(api.watchTarget({ id: 'a b', ep: 1, lang: 'dub' }), '/watch/a%20b?ep=1&lang=dub');
  assert.equal(api.watchTarget({ id: 'x', ep: 1 }), '/watch/x?ep=1');
});

test('parseWatch reads the episode, the language and ignores other pages', () => {
  const { api, sandbox } = loadQueue();

  sandbox.location.pathname = '/watch/frieren-beyond-journey-s-end-yw2a3j';
  sandbox.location.search = '?ep=7&lang=dub';
  assert.deepEqual(api.parseWatch(), { id: 'frieren-beyond-journey-s-end-yw2a3j', ep: 7, lang: 'dub' });

  sandbox.location.search = '?ep=2';
  assert.deepEqual(api.parseWatch(), { id: 'frieren-beyond-journey-s-end-yw2a3j', ep: 2, lang: '' });

  sandbox.location.pathname = '/home';
  assert.equal(api.parseWatch(), null);

  sandbox.location.pathname = '/watch/x';
  sandbox.location.search = '';
  assert.deepEqual(api.parseWatch(), { id: 'x', ep: 1, lang: '' });
});

/* -------------------------------------------------- /watch/ card hrefs */

test('a Latest Episodes card href becomes one queue item', () => {
  const { api } = loadQueue();
  assert.deepEqual(api.watchFromHref('/watch/frieren?ep=12&lang=dub'),
    { id: 'frieren', ep: 12, latest: false, lang: 'dub' });
  assert.deepEqual(api.watchFromHref('https://reanime.cz/watch/one-piece-x1?ep=1086'),
    { id: 'one-piece-x1', ep: 1086, latest: false, lang: 'sub' });
  assert.deepEqual(api.watchFromHref('/watch/a%20b?ep=3&lang=sub'),
    { id: 'a b', ep: 3, latest: false, lang: 'sub' });

  /* Latest Episodes rail and bare watch links: the episode is not in the URL */
  assert.deepEqual(api.watchFromHref('/watch/with-vengeance-sincerely-your-broken-saintess-season-2-hy9m27?ep=latest'),
    { id: 'with-vengeance-sincerely-your-broken-saintess-season-2-hy9m27', ep: null, latest: true, lang: 'sub' });
  assert.deepEqual(api.watchFromHref('/watch/x'), { id: 'x', ep: null, latest: true, lang: 'sub' },
    'a bare watch link means "wherever the show is now", never episode 1');

  assert.equal(api.watchFromHref('/anime/frieren'), null);
  assert.equal(api.watchFromHref(''), null);
});

/* ------------------------------------------- latest episode language */

test('a latest add is sub unless settings say dub — junk never wins', () => {
  const { api, sandbox } = loadQueue();

  assert.equal(api.pickLatestLang(), 'sub', 'nothing stored means sub');
  assert.equal(api.pickLatestLang(null), 'sub');
  assert.equal(api.pickLatestLang({}), 'sub');
  assert.equal(api.pickLatestLang({ latestLang: 'sub' }), 'sub');

  assert.equal(api.pickLatestLang({ latestLang: 'dub' }), 'dub', 'only an exact dub is a dub');
  assert.equal(api.pickLatestLang({ latestLang: 'DUB ' }), 'sub', 'a near-miss is not a dub');
  assert.equal(api.pickLatestLang({ latestLang: 'multi' }), 'sub');
  assert.equal(api.pickLatestLang({ latestLang: true }), 'sub');

  /* lib/theme.js stores the same two values: the default and the coercion */
  const BRA = sandbox.__bra;
  assert.equal(BRA.DEFAULTS.latestLang, 'sub');
  assert.equal(BRA.normalizeLatestLang('dub'), 'dub');
  assert.equal(BRA.normalizeLatestLang('DUB '), 'sub');
  assert.equal(BRA.normalizeLatestLang(undefined), 'sub');
});

/* ------------------------------------------------ latest episode resolution */

test('the latest-aired rail gives the episode number a ?ep=latest link means', async () => {
  const { api, sandbox } = loadQueue(null, (url) => {
    if (url.includes('/home/latest-aired')) {
      return { data: { data: [
        { anime_id: 'welsh-shedar', title: { romaji: 'Aoki Denshou' }, duration: '23m',
          cover_image: { large: 'https://img/cover.jpg' },
          episode: { episode_number: 7 } },
        { anime_id: 'no-episode', title: {}, episode: {} }
      ] } };
    }
    return { status: 404 };
  });

  const hit = await api.resolveLatestEpisode('welsh-shedar');
  assert.equal(hit.ep, 7, 'the number the rail advertises, not 1');
  assert.equal(hit.meta.duration, 23);

  const first = sandbox.fetch;
  let railCalls = 0;
  sandbox.fetch = async (url, ...rest) => {
    if (String(url).includes('/home/latest-aired')) railCalls += 1;
    return first(url, ...rest);
  };
  await api.resolveLatestEpisode('welsh-shedar');
  assert.equal(railCalls, 0, 'the rail is cached for a minute');
});

test('the picker language decides the episode: sub 24, dub 22', async () => {
  const { api } = loadQueue(null, (url) => {
    if (url.includes('/episodes')) {
      return { data: { data: [
        { episode_number: 24, subbed: true, dubbed: false, playable: true },
        { episode_number: 23, subbed: false, dubbed: false, playable: true },
        { episode_number: 22, subbed: true, dubbed: true, playable: true },
        { episode_number: 12, subbed: true, dubbed: true, playable: false }
      ], total: 4 } };
    }
    if (url.includes('/home/latest-aired')) {
      return { data: { data: [{ anime_id: 'exiled', episode: { episode_number: 22 } }] } };
    }
    return { status: 404 };
  });

  assert.deepEqual(await api.resolveLatestEpisode('exiled', 'sub'), { ep: 24, meta: null },
    'the sub track is at 24 even though the rail says 22');
  assert.equal((await api.resolveLatestEpisode('exiled', 'dub')).ep, 22);
});

test('a title missing from the rail falls back to its own detail', async () => {
  const { api } = loadQueue(null, (url) => {
    if (url.includes('/home/latest-aired')) return { data: { data: [] } };
    if (url.includes('/api/v1/anime/older-show')) return { data: { last_episode: 24 } };
    return { status: 404 };
  });

  const hit = await api.resolveLatestEpisode('older-show');
  assert.equal(hit.ep, 24);
  assert.equal(hit.meta, null);
});

test('an unresolvable latest episode is reported, never guessed as 1', async () => {
  const { api } = loadQueue(null, () => ({ status: 500 }));
  assert.equal(await api.resolveLatestEpisode('nothing-known'), null);
});

test('when the episode list is gone the detail counts decide', async () => {
  const { api } = loadQueue(null, (url) => {
    if (url.includes('/episodes')) return { status: 404 };
    if (url.includes('/api/v1/anime/counts-show')) {
      return { data: { subbed: 24, dubbed: 22, last_episode: 22 } };
    }
    return { status: 404 };
  });

  assert.equal((await api.resolveLatestEpisode('counts-show', 'sub')).ep, 24, 'sub means the subbed count');
  assert.equal((await api.resolveLatestEpisode('counts-show', 'dub')).ep, 22, 'dub never reads last_episode');
});

test('with no list and no counts the latest-aired rail may answer', async () => {
  const { api } = loadQueue(null, (url) => {
    if (url.includes('/home/latest-aired')) {
      return { data: { data: [
        { anime_id: 'rail-only', title: { romaji: 'Rail Only' }, duration: '24m',
          cover_image: { large: 'https://img/r.jpg' }, episode: { episode_number: 18 } }
      ] } };
    }
    return { status: 404 };
  });

  const hit = await api.resolveLatestEpisode('rail-only', 'dub');
  assert.equal(hit.ep, 18);
  assert.equal(hit.meta.duration, 24, 'rail metadata rides along');
});

test('nothing known anywhere stays null', async () => {
  const { api } = loadQueue(null, () => ({ reject: true }));
  assert.equal(await api.resolveLatestEpisode('offline', 'sub'), null);
  assert.equal(await api.resolveLatestEpisode('offline', 'dub'), null);
});

test('a paged episode list is walked by offset until total is reached', async () => {
  const rows = [
    { episode_number: 1, subbed: true, dubbed: true },
    { episode_number: 2, subbed: true, dubbed: true },
    { episode_number: 3, subbed: true, dubbed: false }
  ];
  const urls = [];
  const { api } = loadQueue(null, (url) => {
    if (!url.includes('/episodes')) return { status: 404 };
    urls.push(url);
    const offset = Number(new URL('https://reanime.cz' + url).searchParams.get('offset')) || 0;
    /* the server caps the page at one row whatever limit is asked for */
    return { data: { data: rows.slice(offset, offset + 1), total: 3 } };
  });

  const map = await api.loadEpisodeLangs('paged-show');
  assert.equal(urls.length, 3, 'three offsets, one per page');
  assert.deepEqual(urls.map((u) => new URL('https://reanime.cz' + u).searchParams.get('offset')), ['0', '1', '2']);
  assert.ok(urls[0].includes('limit=2000'), 'the whole show is asked for first');
  assert.deepEqual([...map.keys()].sort((a, b) => a - b), [1, 2, 3]);
  assert.equal(map.get(3).sub, true);
  assert.equal(map.get(3).dub, false);

  assert.equal((await api.resolveLatestEpisode('paged-show', 'sub')).ep, 3);
  assert.equal((await api.resolveLatestEpisode('paged-show', 'dub')).ep, 2);
});

test('near-miss languages behave as sub', async () => {
  const { api } = loadQueue(null, (url) => {
    if (url.includes('/episodes')) {
      return { data: { data: [
        { episode_number: 24, subbed: true, dubbed: false, playable: true },
        { episode_number: 22, subbed: true, dubbed: true, playable: true }
      ], total: 2 } };
    }
    return { status: 404 };
  });

  assert.equal((await api.resolveLatestEpisode('exiled', 'DUB')).ep, 24, 'case matters');
  assert.equal((await api.resolveLatestEpisode('exiled', 'multi')).ep, 24);
  assert.equal((await api.resolveLatestEpisode('exiled')).ep, 24, 'no lang is sub');
});

test('title keys ignore case, punctuation and spacing', () => {
  const { api } = loadQueue();
  assert.equal(api.titleKey('Frieren: Beyond Journey’s End'), 'frieren beyond journey s end');
  assert.equal(api.titleKey('  FRIEREN:  beyond journey\u2019s end '), api.titleKey('Frieren: Beyond Journey’s End'));
  assert.equal(api.titleKey('Pokémon'), api.titleKey('pokemon'), 'accents are folded');
  assert.equal(api.titleKey(null), '');
});
