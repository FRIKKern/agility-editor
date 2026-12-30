import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { width, wrap } from './tui-cells.js';
const apply = Reflect.apply, ownKeys = Reflect.ownKeys;

test('a missing column count still sets no limit, and strings wrap as before', () => {
  deepEqual(wrap('one two three', undefined), ['one two three']);
  deepEqual(wrap('one two three four', 8), ['one two', 'three', 'four']);
  deepEqual(wrap('2026-12-10', 5), ['2026-', '12-10']);
  equal(width('café'), 4);
  equal(width('\ud800x'), 2);
  equal(ownKeys(wrap('a b', 1)).length, 3);
});
