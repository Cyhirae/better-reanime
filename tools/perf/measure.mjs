#!/usr/bin/env node
/* Better Re:ANIME — page-load measurement rig
 *
 * Loads an unpacked extension in a fresh Chromium profile, sets the stored theme
 * through the extension's own settings page, opens the site, and reports what the
 * page actually cost: style recalculation, task time, the worst single task,
 * when the card grid filled in, and how many frames stalled while it did.
 *
 *   node tools/perf/measure.mjs --ext . --theme sakura --reps 2
 *   node tools/perf/measure.mjs --ext <dir> --theme default --json out.json
 *
 * One JSON row per repetition, a median row last. No dependencies: node 22+
 * (global WebSocket) and Edge or Chrome on Windows.
 */
'use strict';

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const EXT = path.resolve(arg('ext', '.'));
const THEME = arg('theme', 'sakura');
const REPS = Number(arg('reps', '2'));
const URL_ = arg('url', 'https://reanime.cz/home');
const SETTLE_MS = Number(arg('settle', '9000'));
const OUT = arg('json', '');
const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];

const browserPath = arg('browser', '') || BROWSERS.find((p) => fs.existsSync(p));
if (!browserPath) {
  console.error('no Chromium found; pass --browser <exe>');
  process.exit(2);
}
if (!fs.existsSync(path.join(EXT, 'manifest.json'))) {
  console.error(`no manifest.json in ${EXT}`);
  process.exit(2);
}

/* Observers go in before the page's own scripts, so nothing is missed. */
const INIT = `(() => {
  if (window.__perf) return;
  const m = window.__perf = { long: [], lcp: 0, cards10: null, cards30: null, cardsAll: null, stalls: { lt16: 0, f16_33: 0, f33_100: 0, gt100: 0 }, frames: 0 };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
  try { new PerformanceObserver((l) => { const es = l.getEntries(); m.lcp = Math.round(es[es.length - 1].startTime); }).observe({ entryTypes: ['largest-contentful-paint'] }); } catch (e) {}
  const t0 = performance.now();
  let last = t0;
  const tick = () => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (now - t0 < 5000) {
      m.frames++;
      if (dt < 16.7) m.stalls.lt16++;
      else if (dt < 33.4) m.stalls.f16_33++;
      else if (dt < 100) m.stalls.f33_100++;
      else m.stalls.gt100++;
    }
    if (now - t0 < 8000) {
      const n = document.querySelectorAll('a.group').length;
      if (m.cards10 === null && n >= 10) m.cards10 = Math.round(now);
      if (m.cards30 === null && n >= 30) m.cards30 = Math.round(now);
      if (m.cardsAll === null && n >= 45) m.cardsAll = Math.round(now);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

const PROBE = `(() => {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  return {
    theme: root.getAttribute('data-bra-theme'),
    skin: root.getAttribute('data-bra-skin'),
    cards: document.querySelectorAll('a.group').length,
    rq: document.querySelectorAll('.rq-add').length,
    accent: cs.getPropertyValue('--dt-accent').trim() || cs.getPropertyValue('--primary').trim(),
    links: [...document.querySelectorAll('link[rel=stylesheet]')]
      .map((l) => (l.getAttribute('href') || '')).filter((h) => h.includes('themes/')).length,
    fx: document.querySelectorAll('#bra-theme-fx *').length
  };
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const norm = (p) => path.resolve(p).replace(/\//g, '\\').toLowerCase().replace(/\\$/, '');

async function waitForJson(urls, tries = 80) {
  for (let i = 0; i < tries; i++) {
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (res.ok) return await res.json();
      } catch { /* not up yet */ }
    }
    await sleep(250);
  }
  throw new Error('devtools endpoint never answered');
}

class Cdp {
  constructor(ws) { this.ws = ws; this.n = 0; this.pending = new Map(); }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new Cdp(ws);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (msg.id && cdp.pending.has(msg.id)) {
        const { resolve, reject } = cdp.pending.get(msg.id);
        cdp.pending.delete(msg.id);
        msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result || {});
      }
    };
    return cdp;
  }
  send(method, params = {}, sessionId) {
    const id = ++this.n;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.ws.send(JSON.stringify(msg));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(sessionId, expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, sessionId);
    return r.result ? r.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch { /* already gone */ } }
}

async function runOnce(cdp, extId, port) {
  const t = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Performance.enable', {}, sessionId);
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: INIT }, sessionId);
  const before = Object.fromEntries((await cdp.send('Performance.getMetrics', {}, sessionId)).metrics.map((m) => [m.name, m.value]));
  await cdp.send('Page.navigate', { url: URL_ }, sessionId);
  await sleep(SETTLE_MS);
  const state = await cdp.eval(sessionId, PROBE);
  const perf = await cdp.eval(sessionId, 'window.__perf');
  const after = Object.fromEntries((await cdp.send('Performance.getMetrics', {}, sessionId)).metrics.map((m) => [m.name, m.value]));
  await cdp.send('Target.closeTarget', { targetId: t.targetId });
  const d = (k) => (after[k] || 0) - (before[k] || 0);
  const stalls = (perf && perf.stalls) || { lt16: 0, f16_33: 0, f33_100: 0, gt100: 0 };
  const frames = Math.max(1, (perf && perf.frames) || 1);
  return {
    theme: THEME,
    url: URL_,
    applied: state ? state.skin || state.theme : null,
    cards: state ? state.cards : 0,
    rq: state ? state.rq : 0,
    links: state ? state.links : 0,
    fx: state ? state.fx : 0,
    accent: state ? state.accent : '',
    recalc_ms: Math.round(d('RecalcStyleDuration') * 1000),
    recalc_count: d('RecalcStyleCount'),
    task_ms: Math.round(d('TaskDuration') * 1000),
    script_ms: Math.round(d('ScriptDuration') * 1000),
    layout_ms: Math.round(d('LayoutDuration') * 1000),
    long_med: median((perf && perf.long) || [0]),
    long_max: Math.max(0, ...((perf && perf.long) || [0])),
    lcp_ms: perf ? perf.lcp : 0,
    cards10_ms: perf ? perf.cards10 : null,
    cards30_ms: perf ? perf.cards30 : null,
    cards_all_ms: perf ? perf.cardsAll : null,
    stall_pct: Math.round((100 * ((stalls.f33_100 || 0) + (stalls.gt100 || 0))) / frames),
    stall_gt100: stalls.gt100 || 0,
    frames,
    port
  };
}

async function main() {
  const port = Number(arg('port', String(9400 + Math.floor(Math.random() * 300))));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bra-perf-'));
  const proc = spawn(browserPath, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--load-extension=${EXT}`,
    `--disable-extensions-except=${EXT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-position=-2400,-2400',
    '--window-size=1280,900',
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const version = await waitForJson([`http://127.0.0.1:${port}/json/version`]);
    cdp = await Cdp.open(version.webSocketDebuggerUrl);

    /* The extension id, matched on path: Target.getTargets returns the browser's
     * own built-in extensions first, and storage written there is silently lost. */
    const want = norm(EXT);
    let extId = null;
    const extTab = await cdp.send('Target.createTarget', { url: 'chrome://extensions-internals' });
    const extSess = (await cdp.send('Target.attachToTarget', { targetId: extTab.targetId, flatten: true })).sessionId;
    await sleep(2500);
    try {
      const raw = await cdp.eval(extSess, 'document.body.innerText');
      for (const rec of JSON.parse(raw)) {
        if (norm(rec.path || '') === want) { extId = rec.id; break; }
      }
    } catch (e) {
      throw new Error(`could not read chrome://extensions-internals: ${e.message}`);
    }
    await cdp.send('Target.closeTarget', { targetId: extTab.targetId });
    if (!extId) throw new Error(`extension at ${EXT} is not loaded (path match failed)`);

    /* Settings live in different pages across versions: the sheet arrived in
     * 1.7.0, older builds shipped a popup. Open whichever the manifest has. */
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
    const popupPath = manifest.action && manifest.action.default_popup ? manifest.action.default_popup : 'popup.html';
    const page = ['settings.html', popupPath, 'popup.html'].find((f) => f && fs.existsSync(path.join(EXT, f)));
    if (!page) throw new Error('no settings.html or popup page in this build; cannot set the theme');
    const st = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/${page}` });
    const stSess = (await cdp.send('Target.attachToTarget', { targetId: st.targetId, flatten: true })).sessionId;
    await sleep(1200);
    const wrote = await cdp.eval(stSess,
      `(async () => { await chrome.storage.local.set({ theme: ${JSON.stringify(THEME)} }); return (await chrome.storage.local.get(['theme'])).theme; })()`,
      true);
    if (wrote !== THEME) throw new Error(`theme write failed (storage says ${wrote})`);

    const rows = [];
    for (let i = 0; i < REPS; i++) {
      rows.push(await runOnce(cdp, extId, port));
    }
    const pick = (k) => median(rows.map((r) => r[k]));
    const summary = {
      ext: EXT,
      theme: THEME,
      reps: REPS,
      applied: rows[0].applied,
      recalc_ms: pick('recalc_ms'),
      task_ms: pick('task_ms'),
      script_ms: pick('script_ms'),
      long_max: pick('long_max'),
      lcp_ms: pick('lcp_ms'),
      cards30_ms: pick('cards30_ms'),
      cards_all_ms: pick('cards_all_ms'),
      stall_pct: pick('stall_pct'),
      stall_gt100: pick('stall_gt100'),
      cards: pick('cards'),
      rq: pick('rq'),
      rows
    };
    console.log(JSON.stringify(summary, null, 1));
    if (OUT) {
      fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
      fs.writeFileSync(path.resolve(OUT), JSON.stringify(summary, null, 1));
    }
  } finally {
    if (cdp) cdp.close();
    proc.kill();
    await sleep(800);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* locked, leave it */ }
  }
}

main().catch((e) => {
  console.error('measure failed:', e.message);
  process.exit(1);
});
