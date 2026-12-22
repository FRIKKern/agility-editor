// A block's words in a field, block type by block type: a new field takes the words that are there, an empty one opens
// the box to write them, a change reaches every block that shows the field, and each thing is one Undo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayBlock, readerGap } from '../src/model/bound-display.js';
import { EMPTY, FILLED, mountWords } from '../test-support/field-words.mjs';

/** What a reader gets from the block: its words and a button's link. */
const read = (/** @type {any} */ ui, id = 'b0') => {
  const shown = /** @type {any} */ (displayBlock(ui.block(id), ui.editor.values, ui.editor.fields));
  return { gap: readerGap(ui.block(id), ui.editor.values, ui.editor.fields).message, href: shown.href,
    canvas: ui.canvas(id).textContent };
};
const state = (/** @type {any} */ { editor }) => structuredClone({ section: editor.section, values: editor.values });

for (const { type, words, block, next = 'New words, just written.' } of FILLED) {
  const link = type === 'action', label = link ? 'Link in Story' : 'Words in Story';

  test(`${type}: a new field takes what the block says, and nothing leaves the page`, (t) => {
    const ui = mountWords(t, [{ id: 'b0', type, ...block }]);
    ui.editor.select(['b0']);
    const before = state(ui), seen = read(ui);
    ui.create();
    assert.equal(ui.editor.values.story, words);
    assert.equal(ui.block().binding.field, 'story');
    assert.deepEqual(read(ui), { ...seen, gap: '' }, 'the reader sees what was there');
    assert.deepEqual([ui.box().value, ui.box().getAttribute('aria-label'), ui.boxShown()], [words, label, true]);
    assert.match(ui.note(), link ? /^Story keeps this link\. Only this block uses it\.$/
      : /^Story keeps these words\. Only this block uses them\.$/);
    const after = state(ui);
    assert.equal(ui.editor.undo(), true);
    assert.deepEqual(state(ui), before, 'one Undo takes back the field and the block');
    assert.deepEqual(ui.panel.fields, []);
    assert.equal(ui.editor.undo(), false, 'and there was only the one step');
    assert.equal(ui.editor.redo(), true);
    assert.deepEqual(state(ui), after);
    assert.equal(ui.panel.fields.length, 1);
  });

  test(`${type}: an empty block's new field opens the box, and the words show once written`, (t) => {
    const ui = mountWords(t, [{ id: 'b0', type, .../** @type {any} */ (EMPTY)[type] }]);
    ui.editor.select(['b0']);
    ui.create();
    assert.equal(ui.document.activeElement, ui.box(), 'the author is already where to write');
    assert.equal(ui.box().value, '', 'never the canvas’s placeholder');
    assert.match(ui.note(), /^(Write the words|Paste the link) here\. Readers don’t see this block until you do\.$/);
    ui.type(ui.box(), next);
    ui.click(link ? 'Save link' : 'Save words');
    assert.equal(ui.editor.values.story, next);
    assert.equal(read(ui).gap, '');
    if (link) assert.equal(read(ui).href, next);
    else assert.ok(read(ui).canvas.includes(next));
    assert.equal(ui.editor.undo(), true);
    assert.equal(ui.editor.values.story, undefined, 'one Undo takes back the words');
    assert.equal(ui.block().binding.field, 'story', 'and leaves the field in place');
  });

  test(`${type}: a change reaches every block that shows the field and says so first; one Undo`, (t) => {
    const ui = mountWords(t, [{ id: 'b0', type, ...block }, { id: 'b1', type, ...block }, { id: 'b2', type, ...block }]);
    ui.editor.select(['b0']);
    ui.create();
    for (const id of ['b1', 'b2']) {
      ui.editor.select([id]);
      ui.panel.host.querySelector('ui-select').value = 'story';
      ui.panel.host.querySelector('ui-select').dispatchEvent(new ui.window.Event('valuechange'));
    }
    return Promise.resolve().then(async () => {
      for (const id of ['b1', 'b2']) {
        ui.editor.select([id]);
        await ui.pick('story');
      }
      assert.match(ui.note(), /A change here also changes 2 other blocks\.$/);
      const before = state(ui);
      ui.type(ui.box(), next);
      ui.box().dispatchEvent(new ui.window.Event('blur'));
      assert.equal(ui.editor.values.story, next, 'leaving the box saves, as in Block content');
      for (const id of ['b0', 'b1', 'b2']) {
        if (link) assert.equal(read(ui, id).href, next, id);
        else assert.ok(read(ui, id).canvas.includes(next), id);
      }
      assert.equal(ui.editor.undo(), true);
      assert.deepEqual(state(ui), before);
    });
  });

  test(`${type}: Stop filling keeps what the page shows, and Undo fills it again`, (t) => {
    const ui = mountWords(t, [{ id: 'b0', type, ...block }]);
    ui.editor.select(['b0']);
    ui.create();
    ui.click('Stop filling this block');
    const { binding: _, ...kept } = ui.block();
    assert.deepEqual(kept, { id: 'b0', type, ...block }, 'unchanged words leave the block as it was saved');
    ui.editor.undo();
    ui.type(ui.box(), next);
    ui.box().dispatchEvent(new ui.window.Event('blur'));
    const shown = read(ui), filled = state(ui);
    ui.click('Stop filling this block');
    assert.equal(ui.block().binding, undefined);
    assert.deepEqual(read(ui), shown, 'the words written in the field stay on the page');
    assert.equal(ui.editor.values.story, next, 'and in the field');
    assert.equal(ui.editor.undo(), true);
    assert.deepEqual(state(ui), filled, 'one step');
  });
}

test('a field that holds other words asks first, naming both, and each answer is one step', async (t) => {
  const fields = [{ name: 'title', title: 'Title', type: /** @type {const} */ ('string') }];
  const ui = mountWords(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 }],
    { fields, values: { title: 'Trail guide' } });
  ui.editor.select(['b0']);
  const before = state(ui), asked = () => ui.get('[aria-label="Existing field content"] p')?.textContent;
  await ui.pick('title');
  assert.equal(asked(), '“Title” already says “Trail guide”. Keep it, and this block shows that instead of '
    + '“Harbour notes”. Overwrite it, and every block filled from “Title” shows “Harbour notes”.');
  assert.deepEqual(state(ui), before, 'nothing has changed yet');
  ui.click('Cancel');
  assert.deepEqual(state(ui), before);
  await ui.pick('title');
  ui.click('Keep existing value');
  assert.equal(read(ui).canvas, 'Trail guide');
  assert.equal(ui.editor.undo(), true);
  assert.deepEqual(state(ui), before);
  await ui.pick('title');
  ui.click('Overwrite with this block');
  assert.equal(ui.editor.values.title, 'Harbour notes');
  assert.equal(ui.editor.undo(), true);
  assert.deepEqual(state(ui), before);
});

test('an empty field picked for a block takes the block’s words', async (t) => {
  const fields = [{ name: 'title', title: 'Title', type: /** @type {const} */ ('string') }];
  const ui = mountWords(t, [{ id: 'b0', type: 'quote', text: 'The sea sets the clock.' }], { fields });
  ui.editor.select(['b0']);
  await ui.pick('title');
  assert.equal(ui.editor.values.title, 'The sea sets the clock.');
  assert.match(read(ui).canvas, /The sea sets the clock\./);
});

test('words left empty or a link that goes nowhere are not saved, and the box says why', (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 },
    { id: 'b1', type: 'action', label: 'Boats', href: '#boats' }]);
  ui.editor.select(['b0']);
  ui.create();
  ui.type(ui.box(), '  ');
  ui.click('Save words');
  assert.equal(ui.error(), 'Write some words, or press Stop filling this block.');
  assert.equal(ui.editor.values.story, 'Harbour notes');
  ui.key(ui.box(), 'Escape');
  assert.deepEqual([ui.box().value, ui.error()], ['Harbour notes', '']);
  ui.editor.select(['b1']);
  ui.create('link', 'Link');
  ui.type(ui.box(), 'www.example.org');
  ui.key(ui.box(), 'Enter');
  assert.equal(ui.error(), 'Add https:// to the start of the address.');
  assert.equal(ui.editor.values.link, '#boats');
  // Left for another block, the address the author typed is still in the box when they come back.
  ui.editor.select(['b0']);
  assert.equal(ui.box().value, 'Harbour notes');
  ui.editor.select(['b1']);
  assert.equal(ui.box().value, 'www.example.org');
});

test('a change made while a save runs waits for it, whichever block is selected by then', async (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 },
    { id: 'b1', type: 'paragraph', text: 'More.' }]);
  ui.editor.select(['b0']);
  ui.create();
  ui.type(ui.box(), 'Written during a save');
  ui.editor.readOnly = true;
  ui.panel.sync();
  assert.equal(ui.box().readOnly, false, 'the author can go on writing');
  ui.box().dispatchEvent(new ui.window.Event('blur'));
  ui.editor.select(['b1']);
  assert.equal(ui.editor.values.story, 'Harbour notes');
  ui.editor.readOnly = false;
  ui.panel.sync();
  await Promise.resolve();
  assert.equal(ui.editor.values.story, 'Written during a save');
});

test('italic and link stay when the words around them change; formatting the box can’t hold is left alone', (t) => {
  const text = (/** @type {string} */ words, /** @type {object[]} */ marks = []) => ({ type: 'text', text: words, marks });
  const body = { blocks: [{ type: 'paragraph', content: [text('Boats leave at '), text('six', [{ type: 'italic' }])] }] };
  const fields = [{ name: 'body', title: 'Body', type: /** @type {const} */ ('portableDoc') }];
  const block = { id: 'b0', type: 'paragraph', binding: { field: 'body', mode: 'rich' } };
  const ui = mountWords(t, [block], { fields, values: { body } });
  ui.editor.select(['b0']);
  assert.equal(ui.box().value, 'Boats leave at six');
  ui.type(ui.box(), 'All boats leave at six');
  ui.click('Save words');
  assert.deepEqual(ui.editor.values.body.blocks[0].content.at(-1), text('six', [{ type: 'italic' }]));
  const two = mountWords(t, [block], { fields, values: { body: { blocks: [...body.blocks, ...body.blocks] } } });
  two.editor.select(['b0']);
  assert.ok(two.box().closest('ui-field').hidden);
  assert.match(two.get('[data-slot=agility-field-words]').textContent, /formatting that can’t be changed here/);
});

test('Enter or a double-click on a filled block leads to its words; a paragraph opens in place', (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 }]);
  ui.editor.select(['b0']);
  ui.create();
  const ask = new ui.window.CustomEvent('bp-agility:edit-block', { bubbles: true, cancelable: true,
    detail: { id: 'b0', label: 'Heading' } });
  assert.equal(ui.canvas().dispatchEvent(ask), false, 'taken here, so Block content’s Level is not opened instead');
  assert.equal(ui.document.activeElement, ui.box());
});

test('only what a field can show is offered: a link for a button, and nothing for a list', (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'action', label: 'Boats', href: '#boats' },
    { id: 'b1', type: 'list', items: [{ text: 'One' }] }]);
  const types = () => ui.get('ui-select[aria-label="Field type"]').items.map((/** @type {any} */ item) => item.value);
  const says = () => ui.get('[data-slot=agility-field-moves]').textContent;
  ui.editor.select(['b0']);
  assert.deepEqual(types(), ['url']);
  assert.equal(says(), 'A field keeps a link that several buttons can use. '
    + 'This button’s link goes into the new field. Its words stay here.');
  ui.editor.select(['b1']);
  assert.equal(ui.get('[data-slot=agility-field-creation]').hidden, true);
});
