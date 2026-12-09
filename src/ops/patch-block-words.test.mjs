import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockBinding } from './block-binding.js';
import { applyBlockPatch } from './patch-block.js';
import { OpRefused } from './place.js';

const raw = (id, set) => ({ op: 'patch-block', id, set });

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

/** Applies `set`, checks the block took it and the inverse restores `old`, then undoes and redoes it. */
function roundTrip(section, op, set, old) {
  const { section: next, inverse } = applyBlockPatch(section, op);
  const expected = structuredClone(section);
  Object.assign(expected.blocks.find((block) => block.id === op.id), set);
  assert.deepEqual(next, expected);
  assert.deepEqual(inverse, { op: 'patch-block', id: op.id, set: old });
  const undo = applyBlockPatch(next, inverse);
  assert.deepEqual(undo.section, section);
  assert.deepEqual(applyBlockPatch(undo.section, undo.inverse).section, next);
}

test('patches a callout\'s title and body and a quote\'s text and attribution where they are read', () => {
  const start = createM1Page();
  start.blocks.push({ id: 'c', type: 'callout', title: 'Take note', text: 'Add a key detail.' },
    { id: 'k', type: 'callout', slots: { body: 'In the slot', tone: 'info' } },
    { id: 'q', type: 'quote', content: 'Said once.', attribution: 'A designer' });
  freeze(start);
  roundTrip(start, raw('c', { title: 'Heads up', text: 'New words.' }), { title: 'Heads up', text: 'New words.' },
    { title: 'Take note', text: 'Add a key detail.' });
  roundTrip(start, raw('c', { title: '' }), { title: '' }, { title: 'Take note' });
  const slots = { body: 'New body', tone: 'info' };
  roundTrip(start, raw('k', { slots }), { slots }, { slots: { body: 'In the slot', tone: 'info' } });
  roundTrip(start, raw('k', { title: 'Added' }), { title: 'Added' }, { title: undefined });
  roundTrip(start, raw('q', { content: 'Said twice.', attribution: '' }), { content: 'Said twice.', attribution: '' },
    { content: 'Said once.', attribution: 'A designer' });
  for (const op of [raw('c', { text: ' ' }), raw('c', { title: 7 }), raw('c', { attribution: 'Only quotes' }),
    raw('k', { slots: { body: '' } }), raw('k', { slots: 'body' }), raw('q', { content: '' }),
    raw('q', { attribution: null }), raw('q', { title: 'Only callouts' })]) {
    assert.throws(() => applyBlockPatch(start, op), OpRefused);
  }
});

test('refuses a raw patch of bound words until the block is unbound', () => {
  const start = createM1Page();
  const binding = { field: 'note' };
  start.blocks.push(
    { id: 'c', type: 'callout', text: '', slots: { body: 'Slot words' }, binding },
    { id: 'q', type: 'quote', content: 'Said once.', binding },
    { id: 'p', type: 'paragraph', text: 'A paragraph.', binding },
  );
  freeze(start);
  for (const id of ['c', 'q', 'p']) {
    assert.throws(() => applyBlockPatch(start, raw(id, { text: 'New words.' })), { code: 'binding' });
  }
  for (const op of [raw('c', { content: 'New' }), raw('c', { slots: { body: 'New' } }), raw('q', { content: 'New' })]) {
    assert.throws(() => applyBlockPatch(start, op), { code: 'binding' });
  }

  const unbound = applyBlockBinding(start, { op: 'clear-block-binding', id: 'c' }).section;
  roundTrip(unbound, raw('c', { text: 'New words.' }), { text: 'New words.' }, { text: '' });
});

test('a callout body patch preserves every other slot', () => {
  const start = createM1Page();
  const slots = { body: 'Old body', tone: 'info', details: { category: 'trail', flags: [true, false] } };
  start.blocks.push({ id: 'c', type: 'callout', slots });
  freeze(start);
  for (const next of [
    { body: 'New body' },
    { ...slots, body: 'New body', tone: 'warning' },
    { ...slots, body: 'New body', extra: undefined },
    { ...slots, body: 'New body', details: { ...slots.details, flags: [false, false] } },
  ]) {
    assert.throws(() => applyBlockPatch(start, raw('c', { slots: next })), { code: 'value' });
  }
  const next = { ...slots, body: 'New body', details: { flags: [true, false], category: 'trail' } };
  roundTrip(start, raw('c', { slots: next }), { slots: next }, { slots });
});
