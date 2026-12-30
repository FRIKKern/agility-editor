import { equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { columnStacks } from './mail-columns.js';
import { MAX_STEPS } from './mail-columns-read.js';

const IDS = ['intro', 'left', 'right', 'outro'];

const ownKeys = Reflect.ownKeys;

test('every visit and every key is charged to one budget per call, which a huge input runs past', () => {
  const many = Array.from({ length: MAX_STEPS }, (_, i) => `b${i}`);
  throws(() => columnStacks(many, []), RangeError);
  const column = ['left'], repeated = Array.from({ length: MAX_STEPS / 2 }, () => column);
  throws(() => columnStacks([...IDS], [{ columns: repeated, widths: repeated.map(() => 1) }]), RangeError);
  // A trap's catch never swallows the budget: a key list past it still stops the call.
  const keys = [...many.map((_, i) => String(i)), 'length'];
  const trapped = new Proxy([], {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: (t, key) => key === 'length' ? Reflect.getOwnPropertyDescriptor(t, key)
      : { value: 'x', writable: true, enumerable: true, configurable: true },
  });
  throws(() => columnStacks(trapped, []), RangeError);
  // The budget is per call: two calls each under it both pass.
  const half = Array.from({ length: MAX_STEPS / 4 }, (_, i) => `b${i}`);
  equal(columnStacks(half, []).length, half.length);
  equal(columnStacks(half, []).length, half.length);
});
