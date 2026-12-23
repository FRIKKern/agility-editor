// One author in one browser tab with a long article open: finds a block, presses, types, and adds blocks from the two
// + Block buttons (scripts/dev-panel-add*.test.mjs).
import { devLooks } from './dev-looks.mjs';
import { longArticle } from './long-article.mjs';
import { keyboard } from '../scripts/lib/keyboard-journey.mjs';

/** @typedef {import('./dev-looks.mjs').LOOKS[number]} Look */
export const EDITOR = "document.querySelector('bp-agility')";
/** The two buttons: beside Block content, and in the header. */
export const PANEL = '.inspector [data-slot=agility-panel-add] button';
export const TOP = '.top [data-slot=agility-block-popover] ui-popover-trigger button';
export const PALETTE = '[data-slot=agility-block-palette]';
export const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id="${id}"]')`;
export const box = (/** @type {string} */ element) =>
  `JSON.parse(JSON.stringify(${element}.getBoundingClientRect()))`;

/** @param {import('node:test').TestContext} t @param {Look} look */
export async function author(t, look, section = longArticle()) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab;
  const { press } = keyboard(send);
  await tab.open(look, section);
  const settle = async () => { await still(); await still(); };
  const mouse = async (/** @type {number} */ x, /** @type {number} */ y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
    await settle();
  };
  /** Presses the middle of what the author sees, and says so when something else lies there. @param {string} at */
  const click = async (at) => {
    const { x, y, on } = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(at)});
      const r = el.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
      return { x, y, on: el.contains(document.elementFromPoint(x, y)) }; })()`);
    if (!on) throw new Error(`${at} can't be pressed at ${Math.round(x)}, ${Math.round(y)}`);
    await mouse(x, y);
  };
  /** Finds a block as a reader would, and chooses it: a click, and Escape from the text it opens. */
  const choose = async (/** @type {string} */ id) => {
    await evaluate(`${block(id)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await settle();
    const { left, right, top, bottom } = await evaluate(box(block(id)));
    await mouse((left + right) / 2, (top + bottom) / 2);
    await tab.closeText();
    await wait(`${EDITOR}.selected.join() === '${id}'`);
    // The panel comes up once the mouse is on its way (src/chrome/press-rest.js).
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (left + right) / 2 + 12, y: (top + bottom) / 2 });
    await wait("document.querySelector('.inspector').checkVisibility({ visibilityProperty: true })");
    await settle();
  };
  /** Opens the palette with one of the buttons, focus in its filter. @param {string} button */
  const openWith = async (button) => {
    await click(button);
    await wait(`!!document.activeElement?.closest('${PALETTE}')`);
  };
  const type = async (/** @type {string} */ words) => { for (const letter of words) await press(letter); };
  /** The block that stands after `id` on the server. @param {string} id */
  const after = async (id) => {
    const { blocks } = (await tab.draft()).section;
    return blocks[blocks.findIndex((/** @type {{ id: string }} */ b) => b.id === id) + 1];
  };
  return { ...tab, press, settle, mouse, click, choose, openWith, type, after };
}
