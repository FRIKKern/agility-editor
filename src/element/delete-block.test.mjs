import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { createM1Page } from '../model/m1-page.js';

function setup(section = createM1Page()) {
  const { el, details, doc } = mount({}, section);
  const canvas = el.querySelector('[data-slot="agility-canvas"]');
  const status = () => el.querySelector('[data-slot="agility-status"]')?.textContent;
  const active = () => doc.activeElement;
  const key = (key, mods = {}) => dispatchFrom(active(), 'keydown', { key, ...mods });
  return { el, details, canvas, status, active, key };
}

test('Delete follows reading order and one undo restores the first block, including both places', () => {
  const original = createM1Page();
  const { el, details, active, key, status } = setup(original);
  el.focusBlock('h1');

  assert.equal(key('Delete').defaultPrevented, true);
  assert.deepEqual(el.section.blocks.map(({ id }) => id), ['p1', 'img', 'a1']);
  assert.equal(el.section.layout.frames.wide.places.h1, undefined);
  assert.equal(el.section.layout.frames.compact.places.h1, undefined);
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(active().dataset.blockId, 'p1');
  assert.equal(status(), 'Block deleted');
  assert.deepEqual(details('ops')[0].ops, [{ op: 'remove-block', id: 'h1', section: 's1', ifRev: '0' }]);

  assert.ok(el.undo());
  assert.deepEqual(el.section, original);
  assert.deepEqual(el.selected, ['h1']);
  assert.equal(active().dataset.blockId, 'h1');
  assert.equal(el.undo(), false, 'deletion makes exactly one history step');
  assert.ok(el.redo());
  assert.equal(active().dataset.blockId, 'p1');
});

test('Backspace focuses the previous block or the canvas when the section is empty', () => {
  const { el, active, key, canvas } = setup();
  el.focusBlock('a1');
  key('Backspace');
  assert.equal(active().dataset.blockId, 'img');
  for (let i = 0; i < 3; i++) key('Backspace');
  assert.deepEqual(el.selected, []);
  assert.deepEqual(el.section.blocks, []);
  assert.equal(active(), canvas);
  assert.ok(el.undo());
  assert.equal(active().dataset.blockId, 'h1');
});

test('deletion respects field bindings, read-only and modified or repeated shortcuts', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'intro' };
  const { el, details, active, key, status } = setup(section);
  el.focusBlock('p1');
  assert.ok(key('Delete').defaultPrevented);
  assert.equal(status(), 'Unbind the block from its field before deleting it.');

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

test('host-bound removal keeps the Patch constraints and preserves the selection until acceptance', async () => {
  const section = createM1Page();
  section.blocks.splice(2, 0, { type: 'paragraph', id: 'extra', text: 'An unplaced block.' });
  const { el, active, key, status } = setup(section);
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
  assert.match(status(), /pinned/);
  assert.deepEqual(submissions, []);

  el.focusBlock('extra');
  key('Delete');
  assert.equal(submissions[0][0].op, 'remove-block');
  assert.equal(active().dataset.blockId, 'extra');
  el.focusBlock('a1');
  settle({ rev: 'host-rev' });
  await Promise.resolve();
  assert.equal(status(), 'Block deleted');
  assert.equal(active().dataset.blockId, 'a1');
  assert.deepEqual(el.selected, ['a1']);
  assert.ok(!el.section.blocks.some(({ id }) => id === 'extra'));
});
