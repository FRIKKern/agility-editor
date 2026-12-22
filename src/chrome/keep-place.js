// After a reload the browser puts the author back where they were, by itself: it did so while the page was still empty,
// so there was nowhere to go but the top. Here the canvas keeps the height it had until the editor knows what it
// shows, and the browser finds its way.
// A picture above has no height until it arrives, so the height is kept for those too: then all of it is as it was.
// A page with no blocks, or one that couldn't be loaded, has no place to go back to. The height goes at once, and an
// author who has done nothing yet sees the page from its top, where it says so, as after a reload without all this.
// So does one who left the page at its top. There the browser is not asked to find the way. Chrome looks for what it
// saw first in the window, and gets that wrong at a page's very top when room is kept at the window's top, as the bar
// needs (calm-bar.js): with 200 % text on a phone it came back 304 px down, and the first press missed.

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
/** The longest wait for the page, and then for its pictures, in ms. */
const LIMIT = 10000;

/** Call before the page is loaded: the browser looks for its place as it loads. @param {Document} doc
 * @param {HTMLElement} editor */
export function keepPlace(doc, editor) {
  const win = doc.defaultView;
  if (!win?.performance?.getEntriesByType) return;
  const { pathname, search, hash } = win.location, key = `agility-canvas-height:${pathname}${search}`;
  const [visit] = /** @type {PerformanceNavigationTiming[]} */ (win.performance.getEntriesByType('navigation'));
  const again = /^(reload|back_forward)$/.test(visit?.type);
  // Asking the browser not to look is kept with this visit, also where the page is left before it was done: taking it
  // back on the way out can come too late. So the page notes that it asked, and the next opening takes it back first.
  // The note is good for that one opening: what another script asks for later is not ours to take back.
  const asked = `agility-canvas-asked:${pathname}${search}`;
  const note = (/** @type {boolean} */ on) => {
    try {
      if (on) win.sessionStorage.setItem(asked, '1');
      else win.sessionStorage.removeItem(asked);
      return true;
    } catch { return false; }
  };
  try {
    if (win.sessionStorage.getItem(asked) && again && win.history.scrollRestoration === 'manual') {
      win.history.scrollRestoration = 'auto';
    }
  } catch { /* no storage, so nothing was asked */ }
  note(false);
  /** @type {{ wide: number, high?: number, down?: number } | null} */ let was = null;
  // A browser can refuse the page its storage: then it opens at the top.
  try { was = JSON.parse(win.sessionStorage.getItem(key) ?? 'null'); } catch { /* as a first visit */ }
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const width = () => `${canvas()?.dataset.viewport} ${editor.getAttribute('frame')}`;
  /** @type {string | undefined} the canvas's width as the page opens */ let opened;
  win.addEventListener('pagehide', () => {
    if (mine) win.history.scrollRestoration = 'auto'; // left again before it was done: the note stays
    const down = Math.round(win.scrollY);
    try {
      // Never loaded: what was kept still holds, but for a place the author has gone to.
      if (opened === undefined) {
        if (was && down > 0) win.sessionStorage.setItem(key, JSON.stringify({ ...was, down }));
        return;
      }
      // At a width the author chose since, the height is another than the page opens with.
      const high = opened === width() ? editor.offsetHeight : undefined;
      win.sessionStorage.setItem(key, JSON.stringify({ wide: win.innerWidth, high, down }));
    } catch {
      // Full: a height from before would be wrong.
      try { win.sessionStorage.removeItem(key); } catch { /* refused, as above */ }
    }
  });

  // An address with a # names its own place, and another width gives the page another height.
  const returns = !!was && !hash && again;
  const keeps = returns && was?.wide === win.innerWidth && !!was.high, atTop = returns && typeof was?.down === 'number'
    && was.down <= 0;
  const failed = doc.getElementById('draft-error');
  let acted = false, keeping = false, drawn = false, mine = false;
  /** The browser finds the way again from here on, if it was this page that asked it not to. */
  const leave = () => {
    if (mine) {
      win.history.scrollRestoration = 'auto';
      note(false);
    }
    mine = false;
  };
  const act = () => {
    acted = true;
    for (const type of ACTS) win.removeEventListener(type, act, true);
  };
  const release = () => {
    clearTimeout(limit);
    if (!keeping) return;
    keeping = false;
    editor.style.minBlockSize = '';
    leave();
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
  if (!keeps && !atTop) return;
  keeping = true;
  if (atTop && win.history.scrollRestoration === 'auto' && note(true)) {
    win.history.scrollRestoration = 'manual';
    mine = true;
  }
  if (keeps) editor.style.minBlockSize = `${was?.high}px`;
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });
}
