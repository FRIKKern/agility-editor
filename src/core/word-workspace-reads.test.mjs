// The word workspace reads its section, options and cursor once per call as own data, on built-ins taken at load,
// and refuses functions, unreadable or inexact lists, cycles, deep chains and oversized input by name, with one budget
// per call. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './word-workspace-read.js';
import { planWordWorkspace, planWordWorkspaceKey, planWordWorkspaceSwitch } from './word-workspace.js';

/** @param {unknown} doc @param {unknown} [options] */
const plan = (doc, options) => planWordWorkspace(/** @type {never} */ (doc), /** @type {never} */ (options));
/** @param {unknown} doc @param {string} to @param {unknown} [options] */
const swap = (doc, to, options) =>
  planWordWorkspaceSwitch(/** @type {never} */ (doc), /** @type {never} */ (to), /** @type {never} */ (options));
/** @param {unknown} doc @param {string} key @param {unknown} cursor @param {unknown} [options] */
const press = (doc, key, cursor, options) => planWordWorkspaceKey(/** @type {never} */ (doc), key,
  /** @type {never} */ (cursor), /** @type {never} */ (options));

/** A small valid section, fresh each time. */
const section = () => ({
  type: 'section', id: 'page', fields: { doc: { title: 'Live' } },
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'Intro' },
    { id: 'title', type: 'heading', level: 2, heading: 'Local', binding: { field: 'doc.title', mode: 'text' } },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.s' }, relations: [],
    frames: { wide: { ref: true, cols: 12, places: { intro: { area: [1, 1, 2, 13] } } }, compact: { cols: 6 } },
  },
});

/** @typedef {{ traps: number, keys: number, described: PropertyKey[] }} Log */
const newLog = () => /** @type {Log} */ ({ traps: 0, keys: 0, described: [] });
const REFLECT = /** @type {Record<string, (...args: unknown[]) => unknown>} */ (/** @type {unknown} */ (Reflect));

/** A proxy over `target` that counts every trap and logs each key described. @param {object} target @param {Log} log */
function watched(target, log) {
  /** @type {Record<string, (...args: unknown[]) => unknown>} */ const handler = {};
  const names = ['get', 'has', 'set', 'apply', 'construct', 'getPrototypeOf', 'defineProperty', 'deleteProperty'];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    handler[name] = (...args) => (log.traps++, REFLECT[name](...args));
  }
  handler.ownKeys = (t) => (log.traps++, log.keys++, REFLECT.ownKeys(t));
  handler.getOwnPropertyDescriptor = (t, k) => (log.traps++, log.described.push(/** @type {PropertyKey} */ (k)),
    REFLECT.getOwnPropertyDescriptor(t, k));
  return new Proxy(target, handler);
}

/** @param {() => unknown} run @param {string} code @param {RegExp} [message] */
const refuses = (run, code, message) => assert.throws(run, (/** @type {Error & { code?: string }} */ error) => {
  assert.equal(error.name, 'OpRefused');
  assert.equal(error.code, code);
  if (message) assert.match(error.message, message);
  return true;
});

/** `n` nested records around `inner`, the primitive 1 by default. @param {number} n @param {unknown} [inner] */
function nest(n, inner = 1) {
  let value = inner;
  for (let i = 0; i < n; i++) value = { v: value };
  return value;
}

test('each object is read once per call, shared across arguments, and no get trap or getter runs', () => {
  const log = newLog(), doc = watched(section(), log);
  const view = plan(doc, watched({ frame: 'compact', section: doc, doc: { doc: { title: 'Given' } } }, log));
  assert.equal(view.frame, 'compact');
  assert.equal(view.rows[1].value, 'Given');
  assert.equal(log.keys, 2);
  assert.equal(log.described.length, new Set(log.described).size);
  let gets = 0;
  const plain = section();
  Object.defineProperty(plain, 'fields', { enumerable: true, get: () => (gets++, { doc: { title: 'Getter' } }) });
  assert.equal(plan(plain).rows[1].value, 'Local');
  assert.equal(gets, 0);
});

test('a planted prototype member supplies no option or section key', () => {
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  proto.frame = 'compact';
  proto.doc = { doc: { title: 'Planted' } };
  try {
    const view = plan(section(), {});
    assert.equal(view.frame, 'wide');
    assert.equal(view.rows[1].value, 'Live');
  } finally {
    delete proto.frame;
    delete proto.doc;
  }
});

test('callable proxies are refused with their argument code before any trap fires', () => {
  const log = newLog(), callable = () => watched(function hostile() {}, log);
  refuses(() => plan(section(), callable()), 'options', /plain data/);
  refuses(() => plan(section(), { doc: { title: callable() } }), 'options', /plain data/);
  refuses(() => plan(callable()), 'id');
  assert.throws(() => swap(callable(), 'page-builder'), TypeError);
  refuses(() => press(section(), 'Enter', callable()), 'cursor', /plain data/);
  const bad = section();
  bad.blocks[0].text = /** @type {never} */ (callable());
  refuses(() => plan(bad), 'section', /plain data/);
  assert.equal(log.traps, 0);
});

test('a revoked or throwing proxy is refused, and options are read before the section', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  refuses(() => plan(section(), proxy), 'options', /readable/);
  refuses(() => plan(proxy, proxy), 'options', /readable/);
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  refuses(() => plan(throwing), 'section', /readable/);
  const log = newLog();
  swap(section(), 'page-builder', watched({}, log));
  assert.equal(log.traps, 0);
});

test('lists are refused on any stray key or lying length before an item is described', () => {
  /** @type {object[]} */ const lists = [];
  const stray = Object.assign([1, 2], { extra: 1 }), symbol = Object.assign([1], { [Symbol('s')]: 1 });
  lists.push(stray, symbol, [1, , 3]);
  lists.push(new Proxy([1, 2], { ownKeys: () => ['0', '1', '2', 'length'] }));
  lists.push(new Proxy([1, 2], { ownKeys: () => ['0', '5', 'length'] }));
  for (let i = 0; i < lists.length; i++) {
    const log = newLog();
    refuses(() => plan(section(), { doc: { list: watched(lists[i], log) } }), 'options', /length/);
    assert.deepEqual(log.described.filter((key) => key !== 'length'), []);
  }
  const accessor = [1, 2];
  Object.defineProperty(accessor, 1, { enumerable: true, get: () => 2 });
  refuses(() => plan(section(), { doc: { list: accessor } }), 'options', /length/);
  const gone = new Proxy([1], {
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? Reflect.getOwnPropertyDescriptor(t, k) : undefined,
  });
  refuses(() => plan(section(), { doc: { list: gone } }), 'options', /length/);
  const own = plan(section(), { doc: { list: [undefined], doc: { title: undefined } } });
  assert.equal(own.rows[1].value, 'Local');
});

test('nesting past DEPTH is refused, primitives included, and a memo hit keeps its height', () => {
  assert.equal(DEPTH, 256);
  assert.equal(plan(section(), { doc: { deep: nest(DEPTH - 2) } }).rows.length, 2);
  refuses(() => plan(section(), { doc: { deep: nest(DEPTH - 1) } }), 'section', /deeper/);
  assert.equal(plan(section(), { doc: { deep: nest(DEPTH - 2, {}) } }).rows.length, 2);
  const shared = nest(DEPTH - 10);
  refuses(() => plan(section(), { doc: { a: shared, b: nest(10, shared) } }), 'section', /deeper/);
  refuses(() => plan(section(), { doc: { b: nest(10, shared), a: shared } }), 'section', /deeper/);
  /** @type {{ doc: Record<string, unknown> }} */ const cycle = { doc: {} };
  cycle.doc.self = cycle;
  refuses(() => plan(section(), cycle), 'section', /cycle/);
});

test('memo hits, primitives and undefined fields all spend the per-call budget', () => {
  assert.equal(STEPS, 1000000);
  const shared = { title: 'Shared' }, size = 0.6 * STEPS;
  refuses(() => plan(section(), { doc: { many: new Array(size).fill(shared) } }), 'section', /steps/);
  assert.equal(plan(section(), { doc: { many: new Array(size / 2).fill(shared) } }).rows.length, 2);
  refuses(() => plan(section(), { doc: { many: new Array(size).fill(0) } }), 'section', /steps/);
  refuses(() => plan(section(), { doc: { many: new Array(size).fill(undefined) } }), 'section', /steps/);
  for (let i = 0; i < 3; i++) {
    assert.equal(plan(section(), { doc: { many: new Array(size / 2).fill(shared) } }).rows.length, 2);
  }
});

test('listed keys are charged before any key is described', () => {
  /** @type {string[]} */ const keys = [];
  for (let i = 0; i <= STEPS; i++) keys.push(`k${i}`);
  const log = newLog();
  const wide = new Proxy({}, { ownKeys: () => (log.keys++, keys),
    getOwnPropertyDescriptor: (t, k) => (log.described.push(k), undefined) });
  refuses(() => plan(section(), { doc: wide }), 'section', /steps/);
  assert.equal(log.keys, 1);
  assert.equal(log.described.length, 0);
});

test('the reader runs on built-ins taken at load', () => {
  /** @type {[Record<string, unknown>, string][]} */ const patched = [];
  const owners = [Reflect, Reflect, Reflect, Reflect, Array, Number, WeakMap.prototype, WeakMap.prototype, Object];
  const names = ['ownKeys', 'getOwnPropertyDescriptor', 'defineProperty', 'apply', 'isArray', 'isInteger', 'get',
    'set', 'hasOwn'];
  for (let i = 0; i < names.length; i++) patched.push([/** @type {Record<string, unknown>} */ (owners[i]), names[i]]);
  /** @type {unknown[]} */ const saved = [];
  for (let i = 0; i < patched.length; i++) saved.push(patched[i][0][patched[i][1]]);
  try {
    for (let i = 0; i < patched.length; i++) patched[i][0][patched[i][1]] = () => { throw new Error('live'); };
    refuses(() => plan(section(), { doc: { list: [1, , 3] } }), 'options', /length/);
    refuses(() => plan(section(), { doc: { deep: nest(DEPTH) } }), 'section', /deeper/);
  } finally {
    for (let i = 0; i < patched.length; i++) patched[i][0][patched[i][1]] = saved[i];
  }
});

test('the switch hands back the caller\'s own section, and the cursor is read only with blocks', () => {
  const doc = section();
  const change = swap(doc, 'word-doc', { frame: 'compact' });
  assert.equal(change.doc, doc);
  assert.equal(change.workspace.frame, 'compact');
  const log = newLog(), empty = section();
  empty.blocks = [];
  empty.layout.frames.wide.places = /** @type {never} */ ({});
  assert.deepEqual(press(empty, 'Backspace', watched({ blockId: 'x', offset: 0 }, log)).ops, []);
  assert.equal(log.traps, 0);
  const next = press(section(), 'Enter', { blockId: 'intro', offset: 2 }, { newId: 'part' });
  assert.deepEqual(next.workspace.readingOrder, ['intro', 'part', 'title']);
});
