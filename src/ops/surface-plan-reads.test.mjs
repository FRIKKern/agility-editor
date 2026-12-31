// The plan reads its document and options once per call as own data: no getter, setter, planted prototype key, lying
// list or proxy trap decides a report, a failing proxy is asked once per call, and built-ins replaced after load
// change nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';
import { charge, copyOf, newReads, rawOf } from './surface-plan-read.js';

/** @typedef {Parameters<typeof planSurfaceBuild>[1]} Options */
/** @param {unknown} value */
const asOptions = (value) => /** @type {Options} */ (value);

const doc = () => ({ blocks: [{ type: 'heading', id: 'title', binding: { field: 'hero', mode: 'text' } },
  { type: 'action', id: 'next', label: 'Continue', href: '/next' }] });
const fields = () => [{ blockId: 'title', field: 'hero' }];
const options = () => ({ schema: { type: 'page', fields: [{ name: 'hero', type: 'string', title: 'Hero' }] },
  values: { hero: 'Home' }, evidence: { mail: { checkpoint: { fields: fields(), parity: { ok: true } } },
    tui: { checkpoint: { fields: fields(), parity: { ok: true } } } } });
const baseline = planSurfaceBuild(doc(), asOptions(options()));
/** The blocking findings' codes and paths. @param {ReturnType<typeof planSurfaceBuild>} plan */
const blocking = (plan) => plan.diagnostics.filter(({ severity }) => severity === 'blocking')
  .map(({ code, path }) => [code, path]);

const objectProto = /** @type {Record<string, unknown>} */ (Object.prototype);
const arrayProto = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));

/** A proxy that counts every trap and fails any `get`. @param {object} target @param {Record<string, number>} seen */
function counted(target, seen) {
  /** @param {string} name */
  const bump = (name) => { seen[name] = (seen[name] ?? 0) + 1; };
  return new Proxy(target, {
    ownKeys: (t) => { bump('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => { bump('describe'); return Reflect.getOwnPropertyDescriptor(t, k); },
    get: () => { throw new Error('get trap ran'); },
    has: () => { throw new Error('has trap ran'); },
  });
}

test('every own key is described once, Symbol and non-enumerable too, and no get trap runs', () => {
  const raw = options();
  Object.defineProperty(raw, 'hidden', { value: { surfaces: [] }, enumerable: false });
  Object.defineProperty(raw, Symbol('mark'), { value: 1, enumerable: true });
  /** @type {Record<string, number>} */ const seen = {};
  const plan = planSurfaceBuild(doc(), asOptions(counted(raw, seen)));
  assert.deepEqual(plan, baseline);
  assert.deepEqual(seen, { ownKeys: 1, describe: Reflect.ownKeys(raw).length });
});

test('getters, setters and planted prototype keys supply nothing', () => {
  let ran = 0;
  const raw = options();
  Object.defineProperty(raw, 'surfaces', { get: () => { ran += 1; return []; }, enumerable: true });
  const source = doc();
  Object.defineProperty(source.blocks[1], 'id', { get: () => { ran += 1; return 'title'; }, enumerable: true });
  objectProto.surfaces = ['pdf'];
  objectProto.evidence = { mail: { taste: { ok: false } } };
  arrayProto.blocks = [];
  try {
    const plan = planSurfaceBuild(source, asOptions(raw));
    assert.equal(ran, 0);
    assert.deepEqual(blocking(plan), [['block-identity', 'doc.blocks[1]']]);
    assert.equal(planSurfaceBuild(doc(), asOptions(options())).ready, true);
  } finally {
    delete objectProto.surfaces;
    delete objectProto.evidence;
    delete arrayProto.blocks;
  }
});

test('a failing proxy is asked once by the same reader, and every later visit reads the cached failure', () => {
  let traps = 0;
  const hostile = new Proxy({}, { ownKeys: () => { traps += 1; throw new Error('trap'); } });
  const reads = newReads();
  assert.equal(rawOf(reads, hostile), null);
  assert.equal(rawOf(reads, hostile), null);
  assert.equal(copyOf(reads, hostile), null);
  assert.equal(traps, 1);
  const plan = planSurfaceBuild({ blocks: [hostile, hostile, ...doc().blocks] }, asOptions(options()));
  assert.equal(traps, 2);
  assert.deepEqual(blocking(plan), [
    ['block-identity', 'doc.blocks[0]'], ['block-identity', 'doc.blocks[1]'],
  ]);
});

test('a proxy revoked after its first read reads the same at every later visit of the call', () => {
  const block = { type: 'paragraph', id: 'body' };
  const { proxy, revoke } = Proxy.revocable(block, {
    getOwnPropertyDescriptor: (t, k) => {
      const entry = Reflect.getOwnPropertyDescriptor(t, k);
      if (k === 'id') revoke();
      return entry;
    },
  });
  const plan = planSurfaceBuild({ blocks: [proxy, proxy] }, { surfaces: ['web'] });
  assert.deepEqual(plan, planSurfaceBuild({ blocks: [block, block] }, { surfaces: ['web'] }));
  assert.equal(plan.diagnostics[0].code, 'block-identity');
  assert.equal(planSurfaceBuild({ blocks: [proxy] }, { surfaces: ['web'] }).diagnostics[0].code, 'block-identity');
});

test('a list with a key no list holds, a Symbol key or an accessor index is no list', () => {
  const extra = Object.assign(doc().blocks, { note: 'x' });
  const symbol = Object.assign(doc().blocks, { [Symbol('s')]: 1 });
  const accessor = doc().blocks;
  Object.defineProperty(accessor, 1, { get: () => ({ type: 'text', id: 'late' }), enumerable: true });
  for (const blocks of [extra, symbol, accessor]) {
    const plan = planSurfaceBuild({ blocks }, { surfaces: ['web'] });
    assert.deepEqual(plan.diagnostics.map(({ code }) => code), ['block-list', 'empty-web']);
  }
});

test('options that are no record read as none, and defaults are fresh for every call', () => {
  const plain = planSurfaceBuild(doc(), undefined);
  for (const given of [null, 5, 'web', [], () => {}]) {
    assert.deepEqual(planSurfaceBuild(doc(), asOptions(given)), plain);
  }
  plain.builds[0].steps.length = 0;
  plain.diagnostics.push(plain.diagnostics[0]);
  assert.deepEqual(planSurfaceBuild(doc(), undefined).builds[0].steps.length, 3);
  assert.equal(planSurfaceBuild(doc(), undefined).diagnostics.length, plain.diagnostics.length - 1);
});

test('built-ins replaced after load and planted index setters change no plan', () => {
  const saved = new Map();
  const swap = (/** @type {object} */ owner, /** @type {string} */ key, /** @type {unknown} */ value) => {
    saved.set([owner, key], Object.getOwnPropertyDescriptor(owner, key));
    Object.defineProperty(owner, key, { value, configurable: true, writable: true });
  };
  const boom = () => { throw new Error('live built-in ran'); };
  for (const key of ['filter', 'map', 'some', 'every', 'push', 'sort', 'slice', 'entries', 'flatMap']) {
    swap(Array.prototype, key, boom);
  }
  swap(String.prototype, 'trim', boom);
  swap(JSON, 'stringify', boom);
  for (const key of ['get', 'set', 'has']) swap(WeakMap.prototype, key, boom);
  for (const key of ['add', 'has', 'delete']) swap(WeakSet.prototype, key, boom);
  swap(Reflect, 'apply', boom);
  swap(Reflect, 'ownKeys', boom);
  Object.defineProperty(Array.prototype, '0', { set: boom, configurable: true });
  Object.defineProperty(Object.prototype, 'ready', { set: boom, configurable: true });
  let plan;
  try {
    plan = planSurfaceBuild(doc(), asOptions(options()));
  } finally {
    delete Array.prototype[0];
    delete objectProto.ready;
    for (const [[owner, key], entry] of saved) Object.defineProperty(owner, key, entry);
  }
  assert.deepEqual(plan, baseline);
  assert.equal(Object.getPrototypeOf(plan), Object.prototype);
  assert.ok(Object.hasOwn(plan, 'ready') && Object.hasOwn(plan.builds[1], 'ready'));
});

test('a function is no record: its keys are never read, as options or as a block', () => {
  let read = 0;
  const callable = Object.assign(() => {}, { surfaces: ['web'] });
  const watched = new Proxy(callable, { ownKeys: (t) => { read += 1; return Reflect.ownKeys(t); } });
  assert.deepEqual(planSurfaceBuild(doc(), asOptions(watched)), planSurfaceBuild(doc(), undefined));
  assert.equal(planSurfaceBuild(doc(), undefined).ready, false);
  assert.equal(read, 0);
  const block = Object.assign(function block() {}, { type: 'paragraph' });
  Object.defineProperty(block, 'id', { value: 'body', enumerable: true });
  const plan = planSurfaceBuild({ blocks: [block] }, { surfaces: ['web'] });
  assert.deepEqual(blocking(plan), [['block-identity', 'doc.blocks[0]'], ['empty-web', 'doc.blocks']]);
});

test('a trap that throws what another call\'s charge threw is refused as any trap, never escaping the plan', () => {
  const spent = newReads();
  /** @type {unknown} */ let token;
  try {
    charge(spent, Infinity);
  } catch (error) {
    token = error;
  }
  assert.notEqual(token, undefined);
  const hostile = new Proxy({}, { ownKeys: () => { throw token; } });
  const plan = planSurfaceBuild({ blocks: [hostile, ...doc().blocks] }, asOptions(options()));
  assert.deepEqual(blocking(plan), [['block-identity', 'doc.blocks[0]']]);
  assert.doesNotThrow(() => planSurfaceBuild(doc(), asOptions(hostile)));
});
