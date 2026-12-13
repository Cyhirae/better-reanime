/* Better Re:ANIME — shared CDP plumbing for the perf/verify tools.
 *
 * Launches a throwaway Chromium with an unpacked extension, finds that
 * extension's id by path (the browser's own built-in extensions answer first on
 * Target.getTargets, and storage written there is silently lost), and sets the
 * stored theme through whichever settings page the build ships.
 */
'use strict';

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
export const norm = (p) => path.resolve(p).replace(/\//g, '\\').toLowerCase().replace(/\\$/, '');

export class Cdp {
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
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result || {});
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

async function waitForJson(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('devtools endpoint never answered');
}

/** Boot a browser with `ext` loaded. Returns { proc, cdp, port }; caller closes. */
export async function launch(ext, { browser = '', port = 0, width = 1280, height = 900 } = {}) {
  const exe = browser || BROWSERS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('no Chromium found; pass --browser <exe>');
  const actualPort = port || 9400 + Math.floor(Math.random() * 300);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bra-perf-'));
  const proc = spawn(exe, [
    `--remote-debugging-port=${actualPort}`,
    `--user-data-dir=${profile}`,
    `--load-extension=${ext}`,
    `--disable-extensions-except=${ext}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-position=-2400,-2400',
    `--window-size=${width},${height}`,
    'about:blank'
  ], { stdio: 'ignore' });
  const version = await waitForJson(`http://127.0.0.1:${actualPort}/json/version`);
  const cdp = await Cdp.open(version.webSocketDebuggerUrl);
  const close = () => {
    cdp.close();
    proc.kill();
  };
  const cleanup = async () => {
    close();
    await sleep(800);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ }
  };
  return { proc, cdp, port: actualPort, profile, cleanup };
}

/** The id of the extension loaded from `ext`. */
export async function extensionId(cdp, ext) {
  const want = norm(ext);
  const tab = await cdp.send('Target.createTarget', { url: 'chrome://extensions-internals' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
  await sleep(2500);
  let id = null;
  try {
    const raw = await cdp.eval(sessionId, 'document.body.innerText');
    for (const rec of JSON.parse(raw)) {
      if (norm(rec.path || '') === want) { id = rec.id; break; }
    }
  } finally {
    await cdp.send('Target.closeTarget', { targetId: tab.targetId });
  }
  if (!id) throw new Error(`extension at ${ext} is not loaded (path match failed)`);
  return id;
}

/** Open the extension's own settings page (or the popup, on pre-1.7 builds). */
export async function settingsPage(cdp, ext, extId) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  const popup = manifest.action && manifest.action.default_popup ? manifest.action.default_popup : 'popup.html';
  const page = ['settings.html', popup, 'popup.html'].find((f) => f && fs.existsSync(path.join(ext, f)));
  if (!page) throw new Error('no settings.html or popup page in this build');
  const tab = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/${page}` });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
  await sleep(1200);
  return { sessionId, page, targetId: tab.targetId };
}

export async function setTheme(cdp, sessionId, theme) {
  const got = await cdp.eval(sessionId,
    `(async () => { await chrome.storage.local.set({ theme: ${JSON.stringify(theme)} }); return (await chrome.storage.local.get(['theme'])).theme; })()`,
    true);
  if (got !== theme) throw new Error(`theme write failed (storage says ${got})`);
  return got;
}

/** Open a blank tab, enabled for Page/Performance, with `initSource` preloaded. */
export async function openPage(cdp, initSource) {
  const tab = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Performance.enable', {}, sessionId);
  if (initSource) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initSource }, sessionId);
  return { sessionId, targetId: tab.targetId };
}

export async function metrics(cdp, sessionId) {
  return Object.fromEntries((await cdp.send('Performance.getMetrics', {}, sessionId)).metrics.map((m) => [m.name, m.value]));
}
