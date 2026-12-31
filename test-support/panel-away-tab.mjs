// The editor in a browser, for whether the panel at the window's foot is seen, and what stands where
// (scripts/dev-panel-away.test.mjs, scripts/dev-panel-rest.test.mjs).
import { equal } from 'node:assert/strict';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { keyboard, openEditor, until } from './dev-editor-tab.mjs';

export const OPTIONS = { skip: !findChrome(), timeout: 120000 };
export const TEXT = '[data-slot=agility-text]', PANEL = "document.querySelector('.inspector')";
export const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
export const block = (/** @type {string} */ id) => `document.querySelector('bp-agility [data-block-id="${id}"]')`;
/** Whether the panel is seen, what is seen under it (Proof, Fill from a field, History), and where all else stands. */
const LOOK = `(() => ({ seen: ${PANEL}.checkVisibility({ visibilityProperty: true }),
  under: [...document.querySelectorAll('main .panel, [data-slot=agility-history-panel]')].filter((part) =>
    part.checkVisibility({ visibilityProperty: true })).map((part) => part.querySelector('h2, h3')?.textContent),
  still: [scrollY, document.documentElement.scrollHeight, ${block('p1')}.getBoundingClientRect().top,
    ${block('a1')}.getBoundingClientRect().top, ${PANEL}.getBoundingClientRect().top].map(Math.round) }))()`;
/** On a phone the header is away meanwhile too. At the page's top the words go up into its room, when nobody pressed
 * them, and else the page scrolls by its height. So there the blocks stand still to each other. */
export const kept = (/** @type {number} */ width, /** @type {number[]} */ still) =>
  width < 600 ? [still[3] - still[2]] : still;

/** @param {import('node:test').TestContext} t @param {number} width */
export async function open(t, width) {
  const tab = await openEditor(t, width, 'light', ({ blocks, layout: { frames } }) => {
    blocks.push({ id: 'last', type: 'paragraph', text: 'The last words of the page.' });
    for (const { places } of [frames.compact, frames.wide]) {
      const rows = Math.max(...Object.values(places).map((/** @type {any} */ { area }) => area[2]));
      const [, left, , right] = places.p1.area;
      places.last = { area: [rows, left, rows + 1, right] };
    }
  }, process.env.AGILITY_EVIDENCE_DIR), { evaluate, send } = tab;
  const at = (/** @type {string} */ id) => evaluate(`(() => {
    const r = (${block(id)}.querySelector('p, h1, h2') ?? ${block(id)}).getBoundingClientRect();
    return { x: r.left + Math.min(40, r.width / 2), y: r.top + 12 }; })()`);
  return { ...tab, ...keyboard(tab),
    look: async () => { await evaluate(PAINT); return evaluate(LOOK); },
    /** Double-click in a block's words, with the mouse, where they can be seen. @param {string} id */
    async write(id) {
      await evaluate(`(() => { const words = ${block(id)}, panel = ${PANEL}.getBoundingClientRect().top;
        if (words.getBoundingClientRect().bottom > panel) words.scrollIntoView({ block: 'center' }); })()`);
      const { x, y } = await at(id);
      equal(await evaluate(`${block(id)}.contains(document.elementFromPoint(${x}, ${y}))`), true, `${id} is seen`);
      for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
      await until(() => evaluate(`!!document.querySelector('${TEXT}')`), `the text of ${id}`);
    } };
}
