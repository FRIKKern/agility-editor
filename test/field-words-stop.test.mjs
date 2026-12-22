// A block that stops being filled keeps what the page shows, and touches nothing else that shows the same field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWords, read, state } from '../test-support/field-words.mjs';

test('Stop filling one block leaves the others that show the field as they were', async (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'heading', heading: 'Harbour notes', level: 1 },
    { id: 'b1', type: 'paragraph', text: 'More.' }, { id: 'b2', type: 'quote', text: 'Still here.' }]);
  ui.editor.select(['b0']);
  ui.create();
  for (const id of ['b1', 'b2']) {
    ui.editor.select([id]);
    await ui.pick('story');
    ui.click('Keep existing value');
  }
  const others = ['b0', 'b2'].map((id) => [structuredClone(ui.block(id)), read(ui, id)]), { values } = state(ui);
  ui.editor.select(['b1']);
  ui.click('Stop filling this block');
  assert.equal(ui.block('b1').text, 'Harbour notes');
  assert.deepEqual(['b0', 'b2'].map((id) => [ui.block(id), read(ui, id)]), others);
  assert.deepEqual(ui.editor.values, values, 'nor is the field');
  // From here the block is on its own: a change to the field no longer reaches it.
  ui.editor.select(['b0']);
  ui.type(ui.box(), 'Night at the harbour');
  ui.key(ui.box(), 'Enter');
  assert.deepEqual(['b0', 'b1', 'b2'].map((id) => read(ui, id).canvas.includes('Night at the harbour')),
    [true, false, true]);
});

test('Stop filling keeps italic and links, and asks first about formatting the block can’t hold', (t) => {
  const run = (/** @type {string} */ text, /** @type {object[]} */ marks) => ({ type: 'text', text, marks });
  const line = { type: 'paragraph', content: [run('Boats leave at ', []), run('six', [{ type: 'italic' }]),
    run(' from the pier', [{ type: 'link', href: 'https://example.org/pier' }])] };
  const fields = [{ name: 'body', title: 'Body', type: /** @type {const} */ ('portableDoc') }];
  const block = { id: 'b0', type: 'paragraph', text: 'As it was.', binding: { field: 'body', mode: 'rich' } };
  const ui = mountWords(t, [block], { fields, values: { body: { blocks: [line] } } });
  ui.editor.select(['b0']);
  const shown = ui.canvas().querySelector('p').innerHTML;
  assert.match(shown, /<em>six<\/em>.*href="https:\/\/example\.org\/pier"/);
  ui.click('Stop filling this block');
  assert.equal(ui.block().binding, undefined);
  assert.equal(ui.canvas().querySelector('p').innerHTML, shown);

  const two = mountWords(t, [block], { fields, values: { body: { blocks: [line, line] } } });
  two.editor.select(['b0']);
  const before = state(two);
  two.click('Stop filling this block');
  const asked = two.get('[aria-label="Formatting this block can’t keep"] p').textContent;
  assert.equal(asked, 'This block can’t keep the formatting '
    + 'of “Body” by itself. It goes back to “As it was”. “Body” keeps its words.');
  assert.deepEqual(state(two), before, 'nothing has gone yet');
  two.click('Cancel');
  assert.deepEqual(state(two), before);
  two.click('Stop filling this block');
  two.click('Stop filling anyway');
  assert.equal(two.block().binding, undefined);
  assert.equal(two.editor.undo(), true);
  assert.deepEqual(state(two), before);
});

test('a quote filled before its binding named a mode shows the words written in its field, and keeps them', (t) => {
  const fields = [{ name: 'saying', title: 'Saying', type: /** @type {const} */ ('string') }];
  const quote = { type: 'quote', text: 'Its own words.', binding: { field: 'saying' } };
  const ui = mountWords(t, [{ id: 'b0', ...quote }, { id: 'b1', ...quote }], { fields });
  ui.editor.select(['b0']);
  const before = state(ui);
  ui.type(ui.box(), 'The sea sets the clock.');
  ui.click('Save words');
  for (const id of ['b0', 'b1']) assert.match(read(ui, id).canvas, /The sea sets the clock\./, id);
  assert.equal(ui.editor.undo(), true);
  assert.deepEqual(state(ui), before, 'one step');
  ui.editor.redo();
  ui.click('Stop filling this block');
  assert.equal(ui.block().text, 'The sea sets the clock.');
});
