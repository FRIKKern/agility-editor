// The first paragraph below a heading is taken back, once it is in the page: the author is in a new one there, and goes
// on writing. The heading's own words are never opened for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { own, quiet } from '../test-support/held-saves.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
/** The start page with a heading `h2` last, and nothing below it. @param {(section: any) => void} [change] */
function page(change) {
  const section = startPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  section.blocks.push(/** @type {any} */ ({ type: 'heading', id: 'h2', level: 2, heading: 'A part' }));
  wide.places.h2 = { area: [30, 5, 31, 21] };
  if (compact.places) compact.places.h2 = { area: [40, 1, 41, 9] };
  change?.(section);
  return { section };
}
/** The words below the heading. @param {any} me */
const below = (me) => me.editor.section.blocks.slice(5).map((/** @type {any} */ { text }) => text);
/** Writes on after the step, and leaves. @param {any} me @param {string[]} want */
async function writeOn(me, want) {
  assert.deepEqual(me.caret(), ['h2', '', 0, 0], 'in a new paragraph below the heading');
  await me.type('More.');
  await me.key('Escape');
  assert.deepEqual(below(me), want);
  assert.equal(me.editor.section.blocks[4].heading, 'A part');
  await me.settle();
  assert.deepEqual(me.stored(), me.editor.section, 'and stored');
}

test('Enter, write, Enter, and Undo', async (t) => {
  const me = await own(t, [], page());
  await me.open('h2');
  await me.key('Enter');
  await me.type('One.');
  await me.key('Enter');
  assert.deepEqual(below(me), ['One.']);
  await me.key('z', UNDO);
  assert.deepEqual(below(me), []);
  await writeOn(me, ['More.']);
});

test('write, Undo, Redo, Undo, by key and from the bar', async (t) => {
  for (const how of ['key', 'bar']) {
    const me = await own(t, [], page());
    await me.open('h2');
    await me.key('Enter');
    await me.type('One.');
    me.undo();
    await quiet();
    await me.key('z', REDO);
    assert.deepEqual(below(me), ['One.']);
    if (how === 'key') await me.key('z', UNDO); else me.undo();
    await quiet();
    await writeOn(me, ['More.']);
  }
});

test('the first paragraph is split as it is written, and the step taken back: both halves go', async (t) => {
  for (const how of ['key', 'bar']) {
    const me = await own(t, [], page()), before = me.editor.section;
    await me.open('h2');
    await me.key('Enter');
    await me.type('One. Two.');
    me.box().setSelectionRange(4, 4);
    await me.key('Enter');
    assert.deepEqual(below(me), ['One.', 'Two.']);
    if (how === 'key') await me.key('z', UNDO); else me.undo();
    await quiet();
    assert.deepEqual(me.editor.section, before);
    me.redo();
    await quiet();
    assert.deepEqual(below(me), ['One.', 'Two.'], 'Redo has both');
    me.undo();
    await quiet();
    await writeOn(me, ['More.']);
  }
});

test('the paragraph is opened again, and taken back', async (t) => {
  const me = await own(t, [], page());
  await me.open('h2');
  await me.key('Enter');
  await me.type('One.');
  await me.key('Escape');
  await me.key('Enter');
  await me.key('z', UNDO);
  await me.key('z', REDO);
  assert.deepEqual([below(me), me.caret()[1]], [['One.'], 'One.'], 'Redo has it still');
  await me.key('z', UNDO);
  await writeOn(me, ['More.']);
});

test('nothing written after it: no paragraph is left behind, and Redo has the old one', async (t) => {
  const me = await own(t, [], page()), before = me.editor.section;
  await me.open('h2');
  await me.key('Enter');
  await me.type('One.');
  await me.key('Enter');
  await me.key('z', UNDO);
  me.editor.focusBlock('p1');
  await quiet();
  assert.deepEqual(me.editor.section, before);
  me.redo();
  await quiet();
  assert.deepEqual(below(me), ['One.']);
});

/** Something between, no article, and another box that crosses the heading's column. */
const UNCERTAIN = /** @type {[string, string, (section: any) => void][]} */ ([
  ['a divider between', 'd1', (section) => {
    section.blocks.push({ type: 'divider', id: 'd1' });
    section.layout.frames.wide.places.d1 = { area: [31, 5, 32, 21] };
    if (section.layout.frames.compact.places) section.layout.frames.compact.places.d1 = { area: [41, 1, 42, 9] };
  }],
  ['no article', 'h2', (section) => { section.layout.article = false; }],
  ['a box across its column', 'h2', (section) => { section.layout.frames.wide.places.img = { area: [30, 14, 34, 24] }; }],
]);
for (const [what, after, change] of UNCERTAIN) test(`${what}: the heading is chosen, and no text opened`, async (t) => {
  const me = await own(t, [], page(change)), before = me.editor.section;
  me.editor.focusBlock('h2');
  await quiet();
  me.editor.apply({ op: 'insert-after', afterId: after, block: { type: 'paragraph', id: 'new', text: '' } }, 'Added');
  await quiet();
  const ids = me.editor.section.blocks.map((/** @type {any} */ { id }) => id);
  assert.equal(ids[ids.indexOf('new') - 1], after, 'the new one stands right below it');
  await me.open('new');
  assert.equal(me.caret()[0], 'new', 'and is written in');
  await me.key('z', UNDO);
  assert.deepEqual(me.editor.section, before);
  assert.deepEqual([me.caret(), me.editor.selected], [['h2'], ['h2']]);
});
