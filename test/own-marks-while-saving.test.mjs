// What isn't the author's own step, coming in the middle of one while the page is saved: the host's read-only, an
// answer, another page, someone else's edit, a redraw. Agility's own page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const LAST = 'Another paragraph';

/** "One" is on its way to the server, and its paragraph has the focus. @param {any} t @param {any} [also] */
async function during(t, also) {
  const page = await own(t, [{ id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) }], also);
  await page.open('h1');
  await page.key('Enter');
  await page.type('One');
  await page.key('Escape');
  assert.equal(page.waiting(), 1);
  return { ...page, doc: page.editor.ownerDocument };
}

test('read-only set by the host during a save stops new edits at once, and stays when the save ends', async (t) => {
  const { editor, open, type, key, settle, words, stored, warns, caret, box } = await during(t);
  await open('p1');
  await type('!');
  editor.readOnly = true;
  assert.equal(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'No' } }), false);
  editor.undo();
  await key('Escape');
  assert.deepEqual([words(), caret()[1]], [['Draft', 'One', LAST], `${LAST}!`], 'the words stay in the open text');
  await settle();
  assert.deepEqual([editor.readOnly, editor.hasAttribute('readonly')], [true, true], 'it is the host’s to lift');
  assert.equal(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'No' } }), false);
  assert.deepEqual([words(), warns()], [['Draft', 'One', LAST], true], 'and count as not saved');
  assert.deepEqual(stored(), editor.section, 'what was on its way is stored');
  editor.readOnly = false;
  box().focus();
  await key('Escape');
  await settle();
  assert.deepEqual([stored().blocks.at(-1).text, warns(), editor.readOnly], [`${LAST}!`, false, false]);
});

test('a step finished during a save, before the host’s read-only, is stored too', async (t) => {
  const { editor, open, type, key, settle, words, stored, warns } = await during(t);
  await open('p1');
  await type('!');
  await key('Escape');
  editor.readOnly = true;
  assert.equal(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'No' } }), false);
  await settle();
  assert.deepEqual(words(), ['Draft', 'One', `${LAST}!`]);
  assert.deepEqual([stored(), warns(), editor.hasAttribute('readonly')], [editor.section, false, true]);
});

test('read-only lifted by the host during a save changes nothing about the save', async (t) => {
  const { editor, settle, stored } = await during(t);
  editor.readOnly = true;
  editor.readOnly = false;
  assert.equal(editor.readOnly, true, 'the save goes on');
  assert.equal(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Yes' } }), true);
  await settle();
  assert.deepEqual([stored(), editor.readOnly], [editor.section, false]);
});

test('a block being moved with Space and the arrows is left alone by the answers, and saved when it is dropped',
  async (t) => {
    const { editor, key, open, type, answer, settle, stored, waiting } = await during(t);
    await open('p1');
    await type('!');
    await key('Escape');
    const before = structuredClone(editor.section), lifted = () => !!editor.querySelector('[aria-grabbed]');
    await key(' ');
    await key('ArrowRight');
    assert.equal(lifted(), true);
    const shown = structuredClone(editor.section);
    assert.notDeepEqual(shown, before);
    await answer(); // The next save starts.
    assert.deepEqual([lifted(), waiting()], [true, 1]);
    await answer(); // And ends.
    assert.deepEqual([lifted(), waiting(), stored()], [true, 0, before], 'a move that isn’t finished isn’t stored');
    assert.deepEqual(editor.section, shown);
    await key('Escape');
    await settle();
    assert.deepEqual([editor.section, stored()], [before, before], 'put back');
    await key(' ');
    await key('ArrowRight');
    await key(' ');
    await settle();
    assert.deepEqual([stored(), editor.section], [shown, shown], 'dropped');
  });

for (const how of ['', '500', 'conflict']) test(`an answer to a page that is no longer open is dropped (${how || 'saved'})`,
  async (t) => {
    const { doc, editor, open, type, key, answer, fail, waiting, words, warns } = await during(t);
    await open('p1');
    await type('!');
    await key('Escape');
    const next = initialPage().sections[0];
    next.blocks[0].text = 'Another page';
    editor.section = structuredClone(next);
    const { rev } = editor;
    fail(how);
    await answer();
    fail('');
    assert.deepEqual([editor.section, editor.rev, waiting()], [next, rev, 0], 'and it starts no other save');
    assert.deepEqual([doc.getElementById('draft-error').textContent, editor.hasAttribute('draft-unsaved'), warns()],
      ['', false, false]);
    assert.equal(editor.readOnly, false, 'the page can be written in');
    await open('p1');
    await type('?');
    await key('Escape');
    assert.deepEqual([words(), waiting()], [['Another page', `${LAST}?`], 1]);
  });

/** @param {any} at @param {string} type @param {string} data */
const compose = async (at, type, data) => {
  at.dispatchEvent(new view.CompositionEvent(type, { data, bubbles: true }));
  await new Promise((done) => { setTimeout(done, 2); });
};

test('a letter being composed is finished in its text: no answer or redraw closes it, and leaving waits for it',
  async (t) => {
    const { doc, editor, open, type, answer, settle, box, words } = await during(t);
    await open('p1');
    await type(' k');
    const at = box();
    await compose(at, 'compositionstart', '');
    at.value = `${LAST} か`;
    await answer();
    editor.fields = [{ name: 'place', title: 'Place', type: 'text' }]; // Titles are drawn on the canvas.
    editor.setAttribute('frame', 'compact');
    await quiet();
    assert.deepEqual([box() === at, at.isConnected, at.value], [true, true, `${LAST} か`]);
    at.value = `${LAST} 蚊`;
    await compose(at, 'compositionend', '蚊');
    await quiet();
    assert.equal(words().at(-1), `${LAST} 蚊`, 'the redraw that waited takes the whole word');
    assert.equal(doc.querySelector('[data-slot=agility-canvas]').dataset.frame ?? editor.frame, 'compact');
    await settle();
  });

test('another page may take the place of a text with a letter being composed', async (t) => {
  const { editor, open, type, box, settle, words, doc } = await during(t);
  await open('p1');
  await type(' k');
  await settle();
  await compose(box(), 'compositionstart', '');
  editor.section = initialPage().sections[0];
  await quiet();
  assert.deepEqual([words(), doc.querySelector('[data-slot=agility-text]')], [['Draft', LAST], null]);
});

test('an edit from someone else leaves the words in a field beside the canvas alone', async (t) => {
  /** @type {any[]} */ const streams = [];
  Object.assign(view, { EventSource: class { constructor() { streams.push(this); } close() {} } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const { doc, editor, settle, words } = await during(t, { watch: true });
  await settle();
  const { rev } = editor;
  const theirs = async () => {
    streams.at(-1).onmessage({ data: JSON.stringify({ prevRev: rev, rev: `${rev}1`, actor: 'agent', start: false,
      patch: { op: 'patch-block', id: editor.selected[0], set: { text: 'Theirs' } } }) });
    await new Promise((done) => { setTimeout(done, 2); });
  };
  const field = [...doc.querySelectorAll('[data-slot=agility-block-inspector] [name=text]')]
    .find((/** @type {any} */ input) => !input.closest('[hidden]'));
  field.focus();
  field.value = 'Mine';
  field.dispatchEvent(new view.Event('input', { bubbles: true }));
  await theirs();
  assert.deepEqual([field.value, words()], ['Mine', ['Draft', 'One', LAST]]);
  field.blur();
  await quiet();
  assert.deepEqual(words(), ['Draft', 'Mine', LAST]);
});

test('Undo in the toolbar is ready after a new visit, for a step written during a save', async (t) => {
  const { open, type, key, settle, reopened, stored, doc } = await during(t);
  await open('p1');
  await type('!');
  await key('Escape');
  await settle();
  assert.deepEqual(await reopened(), ['Draft', 'One', `${LAST}!`]);
  const undo = /** @type {any} */ (doc.querySelector('ui-button[aria-label="Undo"] [data-slot=button]'));
  assert.equal(undo.hasAttribute('data-disabled'), false);
  undo.click();
  await settle();
  assert.deepEqual(stored().blocks.map((/** @type {any} */ block) => block.text), ['Draft', 'One', LAST]);
});
