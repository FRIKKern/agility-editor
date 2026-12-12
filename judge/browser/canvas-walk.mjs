// How the judge walks the canvas by keyboard. The canvas has one of two models, read from its blocks' tabindex:
// 'roving' when exactly one block holds tabindex 0 and every other holds -1 (the canvas is one Tab stop, arrows go
// between blocks), else 'per-block' (every block its own Tab stop). 'per-block' is the strict default: a canvas whose
// blocks are neither all Tab stops nor one roving stop is walked with Tab and fails where a block cannot be reached.
// Each model walks its own order. Tab goes in the page's order. A roving canvas's arrows, Home and End, its first Tab
// stop and each block's "i of n" go in drawn order: top to bottom, then left to right, by where each block is drawn.

import { blocksSaid } from './ax-said.mjs';

const SHIFT = 8;
const BLOCK = '[data-slot="agility-block"]';

/** @param {(string | null)[]} tabindexes each block's tabindex attribute, in the page's order */
export function modelOf(tabindexes) {
  const stops = tabindexes.filter((t) => t === '0').length;
  const rest = tabindexes.filter((t) => t === '-1').length;
  return tabindexes.length > 1 && stops === 1 && rest === tabindexes.length - 1 ? 'roving' : 'per-block';
}

/** The canvas's model and how many of its blocks are Tab stops.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} canvas the canvas's selector */
export async function canvasModel(evaluate, canvas) {
  /** @type {(string | null)[]} */
  const tabindexes = await evaluate(`[...document.querySelectorAll(${JSON.stringify(`${canvas} ${BLOCK}`)})]
    .map((node) => node.getAttribute('tabindex'))`);
  return { model: modelOf(tabindexes), tabStops: tabindexes.filter((t) => t === '0').length };
}

/** The blocks' ids in drawn order: by the top of each block's box, then its left, then the page's order on a tie.
 * Boxes within a pixel count as level.
 * @param {{ id: string, top: number, left: number }[]} boxes the blocks' boxes, in the page's order */
export function drawnOrder(boxes) {
  const apart = (/** @type {number} */ a, /** @type {number} */ b) => (Math.abs(a - b) < 1 ? 0 : a - b);
  return boxes.map((box, i) => ({ ...box, i }))
    .sort((a, b) => apart(a.top, b.top) || apart(a.left, b.left) || a.i - b.i).map(({ id }) => id);
}

/** The canvas's blocks in drawn order, read from where each one is drawn on the page.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} canvas the canvas's selector */
export async function blocksDrawn(evaluate, canvas) {
  return drawnOrder(await evaluate(`[...document.querySelectorAll(${JSON.stringify(`${canvas} ${BLOCK}`)})]
    .map((node) => { const { top, left } = node.getBoundingClientRect();
      return { id: node.getAttribute('data-block-id'), top, left }; })`));
}

/**
 * The order a model walks the section's blocks in: the page's order per block, drawn order roving. A block the
 * section has but the page does not draw stays in the walk, last, so the walk fails where it cannot be reached.
 * @param {string} model @param {string[]} ids the section's block ids, in the page's order @param {string[]} drawn
 */
export function walkOrder(model, ids, drawn) {
  if (model !== 'roving') return ids;
  return [...drawn.filter((id) => ids.includes(id)), ...ids.filter((id) => !drawn.includes(id))];
}

/** The canvas's model and the order it walks the section's blocks in.
 * @param {(expression: string) => Promise<any>} evaluate @param {string} canvas @param {string[]} ids page order */
export async function canvasWalk(evaluate, canvas, ids) {
  const { model, tabStops } = await canvasModel(evaluate, canvas);
  return { model, tabStops, order: walkOrder(model, ids, await blocksDrawn(evaluate, canvas)) };
}

/** Waits two animation frames, so a walk's first key comes after the page has settled from a click as a person's
 * would, not inside the same task burst. @param {(expression: string) => Promise<any>} evaluate */
export function settle(evaluate) {
  return evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
}

/** The key that takes focus one block on in the model's order (walkOrder), or one back.
 * @param {string} model @param {boolean} back @returns {{ key: string, modifiers: number }} */
export function stepKey(model, back) {
  if (model === 'roving') return { key: back ? 'ArrowUp' : 'ArrowDown', modifiers: 0 };
  return { key: 'Tab', modifiers: back ? SHIFT : 0 };
}

/**
 * The keys that walk every block from the control before the canvas, and the stop each key should leave focus on.
 * per-block: Tab to each block in the page's order, then Tab to `exit`.
 * roving: Tab enters on `entry`; End and Home reach the last and first block drawn; ArrowDown steps through the rest
 * in drawn order; Home goes back to the first, one Tab leaves the canvas for `exit`, and Shift+Tab comes back to it.
 * @param {string} model @param {string[]} order block ids in the model's order (walkOrder) @param {string} entry
 * @param {string} exit
 * @returns {{ key: string, modifiers: number, stop: string }[]}
 */
export function walkPlan(model, order, entry, exit) {
  const block = (/** @type {string} */ id) => `block:${id}`;
  const tab = { key: 'Tab', modifiers: 0 };
  if (model !== 'roving') return [...order.map((id) => ({ ...tab, stop: block(id) })), { ...tab, stop: exit }];
  const [first] = order, last = order.at(-1);
  return [
    { ...tab, stop: block(entry) },
    { key: 'End', modifiers: 0, stop: block(last) },
    { key: 'Home', modifiers: 0, stop: block(first) },
    ...order.slice(1).map((id) => ({ ...stepKey(model, false), stop: block(id) })),
    { key: 'Home', modifiers: 0, stop: block(first) },
    { ...tab, stop: exit },
    { key: 'Tab', modifiers: SHIFT, stop: block(first) },
  ];
}

/** Presses one key, with CDP's modifier bits (8 is Shift). @param {{ send: Function }} tab @param {string} key */
export async function press(tab, key, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await tab.send('Input.dispatchKeyEvent', { type, key, code: key, modifiers });
  }
}

/**
 * What the accessibility tree says each block's place is: its description must start "i of n", i its place in
 * drawn order and n the block count, then ", selected" when, and only when, the block is selected.
 * @param {{ send: Function }} tab @param {import('./ax-said.mjs').AXNode[]} nodes @param {string} selector the blocks'
 * @param {string[]} order the blocks in drawn order @param {string[]} picked the blocks selected when `nodes` were read
 */
export async function positions(tab, nodes, selector, order, picked) {
  return placesSaid(await blocksSaid(tab, nodes, selector), order, picked);
}

/** @param {Map<string, { description: string | null }>} said @param {string[]} order @param {string[]} picked */
export function placesSaid(said, order, picked) {
  return order.map((block, i) => {
    const description = said.get(block)?.description ?? null, selected = picked.includes(block);
    const place = new RegExp(`^${i + 1} of ${order.length}(?![0-9])(, selected\\b)?`).exec(description ?? '');
    return { block, description, ok: Boolean(place) && Boolean(place[1]) === selected };
  });
}
