#!/usr/bin/env node
/* Better Re:ANIME — functional verification
 *
 * Checks the things a skin is supposed to do and the things the 1.7.x cleanup
 * removed, against the real extension on the live site:
 *
 *   node tools/perf/verify.mjs --ext .
 *
 * Exits non-zero on the first failed assertion group; prints one line per check.
 */
'use strict';

import path from 'node:path';
import { launch, extensionId, settingsPage, setTheme, openPage, sleep } from './cdp.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const EXT = path.resolve(arg('ext', '.'));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const CARD_PROBE = `(() => {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const btns = [...document.querySelectorAll('.rq-add')];
  const info = btns.map((b) => {
    const a = b.parentElement;
    if (!a) return null;
    const br = b.getBoundingClientRect(), ar = a.getBoundingClientRect();
    return {
      pos: getComputedStyle(a).position,
      inside: br.width > 0 && br.left >= ar.left - 1 && br.right <= ar.right + 1 &&
              br.top >= ar.top - 1 && br.bottom <= ar.bottom + 1
    };
  }).filter(Boolean);
  const logo = document.querySelector('header img, header picture img');
  const badge = document.querySelector('a.group span[data-slot="badge"]');
  return {
    skin: root.getAttribute('data-bra-skin'),
    theme: root.getAttribute('data-bra-theme'),
    accent: cs.getPropertyValue('--dt-accent').trim(),
    primary: cs.getPropertyValue('--primary').trim(),
    bodyBg: getComputedStyle(document.body).backgroundColor,
    links: [...document.querySelectorAll('link[rel=stylesheet]')]
      .map((l) => (l.getAttribute('href') || '')).filter((h) => h.includes('themes/')),
    fx: document.querySelectorAll('#bra-theme-fx *').length,
    cards: document.querySelectorAll('a.group').length,
    rq: btns.length,
    rqNotRelative: info.filter((i) => i.pos !== 'relative').length,
    rqOutside: info.filter((i) => !i.inside).length,
    logoPainted: !!(logo && (logo.getAttribute('src') || '').startsWith('data:')),
    badgeBg: badge ? getComputedStyle(badge).backgroundColor : null
  };
})()`;

const SHEET_PROBE = `(() => {
  const text = document.body.innerText;
  const themeChips = [...document.querySelectorAll('[data-theme], .theme-btn, .theme-chip')]
    .map((e) => (e.getAttribute('data-theme') || e.textContent || '').trim());
  return {
    compactGrid: /Compact grid/i.test(text),
    customPalette: /Custom palette skin/i.test(text),
    paletteAccent: /Palette accent/i.test(text),
    paletteBg: /Palette background/i.test(text),
    paletteTheme: /\\bPalette\\b/.test(text) && themeChips.some((t) => /^palette$/i.test(t)),
    themeChips
  };
})()`;

const SCHEDULE_PROBE = `(() => {
  const e = document.querySelector('.tab-btn.is-active');
  const node = document.querySelector('.node');
  return {
    active: e ? getComputedStyle(e).color : null,
    nodeBorder: node ? getComputedStyle(node).borderColor : null
  };
})()`;

async function main() {
  const { cdp, cleanup } = await launch(EXT, { browser: arg('browser', '') });
  try {
    const extId = await extensionId(cdp, EXT);
    const sheet = await settingsPage(cdp, EXT, extId);

    /* --- the removed controls are gone from the sheet -------------------- */
    const s = await cdp.eval(sheet.sessionId, SHEET_PROBE);
    check('settings: Compact grid row removed', !s.compactGrid);
    check('settings: Custom palette skin row removed', !s.customPalette);
    check('settings: Palette accent row removed', !s.paletteAccent);
    check('settings: Palette background row removed', !s.paletteBg);
    check('settings: Palette theme not offered', !s.paletteTheme, s.themeChips.join(', '));

    /* --- a stored unknown theme falls back to default -------------------- */
    await setTheme(cdp, sheet.sessionId, 'custom');
    const page = await openPage(cdp);
    await cdp.send('Page.navigate', { url: 'https://reanime.cz/home' }, page.sessionId);
    await sleep(6000);
    const fallback = await cdp.eval(page.sessionId, CARD_PROBE);
    check('storage: unknown theme "custom" normalises to default',
      !fallback.skin && !fallback.theme, `skin=${fallback.skin} theme=${fallback.theme}`);

    /* --- sakura: skin, tokens, links, queue buttons, logo ---------------- */
    await setTheme(cdp, sheet.sessionId, 'sakura');
    await cdp.send('Page.navigate', { url: 'https://reanime.cz/home' }, page.sessionId);
    await sleep(7000);
    const k = await cdp.eval(page.sessionId, CARD_PROBE);
    check('theme: sakura applied', k.skin === 'sakura', `skin=${k.skin}`);
    check('theme: skin tokens present', !!k.accent, `--dt-accent=${k.accent}`);
    check('css: five theme links in order', k.links.length === 5, k.links.map((h) => h.split('/').pop()).join(', '));
    check('fx: particle layer mounted', k.fx > 0, `${k.fx} nodes`);
    check('logo: repainted copy in place', k.logoPainted);
    check('badge: skin cosmetics on cards', !!k.badgeBg && k.badgeBg !== 'rgba(0, 0, 0, 0)', String(k.badgeBg));
    check('queue: buttons placed', k.rq > 20, `${k.rq} of ${k.cards} cards`);
    check('queue: every host positioned', k.rqNotRelative === 0, `${k.rqNotRelative} not relative`);
    check('queue: every button inside its card', k.rqOutside === 0, `${k.rqOutside} outside`);

    /* --- a non-home route still themed, per skin family ------------------ */
    const routes = {};
    for (const theme of ['default', 'sakura', 'cyberpunk']) {
      await setTheme(cdp, sheet.sessionId, theme);
      await cdp.send('Page.navigate', { url: 'https://reanime.cz/schedule' }, page.sessionId);
      await sleep(6000);
      routes[theme] = await cdp.eval(page.sessionId, SCHEDULE_PROBE);
    }
    check('route /schedule: tab strip themed by the skin',
      routes.sakura.active && routes.sakura.active !== routes.default.active &&
      routes.cyberpunk.active && routes.cyberpunk.active !== routes.default.active,
      `default=${routes.default.active} sakura=${routes.sakura.active} cyberpunk=${routes.cyberpunk.active}`);
    check('route /schedule: timeline nodes themed',
      routes.sakura.nodeBorder && routes.sakura.nodeBorder !== routes.default.nodeBorder,
      `${routes.default.nodeBorder} -> ${routes.sakura.nodeBorder}`);

    await setTheme(cdp, sheet.sessionId, 'default');
  } finally {
    await cleanup();
  }
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed: ${failures.join('; ')}`);
    process.exit(1);
  }
  console.log('\nall checks passed');
}

main().catch((e) => {
  console.error('verify failed:', e.message);
  process.exit(1);
});
