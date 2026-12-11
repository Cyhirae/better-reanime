/* Better Re:ANIME — toolbar icon
 *
 * The action has no default_popup any more (1.7.0): the icon is the "open
 * settings" button, and settings live in the in-page sheet that the site's own
 * Settings button opens. If a reanime.cz tab exists we activate it and ask the
 * content script to open the sheet; otherwise the site is opened with
 * ?ra=settings, which settings-host.js honours on load.
 */

const SITE_TABS = ['https://reanime.cz/*', 'https://*.reanime.cz/*'];
const FALLBACK = 'https://reanime.cz/home?ra=settings';

chrome.action.onClicked.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({ url: SITE_TABS });
    const tab = tabs.find((t) => t.active) || tabs[0];

    if (!tab) {
      await chrome.tabs.create({ url: FALLBACK });
      return;
    }

    await chrome.tabs.update(tab.id, { active: true });
    if (typeof tab.windowId === 'number') {
      try { await chrome.windows.update(tab.windowId, { focused: true }); } catch {}
    }

    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'bra-open-settings' });
    } catch {
      /* content script not reachable (e.g. a page opened before the install):
       * a reload with the flag always gets there. */
      await chrome.tabs.update(tab.id, { url: FALLBACK });
    }
  } catch (err) {
    console.warn('[Better Re:ANIME] could not open settings', err);
  }
});
