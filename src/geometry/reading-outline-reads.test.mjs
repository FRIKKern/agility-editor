// Documents, layouts, boxes and options handed to the reading outline are read as own data once per call: no
// prototype, getter, coercion, replaced built-in or proxy trap decides an order, a score or a blocker.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeReadingOutline as analyze } from './reading-outline.js';

/** Hands any value in, as a page could. @param {unknown} doc @param {unknown} layouts */
const analyzeReadingOutline = (doc, layouts) => analyze(/** @type {never} */ (doc), /** @type {never} */ (layouts));

const doc = () => ({ blocks: [
  { id: 'title', type: 'heading', level: 1, heading: 'Guide' },
  { id: 'body', type: 'paragraph' },
  { id: 'go', type: 'action', intent: { role: 'cta' } },
] });
/** @param {string} id @param {number} x @param {number} y */
const box = (id, x, y) => ({ id, x, y, width: 10, height: 10 });
/** Mail first, so results must be sorted; Web has the action beside the title, above the body.
 * @returns {{ surface: string, width: number, boxes: unknown[] }[]} */
const layouts = () => [
  { surface: 'email', width: 375, boxes: [box('title', 0, 0), box('body', 0, 10), box('go', 0, 20)] },
  { surface: 'web', width: 768, boxes: [box('title', 0, 0), box('go', 20, 0), box('body', 0, 10)] },
];
/** One plain answer, read only once built-ins are back. @param {unknown} result */
const summary = (result) => JSON.parse(JSON.stringify(result));
const expected = summary(analyzeReadingOutline(doc(), layouts()));

test('the plain answer: the action read ahead of the body on Web blocks it as a primary inversion', () => {
  assert.deepEqual(expected.layouts.map((l) => `${l.surface}:${l.width}`), ['web:768', 'mail:375']);
  assert.deepEqual(expected.layouts[0].visualOrder, ['title', 'go', 'body']);
  assert.deepEqual(expected.layouts[0].blockers.map((b) => b.code), ['reading-order-drift',
    'primary-order']);
  assert.equal(expected.safe, false);
});
