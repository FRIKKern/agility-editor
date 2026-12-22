// One author in one browser tab with a long article open: finds a block, presses, types, and reads where the pinned
// controls, the strip behind them and the inspector stand (scripts/dev-pinned-*.test.mjs).
import { devLooks } from './dev-looks.mjs';
import { longArticle } from './long-article.mjs';
import { keyboard } from '../scripts/lib/keyboard-journey.mjs';

/** @typedef {import('./dev-looks.mjs').LOOKS[number]} Look */
export const ADD = '[data-slot=agility-block-popover] ui-popover-trigger button';
export const TOOLS = { add: ADD, history: '[data-slot=agility-bar] > ui-toolbar', check: '#check button' };
export const EDITOR = "document.querySelector('bp-agility')";
export const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id="${id}"]')`;

/** Where the strip ends (0 without one), where the sheet starts, and what each control's box is. */
export const SEEN = `(() => {
  const box = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom }; };
  const strip = document.querySelector('[data-slot=agility-pinned-bar]'), aside = document.querySelector('.inspector');
  const shown = !!strip?.checkVisibility(), sheet = getComputedStyle(aside);
  const tools = {};
  for (const [name, at] of Object.entries(${JSON.stringify(TOOLS)})) {
    const el = document.querySelector(at), r = box(el);
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    tools[name] = { ...r, reach: r.top >= 0 && r.bottom <= innerHeight && el.contains(hit) };
  }
  return { strip: shown ? box(strip) : null, over: shown ? box(strip).bottom : 0, tools, inspector: box(aside),
    end: sheet.position === 'sticky' && sheet.bottom !== 'auto' ? box(aside).top : innerHeight, high: innerHeight,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

/** @param {import('node:test').TestContext} t @param {Look} look */
export async function writer(t, look, section = longArticle()) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab;
  const { press } = keyboard(send);
  await tab.open(look, section);
  const settle = async () => { await still(); await still(); };
  const mouse = async (/** @type {number} */ x, /** @type {number} */ y, times = 1) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
    }
    await settle();
  };
  const click = async (/** @type {string} */ selector) => {
    const [x, y] = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})
      .getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
  };
  /** Finds a block as a reader would, and chooses it. Not part of any count. */
  const choose = async (/** @type {string} */ id) => {
    await evaluate(`${block(id)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await settle();
    const [x, y] = await evaluate(`(() => { const r = ${block(id)}.getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
    await wait(`${EDITOR}.selected.join() === '${id}'`);
    await settle();
  };
  return { ...tab, press, settle, mouse, click, choose, see: () => evaluate(SEEN) };
}
