// A selection is read as own data: no prototype supplies its section or an id, no getter or proxy trap runs or
// throws past the reader, and a list must be a dense list of strings. Anything else is nothing selected.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copySel } from './select.js';
import { createStack } from './stack.js';

test('select(null) clears the held selection', () => {
  const stack = createStack();
  const sel = { section: 's1', ids: ['a'] };
  stack.select(sel);
  stack.begin('Moved');
  stack.record({ op: 'noop' });
  stack.select(null);
  const step = stack.commit();
  assert.deepEqual(step?.before, sel);
  assert.equal(step?.after, null);
});

test('a string, a non-string id, a stray index-like key or a huge sparse list is no selection', () => {
  assert.equal(copySel(/** @type {any} */ ({ section: 's', ids: 'ab' })), null);
  assert.equal(copySel(/** @type {any} */ ({ section: 's', ids: [1] })), null);
  assert.equal(copySel(/** @type {any} */ ({ section: 1, ids: ['a'] })), null);
  for (const key of ['-1', '1.5', '4294967295']) {
    const ids = ['a'];
    Object.defineProperty(ids, key, { value: 'evil', enumerable: true });
    assert.equal(copySel({ section: 's', ids }), null, key);
  }
  const sparse = ['a'];
  sparse.length = 4294967295;
  assert.equal(copySel({ section: 's', ids: sparse }), null);
  assert.deepEqual(copySel(Object.assign(Object.create(null), { section: 's', ids: ['a', 'b'] })),
    { section: 's', ids: ['a', 'b'] });
});
