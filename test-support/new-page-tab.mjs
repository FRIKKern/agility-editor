// What the browser tests of a new page ask the page for (scripts/dev-new-page*.test.mjs), and a finger's tap on it.
import { EDITOR } from './dev-looks.mjs';

const BOX = '[data-slot=agility-text]';
export const node = (/** @type {string} */ id) => `document.querySelector('[data-block-id=${id}]')`;
export const cursorIn = (/** @type {string} */ id) =>
  `document.activeElement?.matches('[data-block-id=${id}] ${BOX}')`;
export const WORDS = `JSON.stringify(${EDITOR}.section.blocks.map((b) => b.heading ?? b.text))`;
export const SAID = `[...document.querySelectorAll('[data-slot=agility-said-line] p')]
  .filter((p) => p.checkVisibility()).map((p) => p.textContent).filter(Boolean).join(' | ')`;
/** The word that is drawn in a block, the contrast it has with the sheet, and whether it is in the window. */
export const drawn = (/** @type {string} */ id) => `(() => {
  const host = ${node(id)}.firstElementChild, box = host.querySelector('textarea');
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const light = (color, under) => {
    paint.fillStyle = under; paint.fillRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255)
      .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const sheet = getComputedStyle(document.querySelector('[data-slot=agility-canvas]')).backgroundColor;
  const ink = box ? getComputedStyle(box, '::placeholder').webkitTextFillColor
    : getComputedStyle(host, '::before').color;
  const [a, b] = [light(ink, sheet), light(sheet, sheet)].sort((x, y) => y - x), at = host.getBoundingClientRect();
  return { word: box ? box.value || box.placeholder : host.textContent || host.dataset.said, own: host.textContent,
    contrast: (a + 0.05) / (b + 0.05), high: at.height, whole: at.top >= 0 && at.bottom <= innerHeight }; })()`;
/** Whether the end of what is written can be seen: in the window, with nothing over it and no frame round it. */
export const LAST_LINE = `(() => { const box = document.activeElement, { left, bottom } = box.getBoundingClientRect();
  return bottom <= innerHeight && document.elementFromPoint(left + 8, bottom - 4) === box
    && getComputedStyle(box).boxShadow === 'none'; })()`;
/** Every save from here on waits until \`go()\`. */
export const HOLD = `(() => { const real = fetch, waiting = [];
  window.go = () => waiting.splice(0).forEach((run) => run());
  window.fetch = async (to, init) => { if (init?.method === 'PUT') await new Promise((run) => waiting.push(run));
    return real(to, init); }; })()`;

/** Whether a text is open, and what is seen of the page's top: its name and its buttons. */
export const TOP = `({ open: !!document.querySelector('${BOX}'),
  names: [...document.querySelectorAll('.top :is(h1, button, [data-slot=popover-trigger])')]
    .filter((part) => part.checkVisibility()).map((part) => part.textContent.trim()) })`;

/** A finger's tap on a block, which is brought into view first, and the cursor in its text.
 * @param {{ evaluate: (code: string) => Promise<any>, send: (what: string, how?: object) => Promise<any>,
 *   still: () => Promise<any>, wait: (what: string) => Promise<any> }} tab @param {string} id */
export async function tap({ evaluate, send, still, wait }, id) {
  await evaluate(`${node(id)}.scrollIntoView({ block: 'center' })`);
  await still();
  const { x, y } = await evaluate(`(() => { const r = ${node(id)}.getBoundingClientRect();
    return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(cursorIn(id));
}
