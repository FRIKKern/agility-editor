// Filling a block from a field: what the page shows in it goes along whole, nothing leaves the page or loses its
// formatting without a question, and words the block had before it was filled are never taken for its own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILLED, mountFilling, read, state } from '../test-support/filling.mjs';

const field = (/** @type {string} */ name, type = 'string') =>
  ({ name, title: name.toUpperCase(), type: /** @type {any} */ (type) });
const run = (/** @type {string} */ text, /** @type {object[]} */ marks = []) => ({ type: 'text', text, marks });
const line = { type: 'paragraph', content: [run('Boats leave at '), run('six', [{ type: 'italic' }]),
  run(' from the pier', [{ type: 'link', href: 'https://example.org/pier' }])] };
const LINKED = { blocks: [line] };
/** Two paragraphs and bold: more than the paragraph's own editor holds, and all a formatted field does. */
const LONG = { blocks: [line, { type: 'paragraph', content: [run('Bring a coat.', [{ type: 'strong' }])] }] };
const PLAIN = { blocks: [{ type: 'paragraph', content: [run('Hello world')] }] };

for (const { type, words, block } of FILLED) {
  const link = type === 'action', kind = link ? 'url' : 'string';
  const mode = ['quote', 'callout'].includes(type) ? { mode: 'text' } : {};
  const filled = { id: 'b0', type, ...block, binding: { field: 'a', ...mode } };
  const next = link ? '/b' : 'What B says.';

  test(`${type}: a new field takes what the page shows, in one step`, (t) => {
    const ui = mountFilling(t, [{ id: 'b0', type, ...block }]);
    ui.editor.select(['b0']);
    const before = state(ui), seen = read(ui);
    ui.create();
    assert.equal(ui.asked(), '');
    assert.equal(ui.editor.values.story, words);
    assert.deepEqual(read(ui), { ...seen, gap: '' }, 'readers see what was there');
    const after = state(ui);
    assert.equal(ui.editor.undo(), true);
    assert.deepEqual([state(ui), ui.panel.fields], [before, []]);
    assert.equal(ui.editor.undo(), false, 'there was only the one step');
    ui.editor.redo();
    assert.deepEqual([state(ui), ui.panel.fields.length], [after, 1]);
  });

  test(`${type}: from an empty field to another, it brings no words nobody saw`, async (t) => {
    for (const values of [{}, { b: next }]) {
      const ui = mountFilling(t, [filled, { ...filled, id: 'b1', binding: { field: 'b', ...mode } }],
        { fields: [field('a', kind), field('b', kind)], values });
      ui.editor.select(['b0']);
      await ui.pick('b');
      assert.equal(ui.asked(), '');
      assert.deepEqual([ui.block().binding.field, ui.editor.values], ['b', values]);
    }
  });

  test(`${type}: from a field with words, the question is about those`, async (t) => {
    const now = link ? '/now' : 'What A says.';
    const ui = mountFilling(t, [filled], { fields: [field('a', kind), field('b', kind)], values: { a: now, b: next } });
    ui.editor.select(['b0']);
    await ui.pick('b');
    for (const said of [now, next]) assert.ok(ui.asked().includes(said.replace(/\.$/, '')), ui.asked());
    ui.click('Overwrite with this block');
    assert.deepEqual(ui.editor.values, { a: now, b: now });
  });

  test(`${type}: Stop filling keeps what the page shows, and nothing else changes`, (t) => {
    const ui = mountFilling(t, [filled, { ...filled, id: 'b1' }], { fields: [field('a', kind)], values: { a: next } });
    ui.editor.select(['b0']);
    const before = state(ui), seen = read(ui), other = read(ui, 'b1');
    ui.click('Stop filling this block');
    assert.equal(ui.block().binding, undefined);
    assert.deepEqual([read(ui), read(ui, 'b1'), ui.editor.values], [seen, other, { a: next }]);
    assert.equal(ui.editor.undo(), true);
    assert.deepEqual(state(ui), before, 'one step');
  });
}

for (const [name, body] of /** @type {[string, any][]} */ ([['italic and a link', LINKED], ['two paragraphs', LONG]])) {
  test(`a paragraph with ${name} goes whole into another formatted field`, async (t) => {
    const fields = [field('a', 'portableDoc'), field('b', 'portableDoc')];
    const bound = { id: 'b0', type: 'paragraph', text: 'Before', binding: { field: 'a', mode: 'rich' } };
    const own = { id: 'b0', type: 'paragraph', content: body };
    for (const [block, values] of /** @type {[any, object][]} */ ([[bound, { a: body }], [own, {}],
      [bound, { a: body, b: PLAIN }]])) {
      const ui = mountFilling(t, [block], { fields, values });
      ui.editor.select(['b0']);
      const shown = ui.canvas().innerHTML;
      await ui.pick('b');
      if ('b' in values) ui.click('Overwrite with this block');
      else assert.equal(ui.asked(), '');
      assert.deepEqual(ui.editor.values.b, body, 'untouched');
      assert.equal(ui.canvas().innerHTML, shown, 'and the page shows the same');
    }
    const made = mountFilling(t, [own]);
    made.editor.select(['b0']);
    made.create('portableDoc');
    assert.deepEqual(made.editor.values.story, body, 'and into a new one');
    made.click('Stop filling this block');
    assert.deepEqual([made.asked(), made.block()], ['', own], 'the block still holds it all, so nothing to ask');
  });

  test(`a paragraph with ${name} asks before a plain field takes its words without the formatting`, async (t) => {
    const block = { id: 'b0', type: 'paragraph', content: body };
    const plain = mountFilling(t, [block], { fields: [field('a')] });
    plain.editor.select(['b0']);
    const before = state(plain);
    await plain.pick('a');
    assert.equal(plain.asked(), '“A” keeps plain words. This block’s italics, links or separate paragraphs '
      + 'don’t go with them.');
    assert.deepEqual(state(plain), before, 'nothing has gone yet');
    plain.click('Cancel');
    assert.deepEqual(state(plain), before);
    plain.create('string');
    assert.match(plain.asked(), /^“Story” keeps plain words\./);
    plain.click('Fill anyway');
    assert.equal(plain.editor.values.story, `Boats leave at six from the pier${body === LONG ? ' Bring a coat.' : ''}`);
    assert.equal(plain.editor.undo(), true);
    assert.deepEqual(state(plain), before, 'one step');
  });
}

test('a plain paragraph is offered every field, also once Edit paragraph has saved it', async (t) => {
  const offered = (/** @type {any} */ ui) => ui.get('ui-select[aria-label="Document field"]').items
    .map((/** @type {any} */ { value }) => value);
  for (const block of [{ text: 'Hello' }, { content: PLAIN }, { content: LINKED }]) {
    const ui = mountFilling(t, [{ id: 'b0', type: 'paragraph', ...block }],
      { fields: [field('a'), field('b', 'text'), field('c', 'portableDoc')] });
    ui.editor.select(['b0']);
    assert.deepEqual(offered(ui), ['a', 'b', 'c']);
    if (block.content !== PLAIN) continue;
    await ui.pick('a');
    assert.deepEqual([ui.asked(), ui.editor.values], ['', { a: 'Hello world' }]);
  }
});

test('Stop filling asks first about formatting the block can’t hold', (t) => {
  const block = { id: 'b0', type: 'paragraph', text: 'As it was.', binding: { field: 'a', mode: 'rich' } };
  const ui = mountFilling(t, [block], { fields: [field('a', 'portableDoc')], values: { a: LONG } });
  ui.editor.select(['b0']);
  const before = state(ui);
  ui.click('Stop filling this block');
  assert.equal(ui.asked(), 'This block can’t keep the formatting of “A” by itself. It goes back to '
    + '“As it was”. “A” keeps its words.');
  assert.deepEqual(state(ui), before);
  ui.click('Stop filling anyway');
  assert.equal(ui.block().binding, undefined);
  ui.editor.undo();
  assert.deepEqual(state(ui), before);
});

test('words from a formatted field are kept as the page shows them, with no space added', (t) => {
  for (const [type, key] of [['quote', 'text'], ['callout', 'text']]) {
    const block = { id: 'b0', type, [key]: 'Before', binding: { field: 'a', mode: 'rich' } };
    const ui = mountFilling(t, [block], { fields: [field('a', 'portableDoc')], values: { a: PLAIN } });
    ui.editor.select(['b0']);
    ui.click('Stop filling this block');
    assert.equal(ui.block()[key], 'Hello world', type);
  }
});

test('a field that can’t hold what the block shows asks before the block leaves the page', async (t) => {
  const ui = mountFilling(t, [{ id: 'b0', type: 'action', label: 'Boats', href: '#boats' },
    { id: 'b1', type: 'action', label: 'Boats', href: '//example.org' }], { fields: [field('n', 'number')] });
  ui.editor.select(['b0']);
  const before = state(ui);
  await ui.pick('n');
  assert.equal(ui.asked(), '“N” can’t hold what this block shows. Readers don’t see the block until the '
    + 'field has something for it.');
  ui.click('Cancel');
  assert.deepEqual(state(ui), before);
  // A text field holds the link as well; a link no reader gets has nothing to bring, and nothing to lose.
  ui.create('string');
  assert.deepEqual([ui.editor.values, read(ui).href], [{ story: '#boats' }, '#boats']);
  ui.editor.select(['b1']);
  ui.create('url', 'link', 'Link');
  assert.deepEqual([ui.asked(), ui.editor.values], ['', { story: '#boats' }]);
});

test('a refused name says why, and the words stay', (t) => {
  const ui = mountFilling(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 }],
    { values: { story: 'Taken' } });
  ui.editor.select(['b0']);
  const before = state(ui);
  ui.create();
  assert.match(ui.panel.host.textContent, /That name already holds a value or binding\. Choose another name\./);
  assert.deepEqual(state(ui), before);
});

test('Undo and Redo of a new field with nothing in it take out and bring back the field, and leave no value', (t) => {
  const ui = mountFilling(t, [{ id: 'b0', type: 'heading', heading: '', level: 1 }]);
  ui.editor.select(['b0']);
  const before = state(ui);
  ui.create();
  const after = state(ui);
  assert.deepEqual([ui.panel.fields.length, after.values], [1, {}]);
  assert.equal(ui.editor.undo(), true);
  assert.deepEqual([ui.panel.fields, ui.editor.fields, state(ui)], [[], [], before]);
  assert.equal(ui.editor.redo(), true);
  assert.deepEqual([ui.panel.fields, state(ui)], [[{ name: 'story', title: 'Story', type: 'string' }], after]);
});
