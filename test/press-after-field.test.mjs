// Words in a field of the panel, and then a press on the canvas: while the button is down the page isn't drawn again,
// so the pressed block stays under the press. The words go in when it is over. (dev-press-after-field.test.mjs in
// scripts has a real mouse.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const TITLE = 'Lamp notes', TWO = 'A drawer holds string.';
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p2', type: 'paragraph', text: TWO }],
layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  relations: [], frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    p2: { area: [3, 5, 5, 21] } } } } } });

/** Words stand in the heading's field, and the button is down on the canvas. @param {import('node:test').TestContext} t
 * @param {string} to the pressed block */
async function pressed(t, to) {
  const me = await own(t, PANELS, /** @type {any} */ ({ section: section() })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const mouse = (/** @type {string} */ type) => canvas.dispatchEvent(new view.Event(type, { bubbles: true }));
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (
    [...doc.querySelectorAll(`[data-slot=agility-block-inspector] [name=${name}]`)]
      .find((input) => !input.closest('[hidden]')));
  editor.focusBlock('h1');
  await quiet();
  field('heading').focus();
  field('heading').value = `${TITLE} two`;
  field('heading').dispatchEvent(new view.Event('input', { bubbles: true }));
  const block = editor.querySelector(`[data-block-id=${to}]`);
  mouse('pointerdown');
  editor.focusBlock(to);
  await quiet();
  assert.notEqual(doc.activeElement?.getAttribute('name'), 'heading', 'the field is left');
  return { ...me, field, block, heading: () => editor.section.blocks[0].heading,
    async release() {
      mouse('pointerup');
      await new Promise((done) => { setTimeout(done, 5); });
      await quiet();
    } };
}

for (const [what, to, name, shown] of [['another block', 'p2', 'text', TWO],
  ['the same block', 'h1', 'heading', `${TITLE} two`]]) {
  test(`a press on ${what}: the words go in when it is over`, async (t) => {
    const me = await pressed(t, to);
    assert.equal(me.heading(), TITLE);
    assert.ok(me.block.isConnected, 'the page is not drawn again');
    await me.release();
    assert.equal(me.heading(), `${TITLE} two`);
    assert.equal(me.field(name).value, shown, 'the panel shows the pressed block');
    assert.deepEqual(me.editor.selected, [to]);
    await me.settle();
    assert.equal(me.stored().blocks[0].heading, `${TITLE} two`);
  });
}

test('a page that takes the old one’s place under the press gets none of its words', async (t) => {
  const me = await pressed(t, 'p2'), other = section();
  other.blocks[0].heading = 'Harbour notes';
  me.editor.section = other;
  await me.release();
  assert.equal(me.heading(), 'Harbour notes');
  await me.settle();
});
