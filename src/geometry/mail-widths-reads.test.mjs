import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveMailWidths } from './mail-widths.js';

test('a list holds at most 65535 entries, checked before any entry is read', () => {
  const slot = {}, column = (slots) => ({ columns: [{ id: 'intro', slots }] });
  assert.equal(solveMailWidths(column(new Array(65535).fill(slot))).ok, true);
  let reads = 0;
  const many = new Proxy(new Array(65536).fill(slot), {
    getOwnPropertyDescriptor(t, key) {
      if (key !== 'length') reads++;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.throws(() => solveMailWidths(column(many)), { name: 'RangeError', message: /between 0 and 65535 entries/ });
  assert.equal(reads, 0);
});
