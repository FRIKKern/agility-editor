// The terminal key router reads its section, options, bindings, key inputs and focus state as own data, once per
// call, with built-ins taken at load: a planted prototype member, a getter, a revoked or throwing proxy, a list that
// is not exact, a cycle, a shared chain or a replaced built-in cannot steer a route. Every fixture is synthetic, and
// every global change is undone in finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTuiKeyRouter } from './tui-keys.js';

/** A synthetic Web section. */
function guide() {
  return loose({
    type: 'section', id: 'guide', blocks: [
      { id: 'title', type: 'heading', level: 1, text: 'Island guide' },
      { id: 'sail', type: 'action', binding: { field: 'travel.booking', mode: 'link' } },
      { id: 'intro', type: 'paragraph' },
    ],
    layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: {
      title: { area: [1, 1, 2, 7] }, sail: { area: [1, 7, 2, 25] }, intro: { area: [3, 1, 4, 25] },
    } } } },
  });
}

const INVALID = 'invalid-binding';
const F2 = { chord: 'F2', command: 'undo' };
const codes = (router) => router.findings.map((f) => [f.code, f.path]);

/** Defines `descriptor` at `key` on `target` for the length of `run`, then puts back what was there. */
function planted(target, key, descriptor, run) {
  const before = Object.getOwnPropertyDescriptor(target, key), length = target === Array.prototype ? 0 : -1;
  Object.defineProperty(target, key, { configurable: true, ...descriptor });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else delete target[key];
    if (length === 0) Array.prototype.length = 0;
  }
}

/** The value, untyped: fixtures here are deliberately not the shapes the types promise. */
function loose(value) {
  return value;
}

// Called untyped, so a fixture may break the shapes the router's types promise.
const routerFor = loose(createTuiKeyRouter);

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const throwing = () => new Proxy([], { ownKeys() { throw new Error('trap ran'); },
  getOwnPropertyDescriptor() { throw new Error('trap ran'); }, get() { throw new Error('trap ran'); } });

test('planted Object.prototype bindings, profile and targetId steer nothing', () => {
  const router = planted(Object.prototype, 'bindings', { value: [F2] }, () =>
    planted(Object.prototype, 'profile', { value: 'word-doc' }, () => routerFor(guide())));
  assert.deepEqual(router.findings, []);
  assert.equal(router.dispatch('F2').effect, null);
  assert.equal(router.dispatch('Ctrl+P').effect?.type, 'toggle-preview');
  const step = planted(Object.prototype, 'targetId', { get: () => 'intro' }, () => router.dispatch('Ctrl+G'));
  assert.deepEqual(step.effect, { type: 'choose-block', blockIds: ['title', 'sail', 'intro'] });
  assert.equal(step.state.blockId, null);
});

test('a getter in a binding, input or state never runs and supplies nothing', () => {
  let runs = 0;
  const alias = { get chord() { runs++; return 'F2'; }, command: 'undo' };
  const router = routerFor(guide(), { bindings: [alias] });
  assert.deepEqual(codes(router), [[INVALID, 'bindings[0]']]);
  const input = { chord: 'Ctrl+G', get targetId() { runs++; return 'intro'; } };
  assert.equal(router.dispatch(input).effect?.type, 'choose-block');
  const state = { blockId: null, scrollTop: 0, get stage() { runs++; return 1; } };
  assert.equal(router.dispatch('Ctrl+P', loose(state)).effect?.stage, 1);
  assert.equal(runs, 0);
});

test('revoked and throwing proxies read as no value instead of a raw TypeError', () => {
  const router = routerFor(guide(), revoked());
  assert.deepEqual(router.findings, []);
  const unreadable = routerFor(guide(), { bindings: throwing() });
  assert.deepEqual(unreadable.findings, []);
  assert.equal(unreadable.dispatch('Tab').effect?.type, 'focus');
  assert.deepEqual(codes(routerFor(guide(), { bindings: [revoked(), F2] })), [[INVALID, 'bindings[0]']]);
  assert.equal(router.dispatch(revoked()).effect, null);
  assert.equal(router.dispatch('Tab', revoked()).effect?.type, 'focus');
  assert.deepEqual(router.simulate(throwing()).steps, []);
  assert.deepEqual(router.simulate([revoked(), 'Tab']).steps.map((s) => s.effect?.type ?? null),
    [null, 'focus']);
});

test('a binding list that is not exact (symbol key, hole, accessor, lying length) adds no alias', () => {
  const symbol = Object.assign([F2], { [Symbol('extra')]: 1 });
  const named = Object.assign([F2], { extra: 1 });
  const accessor = Object.defineProperty([], '0', { get: () => F2, enumerable: true, configurable: true });
  const own = Reflect.getOwnPropertyDescriptor;
  const lying = new Proxy([F2], { ownKeys: () => ['0', '1', 'length'],
    getOwnPropertyDescriptor: (target, key) => key === '1' ? undefined : own(target, key) });
  const long = new Proxy([F2], { getOwnPropertyDescriptor: (target, key) => key === 'length'
    ? { value: 2, writable: true, enumerable: false, configurable: false } : own(target, key) });
  for (const bindings of [symbol, named, accessor, lying, long]) {
    const router = routerFor(guide(), { bindings });
    assert.deepEqual(router.findings, []);
    assert.equal(router.dispatch('F2').effect, null);
  }
  const holey = planted(Array.prototype, '0', { value: F2, writable: true }, () =>
    routerFor(guide(), { bindings: new Array(1) }));
  assert.deepEqual(holey.findings, []);
  assert.equal(holey.dispatch('F2').effect, null);
  const exact = routerFor(guide(), { bindings: Object.assign([F2], { length: 1 }) });
  assert.equal(exact.dispatch('F2').effect?.type, 'undo');
  assert.deepEqual(codes(routerFor(guide(), { bindings: 'F2' })), [[INVALID, 'bindings']]);
});

test('each object is read once per call, an alias across inputs and state included', () => {
  /** @type {Record<string, number>} */ const traps = { ownKeys: 0, describe: 0, get: 0, prototype: 0 };
  const counted = (/** @type {object} */ target) => new Proxy(target, {
    ownKeys: (t) => (traps.ownKeys++, Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (traps.describe++, Reflect.getOwnPropertyDescriptor(t, k)),
    get: (t, k, r) => (traps.get++, Reflect.get(t, k, r)),
    getPrototypeOf: (t) => (traps.prototype++, Reflect.getPrototypeOf(t)),
  });
  const router = routerFor(guide());
  const jump = counted({ chord: 'Ctrl+G', targetId: 'intro' });
  const state = counted({ blockId: null, bindingPath: null, scrollTop: 0, stage: 1, note: jump });
  const run = router.simulate(counted([jump, 'Tab', jump]), state);
  assert.deepEqual(run.steps.map((s) => s.state.blockId), ['intro', null, 'intro']);
  assert.equal(run.state.note.chord, 'Ctrl+G');
  // The list (4 keys), the jump (2 keys, met three times) and the state (5 keys): each listed once, each key once.
  assert.deepEqual(traps, { ownKeys: 3, describe: 11, get: 0, prototype: 0 });
});

test('a cycle is cut, and a copy cut short on one path is never reused on another', () => {
  const x = loose({}), s = loose({ x });
  x.s = s;
  const state = { blockId: null, bindingPath: null, scrollTop: 0, stage: 1, note: { a: x, b: s } };
  const kept = loose(routerFor(guide()).dispatch('F9', loose(state)).state);
  assert.notEqual(kept.note, state.note);
  assert.equal(kept.note.a.s.x, undefined);
  assert.equal(typeof kept.note.b.x, 'object');
  assert.equal(kept.note.b.x.s, undefined);
});

test('a shared chain with a cycle under it and a very deep chain both end', () => {
  let node = loose({});
  const root = node;
  for (let i = 0; i < 40; i++) {
    const next = {};
    node.l = next;
    node.r = next;
    node = next;
  }
  node.back = root;
  const started = Date.now();
  const router = routerFor(guide());
  const step = router.dispatch('Tab', loose({ blockId: null, scrollTop: 0, stage: 1, note: root }));
  assert.equal(step.state.blockId, 'title');
  assert.ok(Date.now() - started < 10000);
  let deep = loose({});
  for (let i = 0; i < 100000; i++) deep = { deep };
  assert.equal(router.dispatch('Tab', loose({ blockId: null, stage: 1, deep })).state.blockId, 'title');
});

/** Runs `run` with each named member replaced by one that throws, then puts every member back. */
function replaced(swaps, run) {
  const saved = swaps.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
  try {
    for (let i = 0; i < swaps.length; i++) {
      Object.defineProperty(swaps[i][0], swaps[i][1],
        { configurable: true, writable: true, value() { throw new Error('live'); } });
    }
    return run();
  } finally {
    for (let i = 0; i < swaps.length; i++) Object.defineProperty(swaps[i][0], swaps[i][1], saved[i]);
  }
}

test('replaced String, Array, Map and Set members change no keymap or route', () => {
  const make = () => routerFor(guide(), { bindings: [{ chord: ' Alt + T ', command: 'toggle-preview' }] });
  const keys = ['Tab', 'alt+t', 'ArrowRight', 'Ctrl+G', 'F9'], expected = make().simulate(keys);
  // The section's transform (tui-transform.js) still calls a live trim and Set, so the keymap is built with the
  // members only this module used to call replaced; routing calls nothing live.
  const built = replaced([[String.prototype, 'toLowerCase'], [String.prototype, 'split'], [Map.prototype, 'get']],
    make);
  assert.deepEqual(built.findings, []);
  const router = make();
  const got = replaced([[String.prototype, 'trim'], [String.prototype, 'toLowerCase'], [String.prototype, 'split'],
    [Array.prototype, 'map'], [Array.prototype, 'includes'], [Array.prototype, 'push'], [Array.prototype, 'find'],
    [Array.prototype, 'slice'], [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Set.prototype, 'has'],
    [Object, 'hasOwn'], [Object, 'freeze'], [Reflect, 'ownKeys']], () => router.simulate(keys));
  assert.deepEqual(got, expected);
  assert.deepEqual(built.simulate(keys), expected);
});

test('no global change outlives a test', () => {
  assert.equal(Array.prototype.length, 0);
  for (const key of ['bindings', 'profile', 'targetId']) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
});
