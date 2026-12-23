import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { createM1Page } from '../model/m1-page.js';

function setup(section = createM1Page()) {
  const { el, details, doc } = mount({}, section);
  const status = () => el.querySelector('[data-slot="agility-status"]')?.textContent;
  const said = () => el.querySelector('[data-slot="agility-key-note"]')?.textContent;
  const active = () => doc.activeElement;
  const key = (key, mods = {}) => dispatchFrom(active(), 'keydown', { key, ...mods });
  return { el, details, status, said, active, key };
}

test('Delete follows reading order and one undo restores the first block, including both places', () => {
  const original = createM1Page();
  const { el, details, active, key, said } = setup(original);
  el.focusBlock('h1');

  assert.equal(key('Delete').defaultPrevented, true);
  assert.deepEqual(el.section.blocks.map(({ id }) => id), ['p1', 'img', 'a1']);
  assert.equal(el.section.layout.frames.wide.places.h1, undefined);
  assert.equal(el.section.layout.frames.compact.places.h1, undefined);
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(active().dataset.blockId, 'p1');
  assert.match(said(), /^Deleted Heading “.+”\. Undo takes it back\.$/);
  assert.deepEqual(details('ops')[0].ops, [{ op: 'remove-block', id: 'h1', section: 's1', ifRev: '0' }]);

  assert.ok(el.undo());
  assert.deepEqual(el.section, original);
  assert.deepEqual(el.selected, ['h1']);
  assert.equal(active().dataset.blockId, 'h1');
  assert.equal(el.undo(), false, 'deletion makes exactly one history step');
  assert.ok(el.redo());
  assert.equal(active().dataset.blockId, 'p1');
});

test('Backspace on a closed block keeps it selected and explains Delete without making an undo step', () => {
  const { el, active, details, key } = setup();
  el.focusBlock('p1');
  const before = el.section, focus = active();
  for (const mods of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
    assert.equal(key('Backspace', mods).defaultPrevented, false);
  }
  assert.ok(key('Backspace').defaultPrevented);
  assert.deepEqual(el.section, before);
  assert.equal(active(), focus);
  assert.deepEqual(el.selected, ['p1']);
  assert.match(el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '', /kept.*Delete/);
  assert.deepEqual(details('ops'), []);
  assert.equal(el.undo(), false);
});

test('Delete focuses the previous block and refuses to remove the only block', () => {
  const { el, active, details, key, status } = setup();
  el.focusBlock('a1');
  key('Delete');
  assert.equal(active().dataset.blockId, 'img');
  for (let i = 0; i < 3; i++) key('Delete');
  assert.equal(status(), "This is the page's only block. Add another block before deleting it.");
  assert.deepEqual(el.selected, ['h1']);
  assert.deepEqual(el.section.blocks.map(({ id }) => id), ['h1']);
  assert.equal(active().dataset.blockId, 'h1');
  assert.equal(el.apply({ op: 'remove-block', id: 'h1' }), false);
  assert.equal(details('error').at(-1).message, status());
  assert.equal(details('ops').length, 3);
  assert.ok(el.undo());
  assert.equal(active().dataset.blockId, 'p1');
});

test('Delete on a multi-selection announces how to delete one block and preserves the selection', () => {
  const { el, details, key, status } = setup();
  el.focusBlock('h1');
  el.select(['h1', 'p1']);
  assert.ok(key('Delete').defaultPrevented);
  assert.equal(status(), 'Delete works on one block at a time. Select one block to delete it.');
  assert.deepEqual(el.selected, ['h1', 'p1']);
  assert.deepEqual(details('ops'), []);
});

test('deletion respects field bindings, read-only and modified or repeated shortcuts', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'intro' };
  const { el, details, active, key, status } = setup(section);
  el.focusBlock('p1');
  assert.ok(key('Delete').defaultPrevented);
  assert.equal(status(), 'Stop filling this block before deleting it.');
  assert.equal(el.apply({ op: 'remove-block', id: 'p1' }), false);
  assert.deepEqual(details('error').at(-1), { code: 'binding', message: status() });

  el.focusBlock('h1');
  el.readOnly = true;
  assert.ok(key('Backspace').defaultPrevented);
  assert.equal(status(), 'The editor is read-only.');
  el.readOnly = false;
  for (const mods of [{ ctrlKey: true }, { isComposing: true }, { repeat: true }]) {
    assert.equal(key('Delete', mods).defaultPrevented, false);
  }

  assert.deepEqual(el.section, section);
  assert.deepEqual(details('ops'), []);
});

test('Undo can reverse an insertion that brought its own binding through a Patch host', () => {
  const section = createM1Page();
  const { el } = setup(section);
  const submissions = [];
  el.accept = (ops) => { submissions.push(ops); return { rev: String(submissions.length) }; };
  const block = { id: 'bound', type: 'paragraph', text: 'Fallback', binding: { field: 'intro' } };
  assert.ok(el.apply({ op: 'insert-after', afterId: 'p1', block }));
  assert.equal(el.apply({ op: 'remove-block', id: block.id }), false);
  assert.ok(el.undo());
  assert.deepEqual(el.section, section);
  assert.deepEqual(submissions.map(([op]) => op.op), ['insert-after', 'remove-block']);
  assert.ok(el.redo());
  assert.deepEqual(el.section.blocks[2], block);
});

test('host-bound removal keeps the Patch constraints and preserves the selection until acceptance', async () => {
  const section = createM1Page();
  section.blocks.splice(2, 0, { type: 'paragraph', id: 'extra', text: 'An unplaced block.' });
  const { el, active, key, status, said } = setup(section);
  el.docId = 'document';
  /** @type {(value: { rev: string }) => void} */
  let settle = () => assert.fail('No deletion is pending');
  const submissions = [];
  el.accept = (ops) => {
    submissions.push(ops);
    return new Promise((resolve) => { settle = resolve; });
  };
  el.focusBlock('img');
  key('Delete');
  assert.equal(status(), 'Could not delete this block. Image has a custom placement. Clear it before deleting.');
  assert.deepEqual(submissions, []);

  el.focusBlock('extra');
  key('Delete');
  assert.equal(submissions[0][0].op, 'remove-block');
  assert.equal(active().dataset.blockId, 'extra');
  el.focusBlock('a1');
  settle({ rev: 'host-rev' });
  await Promise.resolve();
  assert.match(said(), /^Deleted .+\. Undo takes it back\.$/);
  assert.equal(active().dataset.blockId, 'a1');
  assert.deepEqual(el.selected, ['a1']);
  assert.ok(!el.section.blocks.some(({ id }) => id === 'extra'));
});
