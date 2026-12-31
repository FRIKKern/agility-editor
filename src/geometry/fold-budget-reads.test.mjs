import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFoldBudget, TIER1_FOLD_VIEWPORTS } from './fold-budget.js';

/** @typedef {import('./fold-budget.js').FoldBlock} FoldBlock */

const web = TIER1_FOLD_VIEWPORTS[0];
const tui = TIER1_FOLD_VIEWPORTS[5];

/** @param {string} id @param {string} type @param {number} y @returns {FoldBlock} */
const block = (id, type, y) => ({ id, type, x: 0, y, width: 10, height: 1 });

/** @param {ReturnType<typeof evaluateFoldBudget>} report */
const codes = (report) => report.findings.map(({ code, blockId }) => `${code} ${blockId}`);

/** Sets `key` on `target` for the length of `run`, then puts back what was there.
 * @param {object} target @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function borrow(target, key, entry, run) {
  const before = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...entry });
  try {
    run();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else delete target[key];
  }
}

/** Runs `run` with `Array.prototype[index]` set, and checks Array.prototype has no length left over.
 * @param {number} index @param {PropertyDescriptor} entry @param {() => void} run */
function borrowIndex(index, entry, run) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  try {
    borrow(Array.prototype, index, entry, run);
  } finally {
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
}

test('inherited Object.prototype fields neither mark, hide nor name a block', () => {
  const blocks = [block('title', 'heading', 0), block('later', 'heading', 40)];
  /** @type {string[][]} */ const seen = [];
  borrow(Object.prototype, 'primary', { value: true, writable: true }, () => {
    seen.push(codes(evaluateFoldBudget(tui, blocks)));
  });
  borrow(Object.prototype, 'visible', { value: false, writable: true }, () => {
    seen.push(codes(evaluateFoldBudget(tui, blocks)));
  });
  borrow(Object.prototype, 'id', { value: 'ghost', writable: true }, () => {
    const nameless = /** @type {any} */ ({ type: 'heading', x: 0, y: 0, width: 1, height: 1 });
    assert.throws(() => evaluateFoldBudget(tui, [nameless]),
      /unique, nonempty ids/);
  });
  assert.deepEqual(seen, [[], []]);
});

test('a getter, a hidden field or a valueOf never runs, and the block is refused', () => {
  let runs = 0;
  const count = () => (runs += 1, 0);
  const getter = Object.defineProperty(block('title', 'heading', 0), 'x', { get: count, enumerable: true });
  assert.throws(() => evaluateFoldBudget(tui, [getter]), /bounds in whole cells/);
  const flag = Object.defineProperty(block('title', 'heading', 0), 'visible', { get: () => (runs += 1, true) });
  assert.throws(() => evaluateFoldBudget(tui, [flag]), /visible must be a boolean/);
  const hidden = Object.defineProperty(block('title', 'heading', 0), 'primary', { value: true });
  assert.throws(() => evaluateFoldBudget(tui, [hidden]), /primary must be a boolean/);
  const boxed = /** @type {any} */ ({ ...block('title', 'heading', 0), y: { valueOf: count } });
  assert.throws(() => evaluateFoldBudget(tui, [boxed]), /bounds in whole cells/);
  assert.equal(runs, 0);
});

test('a proxy is read through its descriptors, once per field, and its get trap never runs', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const target = { ...block('title', 'heading', 0), primary: true };
  const proxy = new Proxy(target, {
    get() { throw new Error('get trap ran'); },
    getOwnPropertyDescriptor(t, key) {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const report = evaluateFoldBudget(tui, [proxy, block('cta', 'action', 0)]);
  assert.deepEqual(report, evaluateFoldBudget(tui, [target, block('cta', 'action', 0)]));
  const keys = ['id', 'type', 'x', 'y', 'width', 'height', 'level', 'primary', 'visible', 'interactive', 'reading'];
  assert.deepEqual(Object.keys(reads).sort(), [...keys].sort());
  for (const key of keys) assert.equal(reads[key], 1, key);
});

test('a throwing or revoked proxy is bad input, never its own error', () => {
  const thrower = new Proxy({}, {
    get() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); },
    ownKeys() { throw new Error('trap'); },
  });
  const { proxy, revoke } = Proxy.revocable([block('title', 'heading', 0)], {});
  revoke();
  /** @param {unknown} blocks @param {RegExp} message */
  const refuses = (blocks, message) => assert.throws(() => evaluateFoldBudget(tui, /** @type {any} */ (blocks)),
    (error) => error instanceof TypeError && message.test(error.message));
  refuses([thrower], /unique, nonempty ids/);
  refuses(proxy, /at least one fold block/);
  refuses(new Proxy([block('title', 'heading', 0)], { ownKeys() { throw new Error('trap'); } }),
    /at least one fold block/);
});

test('one object at two places is a repeated id, read once, even when it answers with another id', () => {
  for (const target of [block('a', 'heading', 0), Object.assign(function () {}, block('a', 'heading', 0))]) {
    let idReads = 0;
    const shifty = new Proxy(target, {
      get(t, key) { return key === 'id' ? `id-${idReads++}` : Reflect.get(t, key); },
      getOwnPropertyDescriptor(t, key) {
        const entry = Reflect.getOwnPropertyDescriptor(t, key);
        return key === 'id' && entry ? { ...entry, value: `id-${idReads++}` } : entry;
      },
    });
    assert.throws(() => evaluateFoldBudget(tui, /** @type {any} */ ([shifty, shifty])), /unique, nonempty ids/);
    assert.equal(idReads, 1, typeof target);
  }
});

test('a viewport that is also a block is read once, and only its own data counts', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const count = (key) => { reads[String(key)] = (reads[String(key)] ?? 0) + 1; };
  const both = new Proxy({ surface: 'tui', width: 80, height: 24, id: 'page', type: 'hero', x: 0, y: 0 }, {
    get(t, key) { count(key); return Reflect.get(t, key); },
    getOwnPropertyDescriptor(t, key) { count(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  const report = evaluateFoldBudget(/** @type {any} */ (both), /** @type {any} */ ([both]));
  assert.deepEqual(report.heroes, [{ id: 'page', visibility: 'full', visibleFraction: 1 }]);
  assert.equal(reads.width, 1);
  assert.equal(reads.height, 1);
  for (const key of Object.keys(reads)) assert.equal(reads[key], 1, key);
  /** @type {unknown} */ let inherited;
  borrow(Object.prototype, 'insets', { value: { top: 24 }, writable: true }, () => {
    inherited = evaluateFoldBudget(tui, [block('title', 'heading', 0)]).firstScreen;
  });
  assert.deepEqual(inherited, { x: 0, y: 0, width: 80, height: 24 });
});

test('a screen with nothing to read never reads Array.prototype[0]', () => {
  /** @type {unknown} */ let ratio;
  borrowIndex(0, { get() { throw new Error('inherited read'); } }, () => {
    ratio = evaluateFoldBudget(tui, [{ ...block('art', 'hero', 0), width: 80, height: 24 }]).density.ratio;
  });
  assert.equal(ratio, 0);
});

test('Array.prototype never fills a hole, and its setter never takes a finding', () => {
  const holey = [block('title', 'heading', 0), , block('cta', 'action', 0)];
  borrowIndex(1, { value: block('ghost', 'heading', 0), writable: true }, () => {
    assert.throws(() => evaluateFoldBudget(tui, holey), /unique, nonempty ids/);
  });
  const blocks = [block('title', 'heading', 40)];
  /** @type {unknown} */ let report;
  let taken = 0;
  borrowIndex(0, { get: () => undefined, set: () => { taken += 1; } }, () => {
    report = evaluateFoldBudget(tui, blocks);
  });
  assert.equal(taken, 0);
  assert.deepEqual(codes(/** @type {any} */ (report)), ['buried-primary-heading title']);
});

test('replaced iterators, list, Set, Map and string methods do not steer the budget', () => {
  const blocks = [block('title', 'heading', 40), block('cta', 'action', 0)];
  const expected = ['buried-primary-heading title'];
  const swaps = [
    [Array.prototype, Symbol.iterator, function* () {}],
    [Array.prototype, 'filter', () => []],
    [Array.prototype, 'entries', function* () {}],
    [Array.prototype, 'push', () => 0],
    [Array.prototype, 'flatMap', () => []],
    [Array.prototype, 'sort', function () { return this; }],
    [Set.prototype, 'has', () => true],
    [Set.prototype, 'add', function () { return this; }],
    [Map.prototype, 'has', () => true],
    [String.prototype, 'trim', () => 'x'],
  ];
  for (const [target, key, value] of /** @type {[object, PropertyKey, Function][]} */ (swaps)) {
    /** @type {string[]} */ let got = [];
    borrow(target, key, { value, writable: true }, () => {
      got = codes(evaluateFoldBudget(tui, blocks));
    });
    assert.deepEqual(got, expected, String(key));
  }
  borrow(String.prototype, 'trim', { value: () => 'x', writable: true }, () => {
    assert.throws(() => evaluateFoldBudget(tui, [{ ...block('title', 'heading', 0), id: ' ' }]), /nonempty ids/);
  });
});

test('reading density sorts and merges with its own methods', () => {
  const blocks = [
    { id: 'b', type: 'text', x: 0, y: 360, width: 1280, height: 360 },
    { id: 'a', type: 'text', x: 0, y: 0, width: 1280, height: 360 },
  ];
  const before = evaluateFoldBudget(web, blocks).density.ratio;
  let ratio = NaN;
  borrow(Array.prototype, 'sort', { value: function () { return this; }, writable: true }, () => {
    ratio = evaluateFoldBudget(web, blocks).density.ratio;
  });
  assert.equal(before, 1);
  assert.equal(ratio, 1);
});
