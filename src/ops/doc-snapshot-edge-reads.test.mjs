// Edges of the path to a section's places that doc-snapshot-read.js walks: past its last member, the walk reads no
// index of its own path list, so an index getter a page plants on Array.prototype never runs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

test('reads no planted index past the places path on a valid, nonempty places record', () => {
  const snapshot = { doc: { sections: [{ id: 's', blocks: [{ id: 'b', type: 'paragraph' }],
    layout: { frames: { wide: { places: { b: { area: [1, 1, 2, 2] } } } } } }] }, version: 2 };
  const expected = encodeDocSnapshot(snapshot);
  const keys = [7, 8];
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  let calls = 0, encoded, migrated;
  try {
    for (let i = 0; i < keys.length; i++) saved[i] = Reflect.getOwnPropertyDescriptor(Array.prototype, keys[i]);
    for (let i = 0; i < keys.length; i++) {
      Reflect.defineProperty(Array.prototype, keys[i], { configurable: true, get() {
        calls++;
        throw new Error('planted index');
      } });
    }
    encoded = encodeDocSnapshot(snapshot);
    migrated = migrateSnapshotVersion(snapshot);
  } finally {
    for (let i = 0; i < keys.length; i++) {
      const slot = saved[i];
      if (slot) Reflect.defineProperty(Array.prototype, keys[i], slot);
      else Reflect.deleteProperty(Array.prototype, keys[i]);
    }
  }
  assert.equal(calls, 0);
  assert.equal(encoded, expected);
  assert.deepEqual(migrated, snapshot);
});
