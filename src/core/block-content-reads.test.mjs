import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOUND_BLOCK } from '../ops/remove-block.js';
import { blockDeleteLock, blockEditLabel, fieldSource, patchSet } from './block-content.js';

const heading = { type: 'heading', id: 'h', heading: 'Harbour notes', level: 2 };

/** Runs `run` with `key` planted on `owner` as own data, then puts back what was there. */
function planted(owner, key, value, run) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, enumerable: false, configurable: true });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** An enumerable getter on `record` that counts its runs. */
function getter(record, key, value, runs) {
  return Object.defineProperty(record, key, { get: () => (runs.count++, value), enumerable: true });
}

test('values planted on Object.prototype never lock, bind or pick a key', () => {
  assert.equal(planted(Object.prototype, 'readOnly', true, () => blockDeleteLock(heading, {})), '');
  assert.equal(planted(Object.prototype, 'onlyBlock', true, () => blockDeleteLock(heading)), '');
  assert.equal(planted(Object.prototype, 'binding', { field: 'x' }, () => blockDeleteLock(heading, {})), '');
  assert.equal(blockDeleteLock({ ...heading, binding: { field: 'x' } }, {}), BOUND_BLOCK);
  assert.deepEqual(planted(Object.prototype, 'text', 'planted',
    () => patchSet({ type: 'callout', id: 'c', content: 'B' }, 'body', 'v')), { content: 'v' });
  assert.equal(planted(Object.prototype, 'level', 5, () => fieldSource({ type: 'heading', id: 'h' }, 'level')), '2');
  for (const key of ['readOnly', 'onlyBlock', 'binding', 'text', 'level']) {
    assert.equal(Object.hasOwn(Object.prototype, key), false);
  }
});

test('getters are never run: not in options, a set, a block or its slots', () => {
  const runs = { count: 0 };
  assert.equal(blockDeleteLock(heading, getter({}, 'readOnly', true, runs)), '');
  assert.equal(blockEditLabel(heading, getter({ href: '#a' }, 'level', 3, runs)),
    'Changed the link of Heading “Harbour notes”');
  const slots = getter({ body: 'B' }, 'title', 'T', runs);
  assert.deepEqual(patchSet({ type: 'callout', id: 'c', slots }, 'body', 'v'), { slots: { body: 'v' } });
  assert.equal(fieldSource(getter({ type: 'heading', id: 'h' }, 'level', 4, runs), 'level'), '2');
  const shaped = { type: 'heading', id: 'h', level: { toString: () => (runs.count++, '3') } };
  assert.equal(fieldSource(shaped, 'level'), '');
  assert.equal(runs.count, 0);
});
