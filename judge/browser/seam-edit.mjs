// SEAM-1 on the editor's own text box (src/canvas/text-edit.js), as a person reaches it by key: the hero is chosen,
// Enter opens its words in a <textarea data-slot="agility-text"> inside the h1, a typed key changes them and Enter
// commits. The blocks' boxes and the first glyph of the words are read before, while the box is open (before any
// key, so the same words are measured) and after the commit. The open box's words live in the textarea's
// user-agent shadow tree, out of the page's reach, so every glyph is found the same way: through DevTools' pierced
// tree, the first text under the hero's h1, measured by one Range over its first character.
import assert from 'node:assert/strict';
import { settle } from './canvas-walk.mjs';
import { chooseOnly } from './choose-only.mjs';

const BOX = '[data-slot="agility-text"]';
const GLYPH = `function () {
  const range = document.createRange();
  range.setStart(this, 0);
  range.setEnd(this, 1);
  const { x, y, width: w, height: h } = range.getBoundingClientRect();
  return { block: 'glyph:h1:0', x, y, w, h };
}`;
// The planted defect SEAM-1 names: the open box drawn 1 px lower than the words it replaces.
const PLANT = `${BOX} { top: 1px !important; }`;

/** @typedef {{ nodeType: number, localName?: string, nodeValue?: string, backendNodeId: number,
 *   attributes?: string[], children?: Node[], shadowRoots?: Node[] }} Node */

/** The first node under `node` (itself included, shadow trees pierced) that passes `test`.
 * @param {Node} node @param {(node: Node) => boolean} test @returns {Node | null} */
function find(node, test) {
  if (test(node)) return node;
  for (const next of [...node.children ?? [], ...node.shadowRoots ?? []]) {
    const hit = find(next, test);
    if (hit) return hit;
  }
  return null;
}

/** @param {Node} node @param {string} name */
function attr(node, name) {
  const list = node.attributes ?? [];
  for (let i = 0; i < list.length; i += 2) if (list[i] === name) return list[i + 1];
  return undefined;
}

/** The first glyph of the hero's words, open or not; null when DevTools finds no words under its h1.
 * @param {(method: string, params?: object) => Promise<any>} send @param {string} id the hero's block id */
async function glyph(send, id) {
  const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
  const block = find(root, (node) => attr(node, 'data-block-id') === id && attr(node, 'data-slot') === 'agility-block');
  const heading = block && find(block, (node) => node.localName === 'h1');
  const text = heading && find(heading, (node) => node.nodeType === 3 && Boolean(node.nodeValue?.trim()));
  if (!text) return null;
  const { object } = await send('DOM.resolveNode', { backendNodeId: text.backendNodeId });
  const { result } = await send('Runtime.callFunctionOn', {
    objectId: object.objectId, functionDeclaration: GLYPH, returnByValue: true,
  });
  return result.value;
}

/**
 * Opens, types into and commits the hero's words through the editor's own text box, and returns the SEAM-1 sample.
 * With `plant`, a stylesheet draws the open box 1 px low first, so the same reading shows what a shift looks like.
 * @param {{ send: (method: string, params?: object) => Promise<any>, evaluate: (expression: string) => Promise<any>,
 *   click: (selector: string) => Promise<void> }} tab
 * @param {string} hero the hero block's selector @param {string} id its block id @param {boolean} [plant]
 */
export async function seamEdit({ send, evaluate, click }, hero, id, plant = false) {
  const style = 'document.getElementById("seam-plant")';
  if (plant) await evaluate(`document.head.append(Object.assign(document.createElement('style'),
    { id: 'seam-plant', textContent: ${JSON.stringify(PLANT)} }))`);
  const press = async (/** @type {string} */ key, /** @type {object} */ extra) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, ...extra });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, ...extra, text: undefined });
  };
  const enter = () => press('Enter', { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  const look = () => evaluate(`(() => {
    const box = document.querySelector('${BOX}'), h1 = document.querySelector('${hero} h1');
    const open = box && { focused: document.activeElement === box, in_h1: box.parentElement === h1, value: box.value };
    const focus = document.activeElement.closest('[data-block-id]')?.dataset.blockId ?? null;
    const stored = m1.editor.section.blocks.find((b) => b.id === '${id}').heading;
    return { open, words: h1.textContent, stored, focus, batches: m1.snap().batches };
  })()`);
  const sample = async () => {
    const mark = await glyph(send, id);
    return [...await evaluate('m1.boxes()'), ...mark ? [mark] : []];
  };
  await click(hero);
  await chooseOnly({ evaluate, send });
  await settle(evaluate);
  const start = await look();
  assert.deepEqual([start.open, start.focus, start.words], [null, id, start.stored]);
  const before = await sample();
  await enter();
  await settle(evaluate);
  assert.deepEqual((await look()).open, { focused: true, in_h1: true, value: start.words }, 'Enter opens the words');
  const editing = await sample();
  await press('!', { code: 'Digit1', windowsVirtualKeyCode: 49, modifiers: 8, text: '!' });
  assert.equal((await look()).open?.value, `${start.words}!`, 'a typed key reaches the open box');
  await enter();
  // The commit renders; wait (3 s at most) for the box to leave before reading what is left.
  await evaluate(`new Promise((done) => { const from = performance.now(); (function tick() {
    if (!document.querySelector('${BOX}') || performance.now() - from > 3000) done(true);
    else requestAnimationFrame(tick); })(); })`);
  await settle(evaluate);
  const end = await look();
  const words = `${start.words}!`;
  assert.deepEqual(end, { open: null, words, stored: words, focus: id, batches: start.batches + 1 },
    'Enter commits the words as one op and closes the box');
  const after = await sample();
  if (plant) await evaluate(`${style}.remove()`);
  return { type: 'text-edit', before, editing, after };
}
