/* Better Re:ANIME — player theme bridge
 *
 * The watch page embeds its player in a cross-origin flixcloud.cc iframe, so
 * the site skin cannot reach it. This content script runs inside that frame,
 * reads the same stored theme as the rest of the extension, and marks the
 * player document for themes/player.css. It also carries the extension's
 * animation switch into the frame so player hover transitions obey it.
 *
 * Official skins are a no-op: no attribute, no CSS, native player chrome.
 */
(() => {
  if (window.__braPlayerOn) return;

  const host = location.hostname;
  if (host !== 'flixcloud.cc' && !/\.flixcloud\.cc$/i.test(host)) return;

  const BRA = window.__bra;
  if (!BRA) return;
  window.__braPlayerOn = true;

  const root = document.documentElement;
  if (!root) return;

  const UNOFFICIAL = new Set(BRA.inGroup('unofficial'));

  function apply(theme) {
    const next = BRA.normalize(theme);

    if (!UNOFFICIAL.has(next)) {
      root.removeAttribute('data-bra-player');
      root.removeAttribute('data-bra-theme');
      for (const key of Object.keys(BRA.vars('default'))) root.style.removeProperty(key);
      return;
    }

    for (const [key, value] of Object.entries(BRA.vars(next))) {
      root.style.setProperty(key, value);
    }
    root.setAttribute('data-bra-player', 'on');
    root.setAttribute('data-bra-theme', next);
  }

  function applyAnim(value) {
    root.setAttribute('data-bra-anim', BRA.normalizeAnim(value));
  }

  /* Start from 'default' instead of the localStorage cache: bra_theme_cache is
   * written on reanime.cz and this script only ever runs on flixcloud, so the
   * key was never there (different origin) and the read was dead weight.
   * chrome.storage answers on the next tick. */
  apply('default');
  BRA.get().then(apply);
  BRA.watch(apply);

  applyAnim('on');
  BRA.getAnim().then(applyAnim);
  BRA.watchAnim(applyAnim);

  /* Tell the host page when the picture is paused. The page-level theme FX sits
   * above the iframe, so the rounded skins can dim their decorative layers at
   * the same moment instead of leaving bright bands over a still frame.
   *
   * This content script runs in every flixcloud frame, and plenty of those
   * never get a <video> (ad slots, preload/beacon frames), so the wait is
   * capped instead of polling the DOM every 300 ms for the life of the frame. */
  const VIDEO_POLL_MS = 300;
  const VIDEO_POLL_TRIES = 200; // ~1 minute

  function watchPause(tries = 0) {
    const video = document.querySelector('video');
    if (!video) {
      if (tries < VIDEO_POLL_TRIES) setTimeout(() => watchPause(tries + 1), VIDEO_POLL_MS);
      return;
    }
    const send = () => {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            source: 'better-reanime-player',
            paused: video.paused
          }, '*');
        }
      } catch { /* cross-origin parent; cosmetic only */ }
    };
    video.addEventListener('play', send);
    video.addEventListener('pause', send);
    video.addEventListener('ended', send);
    send();

    /* The queue decides what plays next. The site keeps its own auto-next in
     * localStorage and navigates on its own end-of-episode signal; queue.js
     * switches that off while a run is active and listens for this event
     * instead. Sent once per episode end — queue.js ignores it unless the page
     * is showing the queued episode. */
    video.addEventListener('ended', () => {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            source: 'better-reanime-queue',
            event: 'ended',
            duration: Number(video.duration) || 0
          }, '*');
        }
      } catch { /* cross-origin parent; the queue simply does not advance */ }
    });
  }
  watchPause();
})();
