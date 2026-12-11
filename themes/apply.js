/* Better Re:ANIME — site theme applier
 *
 * Runs at document_start on reanime.cz. Reads the selected theme, puts the
 * site into that look before first paint where possible, and keeps it there:
 * the site is a Svelte SPA that re-writes <html class> on navigation, so a
 * one-shot class toggle would be forgotten on the second click.
 *
 *   default    -> touch nothing; whatever the site itself does stays.
 *   xmas       -> <html class="xmas" data-xmas-style="frost"> + themes/xmas.css
 *                 (a verbatim copy of the site's own Christmas skin) + snow.
 *   everything else -> <html data-bra-theme="<id>"> + themes/<id>.css + that
 *                 theme's particle/decor layer from FX below.
 *
 * Adding a theme = one entry in lib/theme.js, one themes/<id>.css and (if it
 * has a particle layer) one markup string in FX. A theme that recolours the
 * site's wordmark also needs its id in LOGO_TINT and its colours in its
 * stylesheet; themes/logo.css and the paint functions below have that story.
 *
 * `animations: 'on'` puts data-bra-anim="on" on <html> (and 'off' puts "off"),
 * which is what every motion rule in the skins keys off. The extension never
 * asks the browser for prefers-reduced-motion: that flag follows Windows'
 * "Animation effects" switch, so a machine with it off used to lose every
 * petal, bat and hover ease while the popup said "Follow system". One stored
 * switch now decides, and it decides the same way on every machine.
 */
(() => {
  if (window.top !== window) return;
  // Localhost is allowed so the skin can be previewed against a static harness
  // page (the site itself is login-walled for automation). The injected CSS only
  // matches site markup, so nothing happens on an unrelated local page.
  const localHarness = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  if (!localHarness && !/(^|\.)reanime\.cz$/.test(location.hostname)) return;

  const BRA = window.__bra;
  if (!BRA || window.__braThemeOn) return;
  window.__braThemeOn = true;

  const LINK_ID = 'bra-theme-css';
  const FX_ID = 'bra-theme-fx';
  const FX_CSS_ID = 'bra-fx-css';
  const CACHE_KEY = 'bra_theme_cache';
  const ANIM_CACHE_KEY = 'bra_anim_cache';
  const ANIM_ATTR = 'data-bra-anim';
  const OUR_CLASSES = ['xmas', 'xmas-arrive', 'xmas-swap', 'xf-caps'];

  /* 1.6.0 extras. lib/features.js is registered by the *second* content
   * script (document_idle), so `window.__braFeatures` is still empty when this
   * document_start script runs — capturing it here is why every skin switch
   * did nothing on the live site while the harness (which loads the registry
   * first) worked. The API is therefore looked up lazily, and the switches are
   * bound as soon as the idle script lands (see bindFeatures). */
  let features = null;
  const featApi = () => window.__braFeatures || null;
  const featOn = (id) => { const api = featApi(); return !!(api && features && api.isOn(features, id)); };

  const EXTRAS_CSS_ID = 'bra-extras-css';
  const CUSTOM_CSS_ID = 'bra-custom-css';
  const ADULT_CACHE_KEY = 'bra_adult_v1';

  let theme = 'default';      // resolved (the seasonal switch can override)
  let rawTheme = 'default';   // what the user picked
  let anim = 'on';

  /* The seasonal pick: while the switch is on, the calendar decides — even
   * over an explicit skin and even over "Site default". That is the whole
   * promise of the switch ("dress the site for the season, whatever I picked
   * last"), and the old rule skipped it for "Site default", so the one setup
   * most people run — never pick a skin — saw nothing happen. Turning the
   * switch off returns whatever skin is stored, "Site default" included. */
  function seasonalTheme() {
    const month = new Date().getMonth() + 1;
    if (month === 10) return 'halloween';
    if (month === 12) return 'xmas';
    if (month === 4) return 'sakura';
    if (month === 8) return 'matsuri';
    if (month === 11) return 'momiji';
    return '';
  }

  function resolveTheme(stored) {
    const base = BRA.normalize(stored);
    if (!featOn('autoTheme')) return base;
    return BRA.normalize(seasonalTheme() || base);
  }

  /* ------------------------------------------------------------------ markup */

  const XMAS_FX = `
    <div id="${FX_ID}" aria-hidden="true" class="xs c-1lu0cs7 xs-deep" style="--xs-len: 9000ms; --xs-peak: 1.00;">
      <div class="xs-veil c-1lu0cs7">
        <div class="xs-tilt xs-tilt-a c-1lu0cs7"><div class="xs-fall xs-far c-1lu0cs7"></div></div>
        <div class="xs-tilt xs-tilt-b c-1lu0cs7"><div class="xs-fall xs-mid c-1lu0cs7"></div><div class="xs-fall xs-flurry c-1lu0cs7"></div></div>
        <div class="xs-tilt xs-tilt-c c-1lu0cs7"><div class="xs-fall xs-near c-1lu0cs7"></div></div>
      </div>
    </div>`;

  const HW_FX = `
    <div id="${FX_ID}" class="brahw" aria-hidden="true">
      <div class="brahw-tilt brahw-tilt-a"><div class="brahw-fall brahw-bats"></div></div>
      <div class="brahw-tilt brahw-tilt-b"><div class="brahw-fall brahw-embers"></div></div>
      <div class="brahw-tilt brahw-tilt-c"><div class="brahw-fall brahw-leaves"></div></div>
    </div>`;

  const layer = (cls) => `<div class="brafx-sway"><div class="brafx-fall ${cls}"></div></div>`;

  const FX = {
    xmas: XMAS_FX,
    halloween: HW_FX,

    /* three depths of blossom petals, each swaying on its own timer */
    sakura: `
      <div id="${FX_ID}" class="brafx brafx-sk" aria-hidden="true">
        <div class="brafx-tilt brafx-a">${layer('sk-far')}</div>
        <div class="brafx-tilt brafx-b">${layer('sk-mid')}</div>
        <div class="brafx-tilt brafx-c">${layer('sk-near')}</div>
      </div>`,

    /* fireflies rise out of the fold; nothing falls */
    matsuri: `
      <div id="${FX_ID}" class="brafx brafx-ma" aria-hidden="true">
        <div class="brafx-tilt brafx-a"><div class="brafx-fall brafx-up ma-flies"></div></div>
        <div class="brafx-tilt brafx-b"><div class="brafx-fall brafx-up ma-haze"></div></div>
      </div>`,

    momiji: `
      <div id="${FX_ID}" class="brafx brafx-mj" aria-hidden="true">
        <div class="brafx-tilt brafx-a">${layer('mj-far')}</div>
        <div class="brafx-tilt brafx-b">${layer('mj-mid')}</div>
        <div class="brafx-tilt brafx-c">${layer('mj-near')}</div>
      </div>`,

    hatsumode: `
      <div id="${FX_ID}" class="brafx brafx-hs" aria-hidden="true">
        <div class="brafx-tilt brafx-a"><div class="brafx-fall brafx-up hs-flecks"></div></div>
        <div class="brafx-tilt brafx-b"><div class="brafx-fall brafx-up hs-sparks"></div></div>
        <div class="hs-wave"></div>
      </div>`,

    cyberpunk: `
      <div id="${FX_ID}" class="brafx brafx-cy" aria-hidden="true">
        <div class="cy-grid"></div>
        <div class="cy-scan"></div>
        <div class="cy-sweep"></div>
      </div>`,

    manga: `
      <div id="${FX_ID}" class="brafx brafx-mg" aria-hidden="true">
        <div class="mg-dots"></div>
        <div class="mg-burst"></div>
      </div>`,

    ghibli: `
      <div id="${FX_ID}" class="brafx brafx-gb" aria-hidden="true">
        <div class="brafx-tilt brafx-a"><div class="brafx-drift gb-clouds-far"></div></div>
        <div class="brafx-tilt brafx-b"><div class="brafx-drift gb-clouds-near"></div></div>
        <div class="brafx-tilt brafx-c"><div class="brafx-drift gb-soot"></div></div>
      </div>`
  };

  /* Themes whose header logo is a bundled image rather than a CSS tint. */
  const LOGO = {
    xmas: 'logo-xmas-480.webp',
    halloween: 'logo-halloween-480.webp'
  };

  /* Themes that repaint the site's own wordmark. Their stylesheet declares
   * --bra-logo-ink / --bra-logo-ink-hot / --bra-logo-glow / --bra-logo-glow-hot
   * and themes/logo.css handles the hover layer; the bundled logos above keep
   * artwork of their own and only take a glow. */
  const LOGO_TINT = new Set(['sakura', 'matsuri', 'momiji', 'hatsumode', 'cyberpunk', 'manga', 'ghibli']);

  const LOGO_CSS_ID = 'bra-logo-css';
  const VEIL_CLASS = 'bra-logo-hot';

  /* ------------------------------------------------------------ logo paint */

  /* The skins recolour the wordmark by *repainting* it, not by filtering it.
   *
   * A `filter: url(#…)` on the artwork was the first attempt and it read wrong
   * in motion: Chrome rasterises a filtered subtree and then resamples that
   * bitmap, so the accent looked soft at rest (measured: ~16% less edge
   * contrast) and the site's own group-hover zoom visibly stepped, because the
   * zoom was scaling a cached filter buffer instead of the artwork.
   *
   * So the accent is painted into a copy of the image once per theme — white
   * pixels untouched, accent pixels replaced — and the hover state is a second
   * copy that fades in. Nothing filters the artwork, nothing animates but
   * opacity and the glow, which is exactly the profile the themes that bundle
   * their own logo have, and those were the ones that already looked smooth.
   *
   * The accent mask is one expression: lime is rgb(202 255 9) and has almost
   * no blue, the letterforms are pure white and have all of it, so
   * `1.038 - 1.08 * blue` is 1 on the accent, 0 on the letters and fractional
   * on the antialiased rim between them. */

  const artBase = new Map();    // url -> Promise<HTMLCanvasElement|null>
  const artPainted = new Map(); // url|ink|hot -> Promise<{rest, hot}|null>

  const rgbOf = (value) => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:0;height:0';
    probe.style.color = value;
    document.documentElement.appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    const n = (out.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    return n.length === 3 ? n : null;
  };

  function loadArt(url) {
    if (!url) return Promise.resolve(null);
    if (artBase.has(url)) return artBase.get(url);
    const p = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = im.naturalWidth;
          c.height = im.naturalHeight;
          if (!c.width || !c.height) { resolve(null); return; }
          c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0);
          c.getContext('2d').getImageData(0, 0, 1, 1); // throws when tainted
          resolve(c);
        } catch { resolve(null); }
      };
      im.onerror = () => resolve(null);
      im.src = url;
    });
    artBase.set(url, p);
    return p;
  }

  function paintArt(src, ink, hot) {
    const key = `${src}|${ink}|${hot}`;
    if (artPainted.has(key)) return artPainted.get(key);
    const p = loadArt(src).then((base) => {
      if (!base) return null;
      const ctx = base.getContext('2d', { willReadFrequently: true });
      const baseData = ctx.getImageData(0, 0, base.width, base.height);
      const paint = (rgb) => {
        const out = new ImageData(base.width, base.height);
        const s = baseData.data;
        const d = out.data;
        for (let i = 0; i < s.length; i += 4) {
          d[i] = s[i]; d[i + 1] = s[i + 1]; d[i + 2] = s[i + 2]; d[i + 3] = s[i + 3];
          if (!s[i + 3]) continue;
          let m = 1.038 - 1.08 * (s[i + 2] / 255);
          if (m <= 0) continue;
          if (m > 1) m = 1;
          d[i]     = s[i]     + (rgb[0] - s[i])     * m;
          d[i + 1] = s[i + 1] + (rgb[1] - s[i + 1]) * m;
          d[i + 2] = s[i + 2] + (rgb[2] - s[i + 2]) * m;
        }
        const c = document.createElement('canvas');
        c.width = base.width;
        c.height = base.height;
        c.getContext('2d').putImageData(out, 0, 0);
        return c.toDataURL('image/webp', 0.95);
      };
      return { rest: paint(ink), hot: paint(hot) };
    });
    /* keep the cache small: every entry is two encoded copies of the artwork */
    if (artPainted.size > 10) artPainted.delete(artPainted.keys().next().value);
    artPainted.set(key, p);
    return p;
  }

  /* One <link> per stylesheet, inserted once. The particle engine (fx.css) and
   * the logo hover layer (logo.css) are each pulled in by an `@import` at the
   * top of the theme files — one request that keeps those files readable — but
   * if a future CSP ever blocks @import from an extension stylesheet the layers
   * would render as unstyled blocks, so the same files are also injected here.
   * Identical rules, so the duplication is invisible. The wordmark itself is
   * recoloured in JS, so logo.css is only the hover layer.
   *
   * Looked up by id: kept when it already points at `path`, replaced otherwise.
   * `document.head` does not exist yet at document_start — hence the fallback. */
  function ensureCss(id, path) {
    let href = '';
    try { href = chrome.runtime.getURL(path); } catch { return; }
    const existing = document.getElementById(id);
    if (existing && existing.getAttribute('href') === href) return;
    if (existing) existing.remove();
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.type = 'text/css';
    link.href = href;
    (document.head || document.documentElement).appendChild(link);
  }

  /* ---------------------------------------------------------------- helpers */

  function ensureFx(markup) {
    if (!markup) return;
    const existing = document.getElementById(FX_ID);
    if (existing && existing.dataset.braTheme === theme) return;
    if (existing) existing.remove();
    const host = document.createElement('div');
    host.innerHTML = markup.trim();
    const node = host.firstElementChild;
    if (!node) return;
    node.dataset.braTheme = theme;
    document.documentElement.appendChild(node);
  }

  /* Leaving a tinting theme for one that brings its own artwork (or for the
   * site's default) has to put the original image back and take the hover layer
   * with it, or the next skin inherits a wordmark painted in the last theme's
   * colour. */
  function dropLogoTint() {
    const css = document.getElementById(LOGO_CSS_ID);
    if (css) css.remove();
    for (const veil of document.querySelectorAll('.' + VEIL_CLASS)) veil.remove();
  }

  /* The attribute is always written, "on" or "off", so the skins never have to
   * distinguish "the user turned animations off" from "the attribute is
   * missing" — and no CSS anywhere asks the OS. */
  function applyAnim(value) {
    anim = BRA.normalizeAnim(value);
    const root = document.documentElement;
    if (root && root.getAttribute(ANIM_ATTR) !== anim) root.setAttribute(ANIM_ATTR, anim);
    try { localStorage.setItem(ANIM_CACHE_KEY, anim); } catch {}
  }

  /* Hand the header logo back exactly as the site drew it: the real src, no
   * hover copy. Needed whenever the extension stops painting — the image itself
   * carries the theme's colours after a repaint, so dropping the stylesheet is
   * not enough. */
  function restoreLogo() {
    const els = headerLogo();
    if (!els) return;
    const { img, source } = els;
    syncVeil(img, '');
    if (img.dataset.braLogoOriginal === undefined) return;
    const origSrc = img.dataset.braLogoOriginal;
    const origSet = source ? source.dataset.braLogoOriginal : '';
    if (source && origSet && source.getAttribute('srcset') !== origSet) source.setAttribute('srcset', origSet);
    if (origSrc && img.getAttribute('src') !== origSrc) img.setAttribute('src', origSrc);
    delete img.dataset.braLogoArt;
    delete img.dataset.braLogo;
  }

  function dropOurStuff() {
    const link = document.getElementById(LINK_ID);
    if (link) link.remove();
    const fxBase = document.getElementById(FX_CSS_ID);
    if (fxBase) fxBase.remove();
    const custom = document.getElementById(CUSTOM_CSS_ID);
    if (custom) custom.remove();
    restoreLogo();
    restoreFooterLogo();
    dropLogoTint();
    const fx = document.getElementById(FX_ID);
    if (fx) fx.remove();
    const root = document.documentElement;
    for (const key of Object.keys(BRA.vars('default'))) root.style.removeProperty(key);
    // the generated palette lives in inline properties, not in BRA.vars() —
    // leaving them behind tinted the next skin with the last palette
    root.style.removeProperty('--bra-custom-acc');
    root.style.removeProperty('--bra-custom-bg');
  }

  /* Only remove classes that exist: classList.remove() rewrites the class
   * attribute even when nothing matches, and this observer watches that
   * attribute — an unconditional remove() is an infinite mutation loop that
   * locks the page up. */
  function stripXmasClasses() {
    const list = document.documentElement.classList;
    for (const key of OUR_CLASSES) {
      if (list.contains(key)) list.remove(key);
    }
  }

  /* The site keeps its own Christmas switch (cookie `xmasTheme` + the
   * `project_r_xmas_theme` key). "Site default" means follow that switch, so
   * after another theme has been on, the site's own skin has to be put back —
   * otherwise the extension silently leaves the site's theme switched off. */
  function siteWantsXmas() {
    try {
      const m = document.cookie.match(/(?:^|;\s*)xmasTheme=([01])/);
      if (m) return m[1] === '1';
      return localStorage.getItem('project_r_xmas_theme') === '1';
    } catch { return false; }
  }

  function restoreSiteTheme() {
    if (!siteWantsXmas()) return;
    let style = 'frost';
    try { style = localStorage.getItem('project_r_xmas_style') || 'frost'; } catch {}
    document.documentElement.classList.add('xmas');
    document.documentElement.setAttribute('data-xmas-style', style);
  }

  /* The Christmas logo is chosen server-side from the `xmasTheme` cookie, so a
   * client-side theme never inherits it. Swap the header <picture> by hand and
   * remember what the server rendered, so "Site default" can put it back. */
  function headerLogo() {
    const link = document.querySelector('header a[href="/home"], header a[href$="/home"]');
    const scope = link || document.querySelector('header');
    if (!scope) return null;
    const img = scope.querySelector('picture img, img');
    if (!img) return null;
    const picture = img.closest('picture');
    return { img, source: picture ? picture.querySelector('source') : null };
  }

  function logoUrl(file) {
    try { return chrome.runtime.getURL('themes/img/' + file); } catch { return ''; }
  }

  /* The hover layer: a second, pre-coloured copy of the same image laid over
   * the real one. It copies the original <img>'s class list, so whatever the
   * site does to that image on hover — reanime.cz lifts it with
   * group-hover:scale-102 — happens to this copy in the same frame, with the
   * same duration and easing. That is why it cannot slide out of register the
   * way a fixed overlay did. */
  function syncVeil(img, hotUrl) {
    const picture = img.closest('picture');
    if (!picture) return;
    let veil = picture.querySelector('.' + VEIL_CLASS);
    if (!hotUrl) {
      if (veil) veil.remove();
      return;
    }
    if (!veil) {
      veil = document.createElement('img');
      veil.className = `${VEIL_CLASS} ${img.className}`;
      veil.alt = '';
      veil.decoding = 'async';
      veil.setAttribute('aria-hidden', 'true');
      picture.appendChild(veil);
    }
    if (veil.getAttribute('src') !== hotUrl) veil.setAttribute('src', hotUrl);
  }

  function syncLogo(id) {
    const els = headerLogo();
    if (!els) return;
    const { img, source } = els;

    if (img.dataset.braLogoOriginal === undefined) {
      img.dataset.braLogoOriginal = img.currentSrc || img.getAttribute('src') || '';
      if (source) source.dataset.braLogoOriginal = source.getAttribute('srcset') || '';
    }
    const origSrc = img.dataset.braLogoOriginal;
    const origSet = source ? source.dataset.braLogoOriginal : '';

    const apply = (url) => {
      if (source && source.getAttribute('srcset') !== url) source.setAttribute('srcset', url);
      if (img.getAttribute('src') !== url) img.setAttribute('src', url);
    };

    const file = LOGO[id] || '';
    const url = file ? logoUrl(file) : '';
    if (url) {
      apply(url);
      img.dataset.braLogo = id;
      delete img.dataset.braLogoArt;
      syncVeil(img, '');
      return;
    }
    delete img.dataset.braLogo;

    if (!LOGO_TINT.has(id)) {
      if (origSrc) apply(origSrc);
      if (source && origSet && source.getAttribute('srcset') !== origSet) source.setAttribute('srcset', origSet);
      delete img.dataset.braLogoArt;
      syncVeil(img, '');
      return;
    }

    /* The theme's two colours come from its own stylesheet; the artwork is
     * repainted in them once and cached, so switching back to a skin costs
     * nothing. */
    const root = getComputedStyle(document.documentElement);
    const ink = root.getPropertyValue('--bra-logo-ink').trim();
    const hot = root.getPropertyValue('--bra-logo-ink-hot').trim();
    if (!ink || !hot) {
      if (origSrc) apply(origSrc);
      return;
    }
    const want = `${id}|${ink}|${hot}`;
    if (img.dataset.braLogoArt === want) return;

    const inkRgb = rgbOf(ink);
    const hotRgb = rgbOf(hot);
    if (!inkRgb || !hotRgb) { if (origSrc) apply(origSrc); return; }

    paintArt(origSrc, inkRgb, hotRgb).then((art) => {
      if (!art || theme !== id) return;
      const now = getComputedStyle(document.documentElement);
      if (now.getPropertyValue('--bra-logo-ink').trim() !== ink) return; // theme moved on
      apply(art.rest);
      img.dataset.braLogoArt = want;
      syncVeil(img, art.hot);
    });
  }

  /* ------------------------------------------------------------- footer logo */

  /* The footer carries a second copy of the wordmark. Header-only repainting
   * left that one bright green on every skin, which read as a leftover — so it
   * takes the same painted copy, without the hover veil. */
  function footerLogo() {
    const img = document.querySelector('footer img[alt="Re:ANIME"], footer picture img');
    if (!img) return null;
    const picture = img.closest('picture');
    return { img, source: picture ? picture.querySelector('source') : null };
  }

  function restoreFooterLogo() {
    const els = footerLogo();
    if (!els) return;
    const { img, source } = els;
    if (img.dataset.braFooterOrig === undefined) return;
    const origSrc = img.dataset.braFooterOrig;
    const origSet = source ? source.dataset.braFooterOrig : '';
    if (origSrc && img.getAttribute('src') !== origSrc) img.setAttribute('src', origSrc);
    if (source && origSet && source.getAttribute('srcset') !== origSet) source.setAttribute('srcset', origSet);
    delete img.dataset.braFooterArt;
  }

  function syncFooterLogo(id) {
    const els = footerLogo();
    if (!els) return;
    const { img, source } = els;
    if (img.dataset.braFooterOrig === undefined) {
      img.dataset.braFooterOrig = img.currentSrc || img.getAttribute('src') || '';
      if (source) source.dataset.braFooterOrig = source.getAttribute('srcset') || '';
    }
    const origSrc = img.dataset.braFooterOrig;
    const origSet = source ? source.dataset.braFooterOrig : '';

    const reset = () => {
      if (origSrc && img.getAttribute('src') !== origSrc) img.setAttribute('src', origSrc);
      if (source && origSet && source.getAttribute('srcset') !== origSet) source.setAttribute('srcset', origSet);
      delete img.dataset.braFooterArt;
    };

    if (!LOGO_TINT.has(id)) { reset(); return; }

    const root = getComputedStyle(document.documentElement);
    const ink = root.getPropertyValue('--bra-logo-ink').trim();
    const hot = root.getPropertyValue('--bra-logo-ink-hot').trim();
    if (!ink || !hot) { reset(); return; }
    const want = `${id}|${ink}|${hot}`;
    if (img.dataset.braFooterArt === want) return;

    const inkRgb = rgbOf(ink);
    const hotRgb = rgbOf(hot);
    if (!inkRgb || !hotRgb) { reset(); return; }

    paintArt(origSrc, inkRgb, hotRgb).then((art) => {
      if (!art || theme !== id) return;
      const now = getComputedStyle(document.documentElement);
      if (now.getPropertyValue('--bra-logo-ink').trim() !== ink) return; // theme moved on
      if (source) source.setAttribute('srcset', art.rest);
      if (img.getAttribute('src') !== art.rest) img.setAttribute('src', art.rest);
      img.dataset.braFooterArt = want;
    });
  }

  /* ---------------------------------------------------------------- extras */

  /* data-bra-dim / data-bra-compact / data-bra-adultblur and the generated
   * palette skin. These apply on every theme, including "Site default", so the
   * shared rules live in themes/extras.css (loaded on demand) rather than in
   * themes/base.css, which only the unofficial skins import. */

  function ensureExtrasCss(on) {
    const have = document.getElementById(EXTRAS_CSS_ID);
    if (!on) { if (have) have.remove(); return; }
    if (have) return;
    const link = document.createElement('link');
    link.id = EXTRAS_CSS_ID;
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('themes/extras.css');
    (document.head || document.documentElement).appendChild(link);
  }

  /* The generated "Palette" skin: the site's own design, recoloured from the
   * two colours in the Extras tab. Written as one style element so a colour
   * change lands without a reload; no per-skin stylesheet to package. */
  function paintCustomPalette() {
    const root = document.documentElement;
    if (!root) return;
    let style = document.getElementById(CUSTOM_CSS_ID);

    if (theme !== 'custom') {
      if (style) style.remove();
      root.style.removeProperty('--bra-custom-acc');
      root.style.removeProperty('--bra-custom-bg');
      return;
    }

    const on = featOn('customSkin');
    const acc = on && features ? features.customAccent : '#8dff2e';
    const bg = on && features ? features.customBg : '#0b0d0b';
    root.style.setProperty('--bra-custom-acc', acc);
    root.style.setProperty('--bra-custom-bg', bg);

    if (!style) {
      style = document.createElement('style');
      style.id = CUSTOM_CSS_ID;
      (document.head || root).appendChild(style);
    }
    if (style.dataset.painted === `${acc}|${bg}`) return;
    style.dataset.painted = `${acc}|${bg}`;

    style.textContent = `
      html[data-bra-theme="custom"]:root {
        --background: var(--bra-custom-bg);
        --card: color-mix(in srgb, var(--bra-custom-bg) 84%, #fff);
        --border: color-mix(in srgb, var(--bra-custom-acc) 18%, var(--bra-custom-bg));
        --primary: var(--bra-custom-acc);
        --primary-foreground: #05100a;
        --ring: var(--bra-custom-acc);
      }
      html[data-bra-theme="custom"] { background-color: var(--bra-custom-bg); }
      html[data-bra-theme="custom"] :is(button, a, div)[class*="bg-primary"] {
        background-color: var(--bra-custom-acc) !important;
        color: #05100a !important;
      }
      html[data-bra-theme="custom"] .header-cta,
      html[data-bra-theme="custom"] button.header-cta {
        background: var(--bra-custom-acc) !important;
        color: #05100a !important;
      }
      html[data-bra-theme="custom"].header-cta:hover { filter: brightness(1.08); }
      html[data-bra-theme="custom"] .h-6.w-1.rounded-full.bg-primary { background-color: var(--bra-custom-acc) !important; }
      html[data-bra-theme="custom"] ::selection {
        background: var(--bra-custom-acc);
        color: #05100a;
      }
      html[data-bra-theme="custom"]::-webkit-scrollbar { width: 10px; }
      html[data-bra-theme="custom"]::-webkit-scrollbar-track { background: color-mix(in srgb, var(--bra-custom-bg) 70%, #000); }
      html[data-bra-theme="custom"]::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--bra-custom-acc) 45%, #333);
        border-radius: 6px;
      }
      html[data-bra-theme="custom"] a.group > div[class*="aspect-"] > div[class*="overflow-hidden"]:after {
        content: "";
        position: absolute; inset: 0; pointer-events: none;
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--bra-custom-acc) 35%, transparent);
        opacity: 0; transition: opacity .2s ease;
      }
      html[data-bra-theme="custom"] a.group:hover > div[class*="aspect-"] > div[class*="overflow-hidden"]:after { opacity: 1; }
    `;
  }

  /* 18+ covers: the rating lives on the detail endpoint, so it is fetched once
   * per title and cached for the session. Only the cards on screen are asked
   * for, four at a time, and a failed lookup counts as "not adult" so a broken
   * request cannot blur the whole grid. */
  let adultMap = null;
  let adultBusy = false;

  function adultCache() {
    if (adultMap) return adultMap;
    adultMap = {};
    try { adultMap = JSON.parse(sessionStorage.getItem(ADULT_CACHE_KEY)) || {}; } catch { adultMap = {}; }
    return adultMap;
  }

  function saveAdultCache() {
    try { sessionStorage.setItem(ADULT_CACHE_KEY, JSON.stringify(adultMap || {})); } catch {}
  }

  /* A card is a card: browsing grids link to /anime/<id>, the Latest Episodes
   * rail links to /watch/<id>?ep=N. Both carry the title id in the path, so one
   * pattern covers them — the second shape used to be skipped entirely, which
   * is why 18+ covers stayed sharp on the episode rows. */
  const CARD_SELECTOR = 'a[href*="/anime/"], a[href*="/watch/"]';

  function cardAnimeId(anchor) {
    const m = /\/(?:anime|watch)\/([^/?#]+)/.exec(anchor.getAttribute('href') || '');
    return m ? decodeURIComponent(m[1]) : '';
  }

  function markAdultCards() {
    const map = adultCache();
    for (const anchor of document.querySelectorAll(CARD_SELECTOR)) {
      if (!anchor.querySelector('img')) continue;
      const id = cardAnimeId(anchor);
      if (!id) continue;
      if (map[id] === true) anchor.setAttribute('data-bra-adult', '1');
      else if (map[id] === false) anchor.removeAttribute('data-bra-adult');
    }
  }

  function scanAdultCards() {
    if (adultBusy) return;
    const map = adultCache();
    const ids = [];
    for (const anchor of document.querySelectorAll(CARD_SELECTOR)) {
      if (!anchor.querySelector('img')) continue;
      const id = cardAnimeId(anchor);
      if (!id || id in map || ids.includes(id)) continue;
      ids.push(id);
      if (ids.length >= 24) break;
    }
    if (!ids.length) return;

    adultBusy = true;
    (async () => {
      while (ids.length) {
        const batch = ids.splice(0, 4);
        await Promise.all(batch.map(async (id) => {
          try {
            const res = await fetch(`/api/v1/anime/${encodeURIComponent(id)}`, {
              credentials: 'include', headers: { accept: 'application/json' }
            });
            const detail = await res.json();
            map[id] = !!detail.is_adult;
          } catch { map[id] = false; }
        }));
        markAdultCards();
      }
      saveAdultCache();
      adultBusy = false;
    })();
  }

  function applyExtras() {
    const root = document.documentElement;
    if (!root) return;

    const watchPage = /^\/watch\//.test(location.pathname);
    if (watchPage) root.setAttribute('data-bra-watch', '');
    else root.removeAttribute('data-bra-watch');

    const dim = featOn('dim') ? Math.min(60, Math.max(0, Number(features.dim) || 0)) : 0;
    if (dim > 0 && !watchPage) {
      root.style.setProperty('--bra-dim', String(dim / 100));
      root.setAttribute('data-bra-dim', 'on');
    } else {
      root.style.removeProperty('--bra-dim');
      root.removeAttribute('data-bra-dim');
    }

    if (featOn('compactGrid')) root.setAttribute('data-bra-compact', 'on');
    else root.removeAttribute('data-bra-compact');

    const blur = featOn('blurAdult');
    if (blur) {
      root.setAttribute('data-bra-adultblur', 'on');
      markAdultCards();
      scanAdultCards();
    } else {
      root.removeAttribute('data-bra-adultblur');
    }

    ensureExtrasCss(dim > 0 && !watchPage || featOn('compactGrid') || blur);
    paintCustomPalette();
  }

  /* ------------------------------------------------------------------- paint */

  /* Idempotent: safe to call once a second from the enforcement timer. */
  function paint() {
    const root = document.documentElement;
    if (!root || theme === 'default') return;

    // re-assert the switch too: an SPA that rewrites <html> on navigation must
    // not silently drop it back to whatever the CSS defaults to
    if (root.getAttribute(ANIM_ATTR) !== anim) root.setAttribute(ANIM_ATTR, anim);

    if (theme === 'custom') {
      /* generated palette: no stylesheet to load, the style element is built
       * from the two colours and the site's own tokens. The attribute matters:
       * every generated rule is scoped to html[data-bra-theme="custom"]. */
      if (root.classList.contains('xmas')) stripXmasClasses();
      if (root.hasAttribute('data-xmas-style')) root.removeAttribute('data-xmas-style');
      if (root.getAttribute('data-bra-theme') !== 'custom') root.setAttribute('data-bra-theme', 'custom');
      const staleLink = document.getElementById(LINK_ID);
      if (staleLink) staleLink.remove();
      paintCustomPalette();
      syncLogo(theme);
      syncFooterLogo(theme);
      applyExtras();
      return;
    }

    if (theme === 'xmas') {
      dropLogoTint();
      syncLogo(theme);
      syncFooterLogo(theme);
      if (!root.classList.contains('xmas')) root.classList.add('xmas');
      if (root.getAttribute('data-xmas-style') !== 'frost') root.setAttribute('data-xmas-style', 'frost');
      if (root.hasAttribute('data-bra-theme')) root.removeAttribute('data-bra-theme');
      ensureCss(LINK_ID, 'themes/xmas.css');
      ensureFx(FX.xmas);
      /* the seasonal pick resolves to this branch, so the page extras have to be
       * applied here too or dim/compact/blur would only work off-season */
      applyExtras();
      return;
    }

    if (root.classList.contains('xmas')) stripXmasClasses();
    if (root.hasAttribute('data-xmas-style')) root.removeAttribute('data-xmas-style');
    if (root.getAttribute('data-bra-theme') !== theme) root.setAttribute('data-bra-theme', theme);
    if (LOGO_TINT.has(theme)) {
      ensureCss(LOGO_CSS_ID, 'themes/logo.css');
    } else {
      dropLogoTint();
    }
    ensureCss(FX_CSS_ID, 'themes/fx.css');
    ensureCss(LINK_ID, `themes/${theme}.css`);
    ensureFx(FX[theme]);
    syncLogo(theme);
    syncFooterLogo(theme);
    applyExtras();
  }

  /* ------------------------------------------------------------------- apply */

  /* lib/features.js lives in the document_idle content script, so it is not on
   * the page yet when this script paints the first frame. Bind once it lands:
   * an idle script registers a few hundred milliseconds after document_start,
   * and until then `features` stays null so every switch reads as off rather
   * than throwing. */
  let featBound = false;

  function bindFeatures() {
    const api = featApi();
    if (!api || featBound) return !!api;
    featBound = true;
    api.get().then((next) => { features = next; apply(rawTheme); }).catch(() => {});
    api.watch((next) => { features = next; apply(rawTheme); });
    return true;
  }

  function apply(next) {
    rawTheme = next;
    theme = resolveTheme(next);
    const root = document.documentElement;
    if (!root) return;

    // cache the pick, not the resolved skin: writing the seasonal skin here
    // made the next boot believe the user had chosen it by hand
    try { localStorage.setItem(CACHE_KEY, rawTheme); } catch {}

    // extension-owned CSS variables (header buttons, any injected markup)
    const vars = BRA.vars(theme);
    if (theme === 'default') {
      for (const key of Object.keys(vars)) root.style.removeProperty(key);
    } else {
      for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
    }

    if (theme === 'default') {
      // leave the site exactly as it found it, including its own skin
      dropOurStuff();
      root.removeAttribute('data-bra-theme');
      root.removeAttribute('data-xmas-style');
      // Our xmas classes go — but only when the site is not wearing its own
      // winter skin. The extension never adds anything beyond `xmas` itself,
      // so with the site's switch on all four classes are the site's own and
      // stripping them would leave its snow half-built (without xf-caps the
      // stylesheet's fallback caps double up over the ones the site placed).
      // With the switch off the stale class is the bug: it half-applied until
      // the SPA rewrote <html class> on the next navigation.
      if (!siteWantsXmas()) stripXmasClasses();
      restoreSiteTheme();
      applyExtras();
      return;
    }

    paint();
  }

  /* -------------------------------------------------------------------- boot */

  /* The provider player lives in a cross-origin iframe, so it tells us when it
   * is paused. That lets the page-side FX layers dim with a still frame without
   * trying to style across the iframe boundary. */
  function watchPlayerPause() {
    window.addEventListener('message', (event) => {
      if (!/^https:\/\/([^/]+\.)?flixcloud\.cc$/i.test(event.origin)) return;
      const data = event.data;
      if (!data || data.source !== 'better-reanime-player') return;
      const root = document.documentElement;
      if (!root) return;
      if (data.paused) root.setAttribute('data-bra-player-paused', 'on');
      else root.removeAttribute('data-bra-player-paused');
    });
  }

  function start() {
    // A document_start injection can land before <html> exists (CDP
    // addScriptToEvaluateOnNewDocument does exactly that); everything below
    // needs the root element.
    if (!document.documentElement) { setTimeout(start, 0); return; }

    watchPlayerPause();

    try {
      const observer = new MutationObserver(() => { if (theme !== 'default') paint(); });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-xmas-style'] });
    } catch { /* observation is a nicety, the theme still applies */ }

    // Synchronous first pass from the cache so the page does not flash the
    // wrong skin while chrome.storage answers.
    let cachedAnim = 'on';
    try { cachedAnim = BRA.normalizeAnim(localStorage.getItem(ANIM_CACHE_KEY)); } catch {}
    applyAnim(cachedAnim);

    let cached = 'default';
    try { cached = BRA.normalize(localStorage.getItem(CACHE_KEY)); } catch {}
    apply(cached);

    BRA.get().then((stored) => { if (stored !== rawTheme) apply(stored); });
    BRA.watch((next) => apply(next));

    /* The seasonal switch, dim, compact grid and the cover blur are read from
     * their own storage object; re-applying the theme re-reads them, so a
     * switch flipped in the popup lands without a reload. The registry is not
     * on the page yet (see bindFeatures), so poll for it briefly — one idle
     * script load later — rather than silently doing nothing for the session. */
    if (!bindFeatures()) {
      let tries = 0;
      const timer = setInterval(() => {
        if (bindFeatures() || ++tries > 40) clearInterval(timer);
      }, 250);
    }

    BRA.getAnim().then((stored) => { if (stored !== anim) applyAnim(stored); });
    BRA.watchAnim((next) => applyAnim(next));

    // The header (and its logo) is re-created on client-side navigation; cheap
    // enough to re-assert once a second instead of observing the whole tree.
    setInterval(() => {
      if (theme !== 'default') paint();
      else applyExtras();   // dim / compact / blur also work on "Site default"
    }, 1500);

    // A document_start run has no <body> yet, so the logo filters (which must
    // live in the document) are skipped by that first paint. Land them as soon
    // as the parser is done rather than up to 1.5s later, or the wordmark has
    // no filter to render with and flickers out.
    document.addEventListener('DOMContentLoaded', () => {
      if (theme !== 'default') paint();
    }, { once: true });
  }

  start();
})();
