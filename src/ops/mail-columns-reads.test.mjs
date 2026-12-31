import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { columnStacks, joinColumnRows } from './mail-columns.js';
import { MAX_STEPS } from './mail-columns-read.js';

const IDS = ['intro', 'left', 'right', 'outro'];
const ROWS = ['<tr>intro</tr>', '<tr>left</tr>', '<tr>right</tr>', '<tr>outro</tr>'];
const band = () => ({ columns: [['left'], ['right']], widths: [248, 248] });
const STACKS = columnStacks([...IDS], [band()]);
const PLAIN = joinColumnRows([...IDS], [...ROWS], []);

const ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;

/** A proxy over `target` that counts each trap by kind and key. @param {object} target
 * @param {Record<string, number>} counts @param {string} name */
function counted(target, counts, name) {
  /** @param {string} key */
  const tick = (key) => { counts[`${name}:${key}`] = (counts[`${name}:${key}`] ?? 0) + 1; };
  return new Proxy(target, {
    get(t, key) { tick(`get ${String(key)}`); return Reflect.get(t, key); },
    getPrototypeOf(t) { tick('proto'); return Reflect.getPrototypeOf(t); },
    ownKeys(t) { tick('keys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) { tick(`own ${String(key)}`); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` defined on `owner`, then puts back what they replaced.
 * @param {object} owner @param {Record<PropertyKey, unknown>} keys @param {() => unknown} body */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = names.map((name) => describe(owner, name));
  try {
    for (const name of names) define(owner, name, { ...describe(keys, name), enumerable: false, configurable: true });
    return body();
  } finally {
    for (let i = names.length - 1; i >= 0; i -= 1) {
      remove(owner, names[i]);
      if (before[i]) define(owner, names[i], before[i]);
    }
  }
}

test('each object is read once per call as own data, with no get, even when it is passed twice', () => {
  for (const run of ['stacks', 'join']) {
    /** @type {Record<string, number>} */ const counts = {};
    const column = counted(['left'], counts, 'column');
    const one = counted({ columns: counted([column, ['right']], counts, 'columns'), widths: [248, 248] }, counts,
      'band');
    const bands = counted([one, one], counts, 'bands');
    const ids = counted([...IDS], counts, 'ids');
    const result = run === 'stacks' ? columnStacks(ids, bands) : joinColumnRows(ids, counted([...ROWS], counts,
      'rows'), bands);
    const twice = joinColumnRows([...IDS], [...ROWS], [band(), band()]);
    deepEqual(result, run === 'stacks' ? ['', '1/0', '1/1', ''] : twice);
    for (const [key, count] of Object.entries(counts)) {
      ok(!key.includes(':get '), `${run} ran get for ${key}`);
      equal(count, 1, `${run} read ${key} ${count} times`);
    }
    for (const key of ['ids:keys', 'bands:keys', 'band:keys', 'columns:keys', 'column:keys', 'column:own 0']) {
      equal(counts[key], 1, `${run} never read ${key}`);
    }
  }
});

test('a getter, setter or inherited value is never run or read', () => {
  let ran = 0;
  const getter = { get columns() { ran += 1; return [['left'], ['right']]; }, widths: [248, 248] };
  deepEqual(columnStacks([...IDS], [getter]), ['', '', '', '']);
  equal(joinColumnRows([...IDS], [...ROWS], [getter]), PLAIN);
  const inherited = Object.create({ columns: [['left'], ['right']], widths: [248, 248] });
  deepEqual(columnStacks([...IDS], [inherited]), ['', '', '', '']);
  const row = [...ROWS];
  define(row, 2, { get() { ran += 1; return 'x'; }, enumerable: true, configurable: true });
  throws(() => joinColumnRows([...IDS], row, [band()]), /rows as a list/);
  equal(ran, 0);
});

test('a hostile, revoked or odd-prototype band is no band, and such ids or rows are refused plainly', () => {
  for (const bad of [hostile(), revoked(), new (class Band {})(), Object.assign(new Map(), band())]) {
    deepEqual(columnStacks([...IDS], [bad, band()]), STACKS);
    equal(joinColumnRows([...IDS], [...ROWS], [bad]), PLAIN);
    deepEqual(columnStacks([...IDS], bad), ['', '', '', '']);
    throws(() => columnStacks(bad, [band()]), (error) => error instanceof TypeError && /block ids/.test(error.message));
    throws(() => joinColumnRows([...IDS], bad, [band()]), (error) => error instanceof TypeError);
  }
  throws(() => joinColumnRows([...IDS], [...ROWS.slice(0, 3), { toString: () => 'x' }], []), /each row/);
});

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

test('ids past the rows are refused before an inherited index or getter is read', () => {
  let ran = 0;
  const thrown = planted(Array.prototype, { get 2() { ran += 1; return 'planted'; } }, () => {
    try { return joinColumnRows(['intro', 'left', 'right'], ['<tr>intro</tr>', '<tr>left</tr>'], [band()]); }
    catch (error) { return error; }
  });
  ok(thrown instanceof TypeError && /a row for each block id/.test(thrown.message), String(thrown));
  equal(ran, 0);
});

test("a budget refusal from another call, thrown again by a trap, is that trap's throw and not this call's", () => {
  let captured;
  try { columnStacks(Array.from({ length: MAX_STEPS }, (_, i) => `b${i}`), []); } catch (error) { captured = error; }
  ok(captured instanceof RangeError);
  const replay = new Proxy({}, { getPrototypeOf() { throw captured; } });
  deepEqual(columnStacks([...IDS], [replay, band()]), STACKS);
  equal(joinColumnRows([...IDS], [...ROWS], [replay]), PLAIN);
});
