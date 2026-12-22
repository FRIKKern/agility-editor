// After a reload the browser puts the author back where they were, by itself: it did so while the page was still empty,
// so there was nowhere to go but the top. Here the canvas keeps the height it had until the editor knows what it
// shows, and the browser finds its way.
// A picture above has no height until it arrives, so the height is kept for those too: then all of it is as it was.
// A page with no blocks, or one that couldn't be loaded, has no place to go back to. The height goes at once, and an
// author who has done nothing yet sees the page from its top, where it says so, as after a reload without all this.

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
/** On the page's root while the browser may still be finding its way back. Room kept at the window's top then
 * (calm-bar.js) took it past the header: at 390 px and 200 % text a page left at its top came back 304 px down. */
export const RETURNING = 'data-returning';
/** The longest wait for the page, and then for its pictures, in ms. */
const LIMIT = 10000;

/** Call before the page is loaded: the browser looks for its place as it loads. @param {Document} doc
 * @param {HTMLElement} editor */
export function keepPlace(doc, editor) {
  const win = doc.defaultView;
  if (!win?.performance?.getEntriesByType) return;
  const { pathname, search, hash } = win.location, key = `agility-canvas-height:${pathname}${search}`;
  /** @type {{ wide: number, high: number } | null} */ let was = null;
  // A browser can refuse the page its storage: then it opens at the top.
  try { was = JSON.parse(win.sessionStorage.getItem(key) ?? 'null'); } catch { /* as a first visit */ }
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const width = () => `${canvas()?.dataset.viewport} ${editor.getAttribute('frame')}`;
  /** @type {string | undefined} the canvas's width as the page opens */ let opened;
  win.addEventListener('pagehide', () => {
    if (opened === undefined) return; // never loaded: what was kept still holds
    try {
      // At a width the author chose since, the height is another than the page opens with.
      if (opened !== width()) win.sessionStorage.removeItem(key);
      else win.sessionStorage.setItem(key, JSON.stringify({ wide: win.innerWidth, high: editor.offsetHeight }));
    } catch {
      // Full: a height from before would be wrong.
      try { win.sessionStorage.removeItem(key); } catch { /* refused, as above */ }
    }
  });

  const [visit] = /** @type {PerformanceNavigationTiming[]} */ (win.performance.getEntriesByType('navigation'));
  const returns = /^(reload|back_forward)$/.test(visit?.type), root = doc.documentElement;
  root.toggleAttribute(RETURNING, returns);
  // An address with a # names its own place, and another width gives the page another height.
  const keeps = was?.wide === win.innerWidth && !hash && returns;
  const failed = doc.getElementById('draft-error');
  let acted = false, keeping = false, drawn = false;
  const act = () => {
    acted = true;
    for (const type of ACTS) win.removeEventListener(type, act, true);
  };
  // The browser looks for its place until the page's load event.
  const arrived = () => root.removeAttribute(RETURNING);
  const release = () => {
    clearTimeout(limit);
    if (doc.readyState === 'complete') arrived();
    else win.addEventListener('load', () => win.requestAnimationFrame(arrived), { once: true });
    if (!keeping) return;
    keeping = false;
    editor.style.minBlockSize = '';
    if (!canvas()?.querySelector('[data-slot=agility-block]') && !acted) {
      win.scrollTo({ top: 0, behavior: 'instant' });
    }
    act();
  };
  /** The editor knows what it shows once the page is loaded, or has said why it isn't. */
  const look = () => {
    const loaded = !editor.hasAttribute('readonly');
    if (!loaded && !failed?.textContent) return;
    if (loaded && !drawn) {
      drawn = true;
      // The next frame has the canvas at the width it opens with (viewport-mount.js).
      win.requestAnimationFrame(() => { opened = width(); });
      clearTimeout(limit);
      limit = setTimeout(release, LIMIT);
    }
    const waits = loaded && canvas()?.querySelector('[data-slot=agility-block]')
      && [...editor.querySelectorAll('img')].some(({ complete }) => !complete);
    if (waits) return;
    watch.disconnect();
    for (const type of ['load', 'error']) editor.removeEventListener(type, look, true);
    // The last picture has come, or failed. The browser holds the words still under an author who has scrolled, but not
    // in a layout where this height changes too. So the first frame lays the picture out, and the height goes before
    // the second is laid out. A hidden window draws no frames: then `limit` is still running, and lets go.
    win.requestAnimationFrame(() => win.requestAnimationFrame(release));
  };
  const watch = new win.MutationObserver(look);
  watch.observe(editor, { childList: true, subtree: true, attributes: true, attributeFilter: ['readonly'] });
  if (failed) watch.observe(failed, { childList: true, characterData: true, subtree: true });
  for (const type of ['load', 'error']) editor.addEventListener(type, look, true);
  let limit = setTimeout(release, LIMIT);
  if (!was || !keeps) return;
  keeping = true;
  editor.style.minBlockSize = `${was.high}px`;
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });
}
