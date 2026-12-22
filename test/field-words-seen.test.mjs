// A filled block still stores the words it had before. They are on no surface, so the panel never takes them for the
// block's own; and what an author typed is neither lost during a save nor left behind after Undo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownValue } from '../src/chrome/filled-block.js';
import { FILLED, mountWords, read, state } from '../test-support/field-words.mjs';

for (const { type, block, next = 'What B says.' } of FILLED) {
  const link = type === 'action', kind = link ? 'url' : 'string';
  const fields = ['a', 'b'].map((name) => ({ name, title: name.toUpperCase(), type: /** @type {any} */ (kind) }));
  const mode = ['quote', 'callout'].includes(type) ? { mode: 'text' } : {};
  const filled = { id: 'b0', type, ...block, binding: { field: 'a', ...mode } };

  test(`${type}: moved from an empty field to another empty one, it brings no words nobody saw`, async (t) => {
    const ui = mountWords(t, [filled, { ...filled, id: 'b1', binding: { field: 'b', ...mode } }], { fields });
    ui.editor.select(['b0']);
    await ui.pick('b');
    assert.equal(ui.block().binding.field, 'b');
    assert.deepEqual(ui.editor.values, {}, 'nothing is put in the field, or shown by the other block');
    assert.equal(ui.document.activeElement, ui.box(), 'the author writes the words instead');
  });

  test(`${type}: moved from an empty field to one with words, it shows them without a question`, async (t) => {
    const ui = mountWords(t, [filled], { fields, values: { b: next } });
    ui.editor.select(['b0']);
    await ui.pick('b');
    assert.equal(ui.get('[aria-label="Existing field content"] p'), null);
    assert.equal(ui.block().binding.field, 'b');
    assert.deepEqual(ui.editor.values, { b: next });
    assert.equal(read(ui).gap, '');
  });

  test(`${type}: moved from a field with words, those are what the question is about`, async (t) => {
    const now = link ? '/now' : 'What A says.';
    const ui = mountWords(t, [filled], { fields, values: { a: now, b: next } });
    ui.editor.select(['b0']);
    await ui.pick('b');
    const asked = ui.get('[aria-label="Existing field content"] p').textContent;
    assert.ok(asked.includes(now.replace(/\.$/, '')) && asked.includes(next.replace(/\.$/, '')), asked);
    ui.click('Overwrite with this block');
    assert.deepEqual(ui.editor.values, { a: now, b: now });
  });
}

test('a link no reader gets does not go into a field, as Link URL would refuse it', (t) => {
  for (const href of ['//example.org', 'https://user:pass@example.org', 'javascript:alert(1)', 'www.example.org']) {
    assert.equal(ownValue({ id: 'x', type: 'action', label: 'Boats', href }, 'url'), undefined, href);
  }
  assert.equal(ownValue({ id: 'x', type: 'action', label: 'Boats', href: '#' }, 'url'), '#');
  const ui = mountWords(t, [{ id: 'b0', type: 'action', label: 'Boats', href: '//example.org' }]);
  ui.editor.select(['b0']);
  ui.create();
  assert.deepEqual([ui.editor.values, ui.box().value], [{}, '']);
});

test('each change made while a save runs is saved, in turn', async (t) => {
  const ui = mountWords(t, ['b0', 'b1', 'b2'].map((id) => ({ id, type: 'heading', heading: id, level: 1 })));
  for (const id of ['b0', 'b1', 'b2']) {
    ui.editor.select([id]);
    ui.create(`f_${id}`, `Field ${id}`);
  }
  // The shell locks the editor for each save. Its lock is what `settle` lifts, one save at a time.
  const lock = () => { ui.editor.readOnly = true; };
  ui.editor.addEventListener('bp-agility:ops', lock);
  const settle = async () => {
    ui.editor.readOnly = false;
    ui.panel.sync();
    await Promise.resolve();
  };
  const write = (/** @type {string} */ id, /** @type {string} */ words) => {
    ui.editor.select([id]);
    ui.type(ui.box(), words);
    ui.box().dispatchEvent(new ui.window.Event('blur'));
  };
  write('b0', 'One');
  write('b1', 'Two');
  write('b2', 'Three');
  write('b1', 'Two, again');
  ui.editor.select(['b2']);
  assert.equal(ui.box().value, 'Three', 'what waits is what the box shows');
  const unsaved = () => ui.get('[data-slot=agility-field-words]').getAttribute('data-agility-unsaved');
  assert.deepEqual([ui.editor.values.f_b0, ui.editor.values.f_b1, unsaved()], ['One', 'b1', 'true']);
  for (let i = 0; i < 3; i++) await settle();
  assert.deepEqual(Object.values(ui.editor.values), ['One', 'Two, again', 'Three']);
  assert.equal(unsaved(), 'false');
});

test('Undo of a new field takes the text its box would not save, and a field of that name starts clean', (t) => {
  const ui = mountWords(t, [{ id: 'b0', type: 'action', label: 'Boats', href: '#boats' },
    { id: 'b1', type: 'heading', heading: 'Notes', level: 1 }]);
  const unsaved = () => ui.get('[data-slot=agility-field-words]').getAttribute('data-agility-unsaved');
  for (const leave of [true, false]) {
    ui.editor.select(['b0']);
    ui.create('link', 'Link');
    ui.type(ui.box(), 'www.example.org');
    ui.box().dispatchEvent(new ui.window.Event('blur'));
    if (leave) ui.editor.select(['b1']);
    assert.equal(unsaved(), 'true');
    assert.equal(ui.editor.undo(), true);
    assert.equal(unsaved(), 'false', 'leaving the page asks about nothing');
    ui.editor.select(['b0']);
    ui.create('link', 'Link');
    assert.equal(ui.box().value, '#boats');
    ui.editor.undo();
  }
});

test('the note says all that holds: a fallback, the other blocks, and the words Stop filling brings back', (t) => {
  const binding = { field: 'a', fallback: 'For now' };
  const heading = { type: 'heading', level: 1, heading: 'Before' };
  const fields = [{ name: 'a', title: 'A', type: /** @type {const} */ ('string') },
    { name: 'n', title: 'N', type: /** @type {const} */ ('number') }];
  const ui = mountWords(t, [{ id: 'b0', ...heading, binding }, { id: 'b1', ...heading, binding },
    { id: 'b2', type: 'counter', binding: { field: 'n', mode: 'value' } }], { fields });
  ui.editor.select(['b0']);
  assert.equal(ui.note(), 'Write the words here. Until then this block shows “For now”. '
    + 'They show in this block and in one other block.');
  ui.editor.select(['b2']);
  assert.equal(ui.boxShown(), false, 'no text box for a number');
  const old = mountWords(t, [{ id: 'b0', ...heading, binding: { field: 'a' } }], { fields });
  old.editor.select(['b0']);
  assert.equal(old.note(), 'Write the words here. Readers don’t see this block until you do. '
    + 'Stop filling brings back “Before”.');
  const before = state(old);
  old.click('Stop filling this block');
  assert.equal(old.canvas().textContent, 'Before');
  old.editor.undo();
  assert.deepEqual(state(old), before);
});
