import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './surface-diff-read.js';
import { buildSurfaceDiff as typed } from './surface-diff.js';

// One own-data read per object per call: no getter, planted member, lying list, trap, callable or swapped built-in
// decides a finding, and data past the call's budget or depth, fresh or through an alias, is a finding of ours.

/** Hostile input, so the call takes anything. */
const diff = /** @type {(checkpoint: unknown, candidate: unknown) => ReturnType<typeof typed>} */ (typed);
/** @type {Record<PropertyKey, unknown>} */ const objectProto = /** @type {never} */ (Object.prototype);

/** @param {unknown} [first] @param {unknown} [second] */
const capture = (first = 'Workshop', second = { heading: 'Plan', body: [{ text: 'Bring a notebook.' }] }) => ({
  bindings: [{ field: 'event.name', mode: 'text' }],
  visual: { spacing: { gap: 16 }, layout: 'stack' },
  blocks: [
    { id: 'intro', prose: first, bindings: [{ field: 'event.title', fallback: '/x' }], visual: { framing: [0, 1] } },
    { id: 'visit', prose: second, bindings: [], visual: {} },
  ],
});
/** @param {unknown} [web] */
const stage = (web = capture()) => ({ web, email: capture(), tui: capture() });
const BASE = JSON.stringify(diff(stage(), stage()));
/** @param {ReturnType<typeof typed>} result */
const found = (result) => result.comparisons.map(({ violations }) => violations.map(({ code, side, path, message }) =>
  [code, side, path, message]));

test('the baseline is a clean diff', () => {
  const result = diff(stage(), stage());
  assert.equal(result.decision, 'review-stage-2');
  assert.deepEqual(found(result), [[], [], []]);
});

test('planted getters and a planted toJSON never run', () => {
  const planted = ['blocks', 'id', 'prose', 'bindings', 'visual', 'readingOrder', 'field', 'mode', 'fallback',
    'spacing', 'framing', 'layout', 'web', 'email', 'tui', 'value', 'get', 'enumerable', 'ok', 'path', 'message'];
  let ran = 0;
  /** @type {unknown[]} */ let got = [];
  const arrays = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  try {
    for (let i = 0; i < planted.length; i++) {
      Object.defineProperty(Object.prototype, planted[i], /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, get() { ran++; return 'planted'; } }));
    }
    Object.defineProperty(Array.prototype, 'toJSON', /** @type {PropertyDescriptor} */ ({ __proto__: null,
      configurable: true, value() { ran++; return 'same'; } }));
    got = [diff(stage(), stage()), diff(stage(), stage(capture('Workshop', [1])))];
  } finally {
    for (let i = 0; i < planted.length; i++) delete objectProto[planted[i]];
    delete arrays.toJSON;
  }
  got = [JSON.stringify(got[0]), found(/** @type {ReturnType<typeof typed>} */ (got[1]))];
  assert.equal(ran, 0);
  assert.equal(got[0], BASE);
  assert.deepEqual(/** @type {unknown[][]} */ (got[1])[0], [['changed-prose', 'candidate', undefined, undefined]]);
});

test('built-ins swapped after load decide nothing', () => {
  const boom = () => { throw new Error('a live built-in ran'); };
  /** @type {[object, (string | symbol)[]][]} */ const members = [
    [Array.prototype, ['map', 'filter', 'forEach', 'some', 'every', 'includes', 'entries', 'keys', 'sort', 'push',
      'indexOf', 'join', 'at', Symbol.iterator]], [Map.prototype, ['get', 'set', 'has', 'keys', Symbol.iterator]],
    [Set.prototype, ['has', 'add', 'delete', Symbol.iterator]], [WeakMap.prototype, ['get', 'set', 'has']],
    [JSON, ['stringify']], [String.prototype, ['trim']], [RegExp.prototype, ['exec']], [Array, ['isArray']],
    [Object, ['keys', 'hasOwn', 'entries', 'fromEntries', 'getOwnPropertyDescriptor', 'create']],
    [Number, ['isInteger', 'isFinite']],
    [Reflect, ['ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'defineProperty', 'apply']],
  ];
  const swaps = members.flatMap(([target, keys]) => keys.map((key) => /** @type {const} */ ([target, key])));
  const before = swaps.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
  /** @type {unknown} */ let got;
  const changed = stage(capture('Workshop', ['changed']));
  try {
    for (let i = 0; i < swaps.length; i++) {
      Object.defineProperty(swaps[i][0], swaps[i][1], { configurable: true, writable: true, value: boom });
    }
    try {
      got = [diff(stage(), stage()), diff(stage(), changed)];
    } catch (error) {
      got = error;
    }
  } finally {
    for (let i = 0; i < swaps.length; i++) {
      Object.defineProperty(swaps[i][0], swaps[i][1], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
  assert.ok(Array.isArray(got), String(got));
  const [clean, edited] = /** @type {ReturnType<typeof typed>[]} */ (got);
  assert.equal(JSON.stringify(clean), BASE);
  assert.deepEqual(found(edited)[0], [['changed-prose', 'candidate', undefined, undefined]]);
});

/** Counts each trap and key. @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  /** @param {string} name */
  const tally = (name) => { counts[name] = (counts[name] ?? 0) + 1; };
  return new Proxy(target, {
    get: (t, key) => { tally(`get:${String(key)}`); return Reflect.get(t, key); },
    has: (t, key) => { tally(`has:${String(key)}`); return Reflect.has(t, key); },
    ownKeys: (t) => { tally('ownKeys'); return Reflect.ownKeys(t); },
    getPrototypeOf: (t) => { tally('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
    getOwnPropertyDescriptor: (t, key) => { tally(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('each object is read once per call, across stages, aliases and surfaces', () => {
  /** @type {Record<string, number>} */ const inner = {};
  /** @type {Record<string, number>} */ const outer = {};
  const shared = counted({ heading: 'Plan', body: ['Bring a notebook.'] }, inner);
  const web = counted(capture(shared, shared), outer);
  const result = diff({ web, email: web, tui: capture() }, { web, email: web, tui: capture() });
  assert.deepEqual(found(result), [[], [], []]);
  for (const counts of [inner, outer]) {
    for (const [name, count] of Object.entries(counts)) {
      assert.ok(!name.startsWith('get:') && !name.startsWith('has:'), name);
      assert.equal(count, 1, name);
    }
    assert.equal(counts.ownKeys, 1);
    assert.equal(counts.getPrototypeOf, 1);
  }
  assert.deepEqual(Object.keys(outer).sort(), ['describe:bindings', 'describe:blocks', 'describe:visual',
    'getPrototypeOf', 'ownKeys']);
});

test('a list is checked key by key against its length before an item is read', () => {
  /** @type {[string, unknown[], (string | symbol)[]][]} */ const lies = [
    ['short', new Array(5), ['0', '1', 'length']], ['stray', ['a', 'b'], ['0', 'x', 'length']],
    ['symbol', ['a'], ['0', 'length', Symbol('s')]], ['padded', ['a'], ['00', 'length']],
  ];
  for (const [name, target, keys] of lies) {
    /** @type {Record<string, number>} */ const counts = {};
    const list = new Proxy(target, { ownKeys: () => keys, getOwnPropertyDescriptor: (t, key) => {
      if (key !== 'length') counts.items = (counts.items ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    } });
    const message = name === 'symbol' ? 'expected string keys' : 'expected a dense list';
    const result = diff(stage(), stage(capture(list)));
    assert.deepEqual(found(result)[0], [['invalid-snapshot', 'candidate', 'snapshot.blocks.0.prose', message]], name);
    assert.equal(counts.items, undefined, name);
  }
  const missing = new Proxy(['a'], { getOwnPropertyDescriptor: (t, key) => key === '0' ? undefined
    : Reflect.getOwnPropertyDescriptor(t, key) });
  assert.deepEqual(found(diff(stage(), stage(capture(missing))))[0], [['invalid-snapshot', 'candidate',
    'snapshot.blocks.0.prose', 'expected enumerable data properties']]);
});

test('a callable proxy is refused before a trap runs', () => {
  let traps = 0;
  const trap = () => { traps++; throw new Error('trap'); };
  const callable = () => new Proxy(function snapshot() {}, { get: trap, has: trap, ownKeys: trap, apply: trap,
    getOwnPropertyDescriptor: trap, getPrototypeOf: trap });
  const asSnapshot = diff(stage(), stage(callable()));
  assert.deepEqual(found(asSnapshot)[0], [['invalid-snapshot', 'candidate', 'snapshot', 'expected acyclic JSON data']]);
  const asValue = diff(stage(), stage(capture(callable())));
  assert.deepEqual(found(asValue)[0], [['invalid-snapshot', 'candidate', 'snapshot.blocks.0.prose',
    'expected acyclic JSON data']]);
  const asStage = diff(callable(), stage());
  assert.equal(asStage.decision, 'checkpoint-unavailable');
  assert.equal(traps, 0);
});

test('a trap that throws is unreadable data, never a throw', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const thrown = new Proxy({}, { ownKeys: () => { throw new Error('mine'); } });
  for (const value of [proxy, thrown]) {
    assert.deepEqual(found(diff(stage(), stage(capture(value))))[0], [['invalid-snapshot', 'candidate', 'snapshot',
      'Expected JSON data that can be read.']]);
  }
});

test('a memo hit charges a shared subtree at its whole size', () => {
  const leaf = new Array(1000).fill(0);
  const many = new Array(150).fill(leaf);
  // Fresh reads (keys, descriptors, primitives) stay near 2,400: only the memo hits pass the budget.
  assert.ok(1 + 151 + 150 + 1 + 1001 + 1000 < STEPS / 100);
  const result = diff(stage(), stage(capture(many)));
  const [web] = found(result);
  assert.equal(web.length, 1);
  assert.match(String(web[0][2]), /^snapshot\.blocks\.0\.prose\.\d+$/);
  assert.equal(web[0][3], `the data is over ${STEPS} reads`);
  // The budget is this call's alone: two calls, each near two thirds of it, both pass.
  const part = new Array(40).fill(leaf);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(found(diff(stage(capture(part)), stage(capture(new Array(40).fill(leaf))))), [[], [], []]);
  }
});

test('own keys are charged before a key is described', () => {
  let described = 0;
  const keys = Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor: () => void described++ });
  assert.deepEqual(found(diff(stage(), stage(capture(wide))))[0], [['invalid-snapshot', 'candidate',
    'snapshot.blocks.0.prose', `the data is over ${STEPS} reads`]]);
  assert.equal(described, 0);
});

/** @param {number} n @param {unknown} [inner] */
const nest = (n, inner = 0) => {
  let value = inner;
  for (let i = 0; i < n; i++) value = [value];
  return value;
};

test('depth is capped at the value and through a memoised alias in either order', () => {
  // snapshot, blocks, [0] and prose sit at depths 1 to 4: n nested lists put the innermost value at 4 + n.
  assert.deepEqual(found(diff(stage(capture(nest(DEPTH - 4))), stage(capture(nest(DEPTH - 4))))), [[], [], []]);
  const over = found(diff(stage(), stage(capture(nest(DEPTH - 3)))))[0];
  assert.equal(over.length, 1);
  assert.equal(over[0][3], `the data nests over ${DEPTH} deep`);
  const chain = nest(300);
  for (const [first, second] of [[chain, nest(300, chain)], [nest(300, chain), chain]]) {
    const [web] = found(diff(stage(), stage(capture(first, second))));
    assert.equal(web.length, 1);
    assert.equal(web[0][3], `the data nests over ${DEPTH} deep`);
  }
});

test('the result is a fresh plain copy, sharing nothing with the input or itself', () => {
  const prose = { heading: 'Plan', body: [{ text: 'Bring a notebook.' }] };
  const web = capture('Workshop', prose);
  const result = diff(stage(web), stage(web));
  const [pair] = result.comparisons[0].blocks.slice(1);
  const left = /** @type {{ body: { text: string }[] }} */ (pair.checkpoint?.prose);
  const right = /** @type {{ body: { text: string }[] }} */ (pair.candidate?.prose);
  assert.notEqual(left, right);
  assert.notEqual(left, prose);
  assert.equal(Object.getPrototypeOf(left), Object.prototype);
  left.body[0].text = 'changed';
  prose.body[0].text = 'changed too';
  assert.equal(right.body[0].text, 'Bring a notebook.');
  assert.equal(JSON.stringify(diff(stage(), stage())), BASE);
});
