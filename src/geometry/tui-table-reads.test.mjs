// Tables, options, columns, rows and cells are read as own data: no prototype, getter or trap decides a plan.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planTuiTable as planOf } from './tui-table.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} table @param {unknown} [options] */
const planTuiTable = (table, options) => planOf(/** @type {any} */ (table), /** @type {any} */ (options));

const columns = () => [{ header: 'Task', minWidth: 4 }, { header: 'Notes' }];
const rows = () => [['Write', 'Soon'], ['Ship', 'Later']];
const clean = () => planTuiTable({ columns: columns(), rows: rows() }, { cols: 100 });

/** Runs `run` with `key` set on `proto`, then takes it off. An index planted on Array.prototype grows its length:
 * that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function planted(proto, key, entry, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ configurable: true, enumerable: false, ...entry }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}
/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
const polluted = (proto, key, value, run) => planted(proto, key, { value, writable: true }, run);

/** @param {() => unknown} run */
function outcome(run) {
  try {
    return run();
  } catch (error) {
    return error;
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** @param {unknown} error */
const refused = (error) => (error instanceof RangeError || error instanceof TypeError) && !/trap|revoked/.test(
  /** @type {Error} */ (error).message);

test('Object.prototype supplies no option, column field, header or cell text', () => {
  const want = clean();
  /** @type {unknown[]} */ const seen = [];
  for (const [key, value] of /** @type {[string, unknown][]} */ ([['padding', 4], ['minWidth', 30],
    ['maxWidth', 2], ['priority', 5], ['weight', 9]])) {
    polluted(Object.prototype, key, value, () => {
      seen.push(outcome(() => planTuiTable({ columns: columns(), rows: rows() }, { cols: 100 })));
    });
  }
  for (const plan of seen) assert.deepEqual(plan, want);
  polluted(Object.prototype, 'cols', 3, () => {
    seen.push(outcome(() => planTuiTable({ columns: columns(), rows: rows() })));
  });
  assert.equal(/** @type {any} */ (seen[5]).mode, 'table');
  polluted(Object.prototype, 'header', 'Ghost', () => {
    seen.push(outcome(() => planTuiTable({ columns: [{}], rows: [] })));
  });
  polluted(Object.prototype, 'text', 'Ghost', () => seen.push(outcome(() => planTuiTable({ columns: [{ header: {} }],
    rows: [] }))));
  assert.ok(seen[6] instanceof TypeError);
  assert.ok(seen[7] instanceof TypeError);
});

test('no getter runs on a table, its options, a column or a cell', () => {
  let calls = 0;
  const count = (/** @type {unknown} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  // A getter option or column field is no field: the default stands, as if it were missing.
  const options = Object.defineProperty({ cols: 100 }, 'padding', count(4));
  assert.deepEqual(planTuiTable({ columns: columns(), rows: rows() }, options), clean());
  const wide = [Object.defineProperty({ header: 'Task' }, 'minWidth', count(30)), { header: 'Notes' }];
  assert.deepEqual(planTuiTable({ columns: wide, rows: rows() }, { cols: 100 }).columnWidths, [5, 5]);
  for (const table of [
    Object.defineProperty({ rows: rows() }, 'columns', count(columns())),
    { columns: [Object.defineProperty({}, 'header', count('Task'))], rows: [] },
    { columns: [{ header: Object.defineProperty({}, 'text', count('Task')) }], rows: [] },
    { columns: [{ header: 'Task' }], rows: [[Object.defineProperty({}, 'text', count('Write'))]] },
  ]) assert.throws(() => planTuiTable(table), refused);
  // A cell keeps its own data fields; an accessor field is left out, unread.
  const cell = Object.defineProperty({ text: 'Write', field: 'task.title' }, 'binding', count({ field: 'x' }));
  const plan = /** @type {any} */ (planTuiTable({ columns: [{ header: 'Task' }], rows: [[cell]] }, { cols: 100 }));
  assert.deepEqual(plan.rows[0].cells[0], { text: 'Write', field: 'task.title', lines: ['Write'], textWidth: 5,
    truncated: false });
  assert.equal(calls, 0);
});

test('a hole is no column, row or cell: Array.prototype never fills it or catches a line', () => {
  for (const [table, index, ghost] of /** @type {[unknown, number, unknown][]} */ ([
    [{ columns: [, { header: 'Notes' }], rows: [] }, 0, { header: 'Ghost' }],
    [{ columns: columns(), rows: [, ['a', 'b']] }, 0, ['Ghost', 'Ghost']],
    [{ columns: columns(), rows: [['a', , ]] }, 1, 'Ghost'],
  ])) {
    /** @type {unknown} */ let thrown;
    polluted(Array.prototype, index, ghost, () => { thrown = outcome(() => planTuiTable(table)); });
    assert.ok(thrown instanceof TypeError);
  }
  /** @type {unknown} */ let plan;
  planted(Array.prototype, 0, { set() {} }, () => { plan = outcome(clean); });
  assert.deepEqual(plan, clean());
});

test('replaced Array, String, RegExp and segment members change no plan', () => {
  const table = { columns: [{ header: '界\tTask' }, { header: 'Notes' }], rows: [['Write\r\nnow\x01', '👩‍💻 Soon']] };
  const want = planTuiTable(table, { cols: 100 });
  const some = new Intl.Segmenter().segment('');
  const segments = Object.getPrototypeOf(some);
  const iterator = Object.getPrototypeOf(some[Symbol.iterator]());
  /** @type {[object, PropertyKey][]} */
  const members = [[Array.prototype, 'map'], [Array.prototype, 'reduce'], [Array.prototype, 'push'],
    [Array.prototype, 'sort'], [Array, 'from'], [String.prototype, 'split'], [String.prototype, 'replace'],
    [String.prototype, 'startsWith'], [RegExp.prototype, 'test'], [RegExp.prototype, Symbol.split],
    [segments, Symbol.iterator], [iterator, 'next'], [Math, 'max'], [Number, 'isFinite']];
  for (const [proto, key] of members) {
    /** @type {unknown} */ let plan;
    polluted(proto, key, () => { throw new Error('replaced'); }, () => {
      plan = outcome(() => planTuiTable(table, { cols: 100 }));
    });
    assert.deepEqual(plan, want, `with ${String(key)} replaced`);
  }
});

test('a list length is read once: a proxy cannot pass the row check with one length and fill another', () => {
  let reads = 0;
  const row = new Proxy(['Write', 'Soon'], {
    get(target, key, receiver) {
      return key === 'length' ? (reads++ ? 5 : 2) : Reflect.get(target, key, receiver);
    },
  });
  assert.deepEqual(planTuiTable({ columns: columns(), rows: [row, ['Ship', 'Later']] }, { cols: 100 }), clean());
});

test('a throwing or revoked proxy is refused with the module error, never the trap error', () => {
  for (const table of [
    throwing({}),
    { columns: throwing([]), rows: [] },
    { columns: revoked(), rows: [] },
    { columns: [throwing({})], rows: [] },
    { columns: [{ header: throwing({}) }], rows: [] },
    { columns: columns(), rows: throwing([]) },
    { columns: columns(), rows: revoked() },
    { columns: columns(), rows: [throwing(['a', 'b'])] },
    { columns: columns(), rows: [['a', throwing({ text: 'b' })]] },
    { columns: columns(), rows: [['a', revoked()]] },
  ]) assert.throws(() => planTuiTable(table, { cols: 100 }), refused);
  // An unreadable options object has no options, so the defaults stand.
  assert.deepEqual(planTuiTable({ columns: columns(), rows: rows() }, throwing({})),
    planTuiTable({ columns: columns(), rows: rows() }));
});

/** A proxy over `target` counting each descriptor read by key, and each own-keys listing as 'keys'.
 * @param {object} target @param {Record<string, number>} counts @returns {any} */
function counted(target, counts) {
  const tally = (/** @type {string} */ key) => { counts[key] = (counts[key] ?? 0) + 1; };
  return new Proxy(target, {
    getOwnPropertyDescriptor(object, key) {
      tally(String(key));
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    ownKeys(object) {
      tally('keys');
      return Reflect.ownKeys(object);
    },
  });
}

test("a cell's text is described once, though its fields are copied too", () => {
  /** @type {Record<string, number>} */ const counts = {};
  const cell = counted({ text: 'Write', field: 'task.title' }, counts);
  const plan = /** @type {any} */ (planTuiTable({ columns: [{ header: 'Task' }], rows: [[cell]] }, { cols: 100 }));
  assert.equal(plan.rows[0].cells[0].text, 'Write');
  assert.deepEqual(counts, { keys: 1, text: 1, field: 1 });
});

test('a row given twice is described once: its length and each cell are read a single time', () => {
  /** @type {Record<string, number>} */ const counts = {};
  const row = counted(['Write', 'Soon'], counts);
  const plan = /** @type {any} */ (planTuiTable({ columns: columns(), rows: [row, row] }, { cols: 100 }));
  assert.deepEqual(plan.rows[1].cells[1].lines, ['Soon']);
  assert.deepEqual(counts, { length: 1, 0: 1, 1: 1 });
});

test('a row that is its own cell is described once: index 0 and key "0" are one field', () => {
  /** @type {Record<string, number>} */ const counts = {};
  /** @type {any} */ const target = [];
  const row = (target[0] = counted(target, counts));
  target.text = 'hi';
  const plan = /** @type {any} */ (planTuiTable({ columns: [{ header: 'Task' }], rows: [row] }, { cols: 100 }));
  assert.deepEqual(plan.rows[0].cells[0].lines, ['hi']);
  assert.deepEqual(counts, { length: 1, 0: 1, text: 1, keys: 1 });
});

test('a list that is both the columns and the rows, and a table that is its own options, are each read once', () => {
  /** @type {Record<string, number>} */ const item = {};
  /** @type {Record<string, number>} */ const list = {};
  /** @type {Record<string, number>} */ const table = {};
  const both = counted([counted(Object.assign(['Write'], { header: 'Task' }), item)], list);
  const plan = /** @type {any} */ (planTuiTable({ columns: both, rows: both }, { cols: 100 }));
  assert.deepEqual(plan.rows[0].cells[0].lines, ['Write']);
  assert.deepEqual(list, { length: 1, 0: 1 });
  assert.deepEqual(item, { header: 1, minWidth: 1, maxWidth: 1, weight: 1, priority: 1, length: 1, 0: 1 });
  const same = counted({ columns: columns(), rows: rows(), cols: 100 }, table);
  assert.deepEqual(planTuiTable(same, same), clean());
  assert.deepEqual(table, { cols: 1, padding: 1, columns: 1, rows: 1 });
});

test('a page that replaces TypeError or RangeError after load changes no refusal', () => {
  const realType = TypeError, realRange = RangeError;
  class Fake extends Error {}
  /** @type {unknown[]} */ const thrown = [];
  try {
    globalThis.TypeError = /** @type {any} */ (Fake);
    globalThis.RangeError = /** @type {any} */ (Fake);
    thrown.push(outcome(() => planTuiTable({ columns: [], rows: [] })));
    thrown.push(outcome(() => planTuiTable({ columns: columns(), rows: [['a']] })));
    thrown.push(outcome(() => planTuiTable({ columns: columns(), rows: rows() }, { cols: 2 })));
    thrown.push(outcome(() => planTuiTable({ columns: [{ header: 'a', weight: 0 }], rows: [] })));
  } finally {
    globalThis.TypeError = realType;
    globalThis.RangeError = realRange;
  }
  assert.equal(TypeError, realType);
  assert.ok(thrown[0] instanceof realType && thrown[1] instanceof realType);
  assert.ok(thrown[2] instanceof realRange && thrown[3] instanceof realRange);
});
