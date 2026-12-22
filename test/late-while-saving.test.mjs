// What was asked for in a panel, or arrives from someone else, while the page is being saved: it never reaches words
// the author wrote after it. Agility's own page, with the block's fields beside the canvas.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const LAST = 'Another paragraph';

/** What the page follows someone else's edits with. @param {any} t @param {unknown} EventSource */
function mock(t, EventSource) {
  Object.assign(view, { EventSource });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
}

/** "One" is on its way to the server, and its paragraph has the focus. @param {any} t @param {any} [also] */
async function during(t, also) {
  const page = await own(t, [{ id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) }], also);
  const doc = page.editor.ownerDocument, window = doc.defaultView;
  await page.open('h1');
  await page.key('Enter');
  await page.type('One');
  await page.key('Escape');
  assert.equal(page.waiting(), 1);
  const panel = doc.querySelector('[data-slot=agility-block-inspector]');
  const field = (/** @type {string} */ name) => [...panel.querySelectorAll(`[name=${name}]`)]
    .find((input) => !input.closest('[hidden]'));
  const fill = async (/** @type {string} */ name, /** @type {string} */ value) => {
    field(name).focus();
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('input', { bubbles: true }));
    await quiet();
  };
  const agree = async (/** @type {string[]} */ want) => {
    await page.settle();
    assert.deepEqual(page.words(), want);
    assert.deepEqual(page.stored(), page.editor.section);
    assert.deepEqual([page.unsaved(), page.warns()], [false, false]);
  };
  return { ...page, doc, window, panel, field, fill, agree };
}

test('words applied beside the canvas during a save, and then writing in the same paragraph', async (t) => {
  const { editor, fill, open, key, type, answer, words, caret, agree } = await during(t);
  await fill('text', 'Two');
  /** @type {HTMLElement} */ (view.document.activeElement).blur();
  await open(editor.selected[0]);
  await type(' and three');
  await answer();
  await type(', four');
  assert.equal(caret()[1], 'Two and three, four', 'the open text stays, with what was applied in it');
  await key('Escape');
  assert.deepEqual(words(), ['Draft', 'Two and three, four', LAST]);
  await agree(['Draft', 'Two and three, four', LAST]);
});

test('words applied beside the canvas during a save, and then writing in another paragraph', async (t) => {
  const { fill, open, key, type, answer, caret, agree } = await during(t);
  await fill('text', 'Two');
  await open('p1');
  await type('!');
  await answer();
  await type('!');
  assert.deepEqual(caret().slice(0, 2), ['p1', `${LAST}!!`]);
  await key('Escape');
  await agree(['Draft', 'Two', `${LAST}!!`]);
});

test('Delete block beside the canvas works during a save', async (t) => {
  const { panel, agree } = await during(t);
  panel.querySelector('ui-button[aria-label="Delete block"] [data-slot=button]').click();
  await agree(['Draft', LAST]);
});

test('Row beside the canvas takes numbers during a save', async (t) => {
  const { panel, field } = await during(t);
  panel.querySelector('[data-slot=agility-place-toggle] [data-slot=button]').click();
  assert.equal(field('row').readOnly, false);
});

for (const writes of [true, false]) test(`an edit from someone else while a text is open, ${writes ? 'with' : 'without'}
  words written in it`.replace(/\s+/g, ' '), async (t) => {
  /** @type {any[]} */ const streams = [];
  mock(t, class { constructor(/** @type {string} */ url) { streams.push(Object.assign(this, { url })); } close() {} });
  const { open, type, key, settle, caret, words, editor } = await during(t, { watch: true });
  await settle();
  const { rev } = editor;
  const theirs = async () => {
    streams.at(-1).onmessage({ data: JSON.stringify({ prevRev: rev, rev: `${rev}1`, actor: 'agent', start: false,
      patch: { op: 'patch-block', id: 'p1', set: { text: 'Theirs' } } }) });
    await quiet();
  };
  await open('h1');
  if (writes) await type(' mine');
  const before = streams.length;
  await theirs();
  if (writes) await type(' too');
  assert.deepEqual(caret().slice(0, 2), ['h1', writes ? 'Draft mine too' : 'Draft'], 'the open text stays');
  assert.equal(words().at(-1), LAST);
  await key('Escape');
  await new Promise((done) => { setTimeout(done, 5); });
  if (writes) return assert.equal(words()[0], 'Draft mine too');
  assert.deepEqual([streams.length, streams.at(-1).url], [before + 1, `/api/draft/events?after=${rev}`]);
  await theirs();
  assert.deepEqual([words().at(-1), editor.rev], ['Theirs', `${rev}1`], 'it comes once the text is closed');
});
