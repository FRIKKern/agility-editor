// Chrome's port is picked outside the ephemeral range, so nothing started on port 0 takes it first (chrome.mjs).
export { freePort } from '../scripts/lib/chrome.mjs';

/** Points CHROME at `path` for one test and restores the previous value after it. */
export function useChrome(/** @type {import('node:test').TestContext} */ t, /** @type {string} */ path) {
  const previous = process.env.CHROME;
  process.env.CHROME = path;
  t.after(() => {
    if (previous === undefined) delete process.env.CHROME;
    else process.env.CHROME = previous;
  });
}

// CI's Ubuntu Chrome draws sans text wider than a Mac does, so a layout test can fail on CI only. With CI_FONT=1 every
// page the Chrome harnesses open gets Verdana, which matches CI's geometry on a Mac (888.75 px in #413).
// Monospace text (pre, code, kbd, samp) keeps its font: Verdana there would widen a Terminal frame CI draws in mono.
export const CI_FONT_CSS = ':not(pre, pre *, code, code *, kbd, samp){font-family:Verdana !important}';

/**
 * With CI_FONT=1, styles each new document of the tab with CI_FONT_CSS once its DOM is parsed. Call before navigating.
 * @param {(method: string, params?: object) => Promise<unknown>} send
 */
export async function ciFont(send, env = process.env) {
  if (env.CI_FONT !== '1') return false;
  const css = JSON.stringify(CI_FONT_CSS);
  await send('Page.enable'); // without it Chrome never runs the script
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style'); s.textContent = ${css}; document.head.append(s); });` });
  return true;
}

// Runs in the page: two frames on, where to press the target, or why not yet. A control measured and pressed at once
// can move first (the inspector sheet refits a frame after an edit, #568) and the press lands on what took its place.
function still(selector) {
  const tag = (node) => (node ? `${node.outerHTML.split('>')[0]}>` : 'nothing');
  const box = () => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r ? [r.x, r.y, r.width, r.height].join() : 'none';
  };
  const was = box();
  return new Promise((done) => {
    setTimeout(() => done({ why: 'got no animation frame' }), 2000);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.querySelector(selector), now = box();
      if (!el) return done({ why: 'is not in the page' });
      if (now !== was) return done({ why: `was still moving, from ${was} to ${now}` });
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (!r.width || !r.height) return done({ why: 'has no size' });
      const hit = document.elementFromPoint(x, y);
      if (!el.contains(hit)) return done({ why: `is under ${tag(hit)}` });
      addEventListener('pointerdown', ({ target }) => {
        /** @type {any} */ (window).pressWhenStillMiss = el.contains(target) ? '' : tag(target);
      }, { capture: true, once: true });
      done({ x, y });
    }));
  });
}

/**
 * Presses the centre of `selector` once its box has held still across two animation frames and nothing covers it,
 * then checks the press landed on it. Waits at most `timeoutMs`; the error names the control and what was wrong.
 * @param {{ evaluate: (expression: string) => Promise<any>, send: (method: string, params?: object) => Promise<any> }}
 *   tab
 * @param {string} selector
 */
export async function pressWhenStill({ evaluate, send }, selector, { name = selector, timeoutMs = 15000 } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const at = await evaluate(`(${still})(${JSON.stringify(selector)})`);
    if (at.why === undefined) {
      const opts = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...opts });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opts });
      const miss = await evaluate('(() => { const m = window.pressWhenStillMiss; '
        + 'delete window.pressWhenStillMiss; return m; })()');
      if (miss === '') return;
      throw new Error(`${name}: the press ${miss === undefined ? 'never reached the page' : `landed on ${miss}`}`);
    }
    if (Date.now() >= end) throw new Error(`${name} did not hold still to be pressed in ${timeoutMs} ms: it ${at.why}`);
  }
}
