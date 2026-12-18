import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { columnStacks, joinColumnRows } from './mail-columns.js';
import { MAX_STEPS } from './mail-columns-read.js';

const IDS = ['intro', 'left', 'right', 'outro'];
const ROWS = ['<tr>intro</tr>', '<tr>left</tr>', '<tr>right</tr>', '<tr>outro</tr>'];
const band = () => ({ columns: [['left'], ['right']], widths: [264, 264] });
const STACKS = columnStacks([...IDS], [band()]);
const HTML = joinColumnRows([...IDS], [...ROWS], [band()]);
const PLAIN = joinColumnRows([...IDS], [...ROWS], []);

const ownKeys = Reflect.ownKeys, remove = Reflect.deleteProperty;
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
    const one = counted({ columns: counted([column, ['right']], counts, 'columns'), widths: [264, 264] }, counts,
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
  const getter = { get columns() { ran += 1; return [['left'], ['right']]; }, widths: [264, 264] };
  deepEqual(columnStacks([...IDS], [getter]), ['', '', '', '']);
  equal(joinColumnRows([...IDS], [...ROWS], [getter]), PLAIN);
  const inherited = Object.create({ columns: [['left'], ['right']], widths: [264, 264] });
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

test('a list with holes, a symbol key or an extra key is not a list', () => {
  const holey = [['left'], ['right']];
  delete holey[1];
  const symbol = Object.assign([['left'], ['right']], { [Symbol('x')]: 1 });
  const extra = Object.assign([['left'], ['right']], { more: 1 });
  for (const columns of [holey, symbol, extra]) {
    deepEqual(columnStacks([...IDS], [{ columns, widths: [264, 264] }]), ['', '', '', '']);
  }
});

test('items are placed by their own index, whatever order the key list comes in', () => {
  const reversed = (/** @type {unknown[]} */ list) => new Proxy(list, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const bands = reversed([{ columns: reversed([reversed(['left']), ['right']]), widths: reversed([264, 264]) }]);
  deepEqual(columnStacks(reversed([...IDS]), bands), STACKS);
  equal(joinColumnRows(reversed([...IDS]), reversed([...ROWS]), bands), HTML);
});

test('a page that replaces Array members or plants indexes changes nothing', () => {
  const broken = () => { throw new Error('replaced'); };
  const members = { flat: broken, flatMap: broken, map: broken, forEach: broken, indexOf: broken, join: broken,
    some: broken, push: broken, [Symbol.iterator]: broken };
  // Results are compared after the restore, so the assertions themselves never meet a replaced member.
  const ids = [...IDS], rows = [...ROWS], bands = [band()];
  const both = /** @type {{ stacks: string[], html: string }} */ (planted(Array.prototype, members, () =>
    ({ stacks: columnStacks(ids, bands), html: joinColumnRows(ids, rows, bands) })));
  deepEqual([...both.stacks], STACKS);
  equal(both.html, HTML);
  const indexed = /** @type {string[]} */ (planted(Array.prototype, { 3: 'planted', 9: 'planted' }, () =>
    columnStacks(ids, bands)));
  deepEqual([...indexed], STACKS);
  const inherited = planted(Object.prototype, { 0: 'planted', columns: [['intro']], widths: [264] }, () =>
    joinColumnRows(ids, rows, [{}]));
  equal(inherited, PLAIN);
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

test('a band that names itself as a column, or a cycle through a band, is no band and ends', () => {
  /** @type {unknown[]} */ const columns = [['left']];
  columns.push(columns);
  deepEqual(columnStacks([...IDS], [{ columns, widths: [264, 264] }]), ['', '', '', '']);
  /** @type {Record<string, unknown>} */ const looped = { widths: [264] };
  looped.columns = [[looped]];
  equal(joinColumnRows([...IDS], [...ROWS], [looped]), PLAIN);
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

test('a page that replaces the global TypeError gets the one taken at load', () => {
  const Saved = TypeError;
  let made = 0;
  const thrown = planted(globalThis, { TypeError: class extends Saved { constructor() { super(); made += 1; } } },
    () => {
      try { return joinColumnRows([...IDS], [...ROWS.slice(0, 3), 1], []); } catch (error) { return error; }
    });
  ok(thrown instanceof Saved && /each row/.test(thrown.message), String(thrown));
  equal(made, 0);
});

test("a budget refusal from another call, thrown again by a trap, is that trap's throw and not this call's", () => {
  let captured;
  try { columnStacks(Array.from({ length: MAX_STEPS }, (_, i) => `b${i}`), []); } catch (error) { captured = error; }
  ok(captured instanceof RangeError);
  const replay = new Proxy({}, { getPrototypeOf() { throw captured; } });
  deepEqual(columnStacks([...IDS], [replay, band()]), STACKS);
  equal(joinColumnRows([...IDS], [...ROWS], [replay]), PLAIN);
});
