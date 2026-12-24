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
      const page = /** @type {any} */ (window), on = (target) => el.contains(target) ? '' : tag(target);
      delete page.pressWhenStillOver;
      const once = { capture: true, once: true };
      addEventListener('pointermove', ({ target }) => { page.pressWhenStillOver = on(target); }, once);
      addEventListener('pointerdown', ({ target }) => { page.pressWhenStillMiss = on(target); }, once);
      done({ x, y });
    }));
  });
}

/** What was in the way of `selector`, for an error: where it is and what lies there, how far the page and the panel are
 * scrolled, whether More is open, and what has the focus. Never throws: the error it goes into must come out.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} selector */
export const inTheWay = (evaluate, selector) => evaluate(`(() => {
  const find = (at) => document.querySelector(at), node = find(${JSON.stringify(selector)}), panel = find('.inspector');
  const tag = (one) => one ? one.outerHTML.split('>')[0].slice(0, 160) + '>' : 'nothing';
  const box = (one) => { const r = one?.getBoundingClientRect();
    return r ? [r.left, r.top, r.width, r.height].map(Math.round).join() : 'none'; };
  const { left = 0, top = 0, width = 0, height = 0 } = node?.getBoundingClientRect() ?? {};
  const more = find('#more ui-popover-content');
  return JSON.stringify({ box: box(node), over: tag(document.elementFromPoint(left + width / 2, top + height / 2)),
    drawn: !!node?.checkVisibility({ visibilityProperty: true }), tabIndex: node?.tabIndex,
    window: [innerWidth, innerHeight, Math.round(scrollY)].join(), focus: tag(document.activeElement),
    more: more && { open: more.hasAttribute('data-open'), drawn: more.checkVisibility({ visibilityProperty: true }),
      box: box(more), holds: more.contains(node) }, row: box(find('.top')), hangs: box(find('[data-hang]')),
    panel: panel && { box: box(panel), scrolled: Math.round(panel.scrollTop), of: panel.scrollHeight,
      marks: [...panel.attributes].map(({ name }) => name).join(' ') } }); })()`)
  .catch((why) => `not read: ${why.message}`);

/** On Agility's page some controls are brought out before they are pressed, as an author does it: what stands in More
 * (on a phone the surfaces too), and the bar with Wide, Compact and View, which is away on a phone and once the page
 * has scrolled, and comes with the focus. Anything else is left as it is.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} selector */
export const reach = (evaluate, selector) => evaluate(`(async () => {
  const node = document.querySelector(${JSON.stringify(selector)}), more = node?.closest?.('#more ui-popover-content');
  const bar = node?.closest?.('[data-away] bp-agility > [data-slot=agility-bar]');
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  // While More fades out it is still drawn, but takes no focus and no press: it is open only while it says so.
  const open = () => more.hasAttribute('data-open');
  if (more && !(open() && node.checkVisibility())) {
    for (let i = 0; i < 120 && !open() && more.checkVisibility(); i++) await frame();
    if (!open()) document.querySelector('#more ui-popover-trigger button').click();
    for (let i = 0; i < 120 && !(open() && node.checkVisibility()); i++) await frame();
  } else if (bar && getComputedStyle(bar).pointerEvents === 'none') {
    const view = bar.querySelector('[data-slot=agility-view] > ui-popover-trigger > button');
    view.focus({ preventScroll: true });
    // A tab that has had no press yet has no focus of its own, and tells nobody.
    if (!document.hasFocus()) view.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  } else return;
  await frame();
  await frame();
})()`);

/**
 * Presses the centre of `selector` once its box has held still across two animation frames, nothing covers it and the
 * pointer is over it, then checks the press landed on it. Until the browser has drawn a scroll, the mouse goes to what
 * was there before, such as the email in a frame of its own, while the page itself, `:hover` too, already says it is
 * over the control. So a move of the mouse has to reach it first, as an author's does.
 * Presses once. Waits at most `timeoutMs`; the error names the control and what was wrong.
 * @param {{ evaluate: (expression: string) => Promise<any>, send: (method: string, params?: object) => Promise<any> }}
 *   tab
 * @param {string} selector
 */
export async function pressWhenStill({ evaluate, send }, selector, { name = selector, timeoutMs = 15000 } = {}) {
  const end = Date.now() + timeoutMs;
  await reach(evaluate, selector);
  for (let moves = 0; ;) {
    const at = await evaluate(`(${still})(${JSON.stringify(selector)})`);
    if (at.why === undefined) {
      // A pixel to the side every other time: a mouse that stays where it is sends the page nothing.
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x + moves++ % 2, y: at.y });
      const over = await evaluate('window.pressWhenStillOver');
      if (over !== '') {
        at.why = over === undefined ? 'has not got the pointer: what the browser drew there before still has it'
          : `has not got the pointer: ${over} has`;
      }
    }
    if (at.why === undefined) {
      const opts = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...opts });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opts });
      const miss = await evaluate('(() => { const m = window.pressWhenStillMiss; '
        + 'delete window.pressWhenStillMiss; return m; })()');
      if (miss === '') return;
      throw new Error(`${name}: the press ${miss === undefined ? 'never reached the page' : `landed on ${miss}`}`);
    }
    if (Date.now() >= end) {
      console.error(`IN THE WAY of ${name}: ${await inTheWay(evaluate, selector)}`);
      throw new Error(`${name} did not hold still to be pressed in ${timeoutMs} ms: it ${at.why}`);
    }
  }
}

/** Scrolls `selector` into view and presses it, once the pointer can reach it there (`pressWhenStill`).
 * @param {Parameters<typeof pressWhenStill>[0]} tab @param {string} selector
 * @param {'center' | 'nearest'} [block] */
export async function pressInView(tab, selector, block = 'center') {
  await reach(tab.evaluate, selector);
  await tab.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: '${block}' })`);
  await pressWhenStill(tab, selector);
}
