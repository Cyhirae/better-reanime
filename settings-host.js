/* Better Re:ANIME — the settings sheet
 *
 * Owns one overlay for the whole site: the sheet is an iframe of settings.html
 * so every control talks to chrome.storage the way the old popup did, and the
 * host only routes opens/closes and queue commands.
 *
 * Entry points:
 *   • the site's own Settings button (bottom bar, HUD nav) — intercepted here,
 *   • the header gear in random.js — calls window.__raSettings.open(),
 *   • the toolbar icon — background.js messages this script,
 *   • ?ra=settings on any reanime.cz page (the icon's fallback path).
 */

(() => {
  if (window.__raSettings) return;

  const OVERLAY_ID = 'ra-settings-overlay';
  const MODAL_ID = 'ra-settings-modal';
  const FRAME_ID = 'ra-settings-frame';

  const SECTION_ALIASES = { random: 'random', dice: 'random', randomizer: 'random',
    themes: 'themes', theme: 'themes', skins: 'themes',
    queue: 'queue', about: 'about' };

  function frameURL() {
    try {
      if (window.chrome && chrome.runtime && chrome.runtime.getURL) return chrome.runtime.getURL('settings.html');
    } catch { /* not an extension context (harness) */ }
    return new URL('settings.html', location.href).href;
  }

  function ensure() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.hidden = true;

    const modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Better Re:ANIME settings');

    const frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.title = 'Better Re:ANIME settings';
    frame.setAttribute('allowtransparency', 'true');
    modal.appendChild(frame);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    return overlay;
  }

  let isOpen = false;
  let pendingSection = null;

  function sectionFromHash(value) {
    const key = String(value || '').replace(/^#/, '').toLowerCase();
    return SECTION_ALIASES[key] || null;
  }

  function activeTheme() {
    try { return document.documentElement.dataset.braTheme || 'default'; } catch { return 'default'; }
  }

  function postSection(frame, section) {
    if (!frame) return;
    if (section) {
      try { frame.contentWindow.postMessage({ type: 'bra-settings-open', pane: section }, '*'); } catch {}
      try { frame.contentWindow.location.hash = section; } catch {}
    }
    /* the sheet paints the skin that is actually on screen (which may be the
     * seasonal override, not the stored pick) */
    try { frame.contentWindow.postMessage({ type: 'bra-settings-theme', theme: activeTheme() }, '*'); } catch {}
  }

  function open(section) {
    const overlay = ensure();
    const frame = overlay.querySelector('#' + FRAME_ID);

    pendingSection = section || null; /* a fresh open starts at Randomizer unless asked */
    if (!frame.dataset.loaded) {
      frame.addEventListener('load', () => {
        frame.dataset.loaded = '1';
        postSection(frame, pendingSection);
      }, { once: true });
      frame.src = frameURL();
    } else {
      postSection(frame, pendingSection);
    }

    overlay.hidden = false;
    /* Force a style flush before the class lands: a rAF here is skipped when
     * the page is backgrounded (and in the harness), which left the sheet
     * invisible while it was already interactive. */
    void overlay.offsetHeight;
    overlay.classList.add('ra-open');
    document.body.classList.add('ra-settings-lock');
    isOpen = true;

    /* paint the sheet's accent edge from the active skin so it belongs. */
    try {
      const BRA = window.__bra;
      const theme = (document.documentElement.dataset.braTheme) || 'default';
      if (BRA && theme !== 'default') {
        const t = BRA.tokens(theme);
        const modal = document.getElementById(MODAL_ID);
        if (modal) {
          modal.style.setProperty('--ra-acc', t.acc);
          modal.style.background = t.bg;
        }
      }
    } catch {}

    setTimeout(() => { try { frame.contentWindow.focus(); } catch {} }, 120);
  }

  function close() {
    const overlay = document.getElementById(OVERLAY_ID);
    isOpen = false;
    if (!overlay) return;
    overlay.classList.remove('ra-open');
    document.body.classList.remove('ra-settings-lock');
    setTimeout(() => { overlay.hidden = true; }, 180);
  }

  /* --------------------------------------------------------- site's button */

  function isSiteSettings(target) {
    if (!target || !target.closest) return false;
    if (target.closest('#' + OVERLAY_ID)) return false;
    if (target.closest('#' + FRAME_ID)) return false;

    const button = target.closest('button');
    if (button && /^settings$/i.test((button.textContent || '').trim())) return true;

    const link = target.closest('a[href]');
    if (link) {
      const href = link.getAttribute('href') || '';
      if (/\/settings\b/i.test(href) && /settings/i.test(link.textContent || '')) return true;
    }
    return false;
  }

  document.addEventListener('click', (e) => {
    if (!isSiteSettings(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  }, true);

  /* ------------------------------------------------------------- messages */

  window.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'bra-settings-ready') {
      /* the sheet has registered its listener; send the skin it should wear */
      try { e.source.postMessage({ type: 'bra-settings-theme', theme: activeTheme() }, '*'); } catch {}
      if (pendingSection) { try { e.source.postMessage({ type: 'bra-settings-open', pane: pendingSection }, '*'); } catch {} }
    }
    else if (d.type === 'bra-settings-close') close();
    else if (d.type === 'bra-settings-size') { /* reserved */ }
    else if (d.type === 'bra-settings-queue') {
      const api = window.__raQueue;
      if (!api) return;
      if (d.action === 'play' && typeof api.start === 'function') { api.start(); close(); }
      else if (d.action === 'stop' && typeof api.stop === 'function') api.stop();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) { e.stopPropagation(); close(); }
  }, true);

  try {
    if (chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'bra-open-settings') open(msg.section);
      });
    }
  } catch {}

  /* the icon's fallback opens /home?ra=settings; honour it on any page. */
  function checkQuery() {
    const params = new URLSearchParams(location.search);
    const wanted = params.get('ra');
    if (wanted !== 'settings') return;
    open();
    params.delete('ra');
    const qs = params.toString();
    try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => {
    ensure();
    checkQuery();
  }, { once: true });
  else { ensure(); checkQuery(); }

  window.__raSettings = { open, close, isOpen: () => isOpen };
})();
