import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import {
  createShellState as createShell, getShellLayout as layoutOf, reduceShellState as reduce,
} from './shell-state.js';

// The helper's own built-ins, taken before any test plants a replacement.
const defineOwn = Object.defineProperty, describeOwn = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;

const trap = () => { throw new Error('trap'); };
const hostile = () => new Proxy({}, {
  get: trap, getOwnPropertyDescriptor: trap, ownKeys: trap, has: trap, getPrototypeOf: trap,
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
/** @param {unknown} value */
const value = (value) => ({ __proto__: null, value, writable: true, enumerable: false, configurable: true });
/** @param {RegExp} words */
const ours = (words) => (/** @type {any} */ e) => e instanceof TypeError && words.test(e.message);

/** Runs `body` with `descriptors` planted on `proto`, then deletes them and puts back what they replaced and
 * Array.prototype.length (an index planted on Array.prototype grows it).
 * @param {any} proto @param {Record<PropertyKey, any>} descriptors @param {() => void} body */
function planted(proto, descriptors, body) {
  const copy = (/** @type {any} */ d) => d && { __proto__: null, ...d };
  const length = copy(describeOwn(Array.prototype, 'length'));
  /** @type {any} */ const before = { __proto__: null };
  const names = ownKeys(descriptors);
  for (let i = 0; i < names.length; i += 1) before[i] = copy(describeOwn(proto, names[i]));
  try {
    for (let i = 0; i < names.length; i += 1) defineOwn(proto, names[i], descriptors[names[i]]);
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) delete proto[names[i]];
    for (let i = 0; i < names.length; i += 1) {
      if (before[i]) defineOwn(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    defineOwn(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
}

/** States and layouts through every action that makes a new state; no Array method is used here. */
function run() {
  const start = createShell('page-builder', { mode: 'side-by-side-taste', width: 1280, splitRatio: 0.6 });
  const email = reduce(start, { type: 'set-surface', surface: 'email' });
  const narrow = reduce(email, { type: 'set-width', width: 320 });
  const closed = reduce(start, { type: 'set-panel', panel: 'comparison', collapsed: true });
  const cycled = reduce(start, { type: 'cycle-focus', direction: 'previous' });
  const ratio = reduce(start, { type: 'set-split-ratio', ratio: 2 });
  const tui = reduce(reduce(start, { type: 'set-focus', zone: 'comparison' }), { type: 'set-profile',
    profileId: 'tui-workspace' });
  const single = reduce(tui, { type: 'set-mode', mode: 'single-surface' });
  const states = [start, email, narrow, closed, cycled, ratio, tui, single];
  return { states, layouts: [layoutOf(start), layoutOf(narrow), layoutOf(closed), layoutOf(tui), layoutOf(single)] };
}

const plain = (/** @type {any} */ result) => JSON.parse(JSON.stringify(result));
const baseline = plain(run());

test('Object.prototype supplies no option, action or state key', () => {
  const start = createShell();
  /** @type {any} */ let made;
  /** @type {any} */ let layout;
  /** @type {any} */ let moved;
  planted(Object.prototype, { mode: value('field-drawer'), width: value(10), splitRatio: value(0.75),
    activeSurface: value('email'), type: value('set-width') }, () => {
    made = createShell();
    layout = layoutOf(start);
    moved = reduce(start, /** @type {any} */ ({ width: 320 }));
  });
  deepEqual(made, start);
  deepEqual(layout.panel, { id: 'inspector', expanded: true, autoCollapsed: false });
  equal(moved, start);
  const inherited = Object.create({ type: 'set-width', width: 320 });
  equal(reduce(start, inherited), start);
  deepEqual(createShell('page-builder', Object.create({ mode: 'field-drawer', width: 10 })), start);
});

test('a getter or hidden key holds nothing, and no getter runs', () => {
  let ran = 0;
  const options = { get mode() { ran += 1; return 'field-drawer'; } };
  Object.defineProperty(options, 'width', { value: 320, enumerable: false });
  deepEqual(createShell('page-builder', /** @type {any} */ (options)), createShell());
  const start = createShell();
  equal(reduce(start, /** @type {any} */ ({ get type() { ran += 1; return 'set-width'; }, width: 320 })), start);
  equal(reduce(start, /** @type {any} */ ({ type: 'set-width', get width() { ran += 1; return 320; } })), start);
  const hidden = Object.defineProperty({ type: 'set-width' }, 'width', { value: 320, enumerable: false });
  equal(reduce(start, /** @type {any} */ (hidden)), start);
  equal(ran, 0);
});

test('a hostile or revoked proxy is refused with our own error, and an action is a no-op', () => {
  const start = createShell();
  for (const options of [hostile(), revoked()]) {
    throws(() => createShell('page-builder', /** @type {any} */ (options)), ours(/Expected readable shell options/));
  }
  for (const action of [hostile(), revoked(), new Proxy({ type: 'set-width' }, { getOwnPropertyDescriptor:
    (t, key) => key === 'width' ? trap() : Reflect.getOwnPropertyDescriptor(t, key) })]) {
    equal(reduce(start, /** @type {any} */ (action)), start);
  }
  const bad = { ...start, collapsedPanels: hostile() };
  for (const state of [hostile(), revoked(), bad]) {
    throws(() => layoutOf(/** @type {any} */ (state)), ours(/Expected a shell state/));
    throws(() => reduce(/** @type {any} */ (state), { type: 'set-width', width: 5 }), ours(/Expected a shell state/));
  }
  throws(() => createShell('page-builder', null), ours(/shell options/));
});

test('a width that is no number is refused before any comparison converts it', () => {
  let ran = 0;
  const start = createShell('page-builder', { width: 1280 });
  const counted = { valueOf() { ran += 1; return 320; } };
  for (const width of [new Proxy({}, { get: trap }), revoked(), counted, Symbol('width'), '320']) {
    const state = /** @type {any} */ ({ ...start, width });
    throws(() => layoutOf(state), ours(/^Expected a shell state$/));
    throws(() => reduce(state, { type: 'set-mode', mode: 'compact-focus' }), ours(/^Expected a shell state$/));
  }
  equal(ran, 0);
  deepEqual(layoutOf({ ...start, width: null }), layoutOf(createShell()));
  equal(layoutOf({ ...start, width: 320 }).narrow, true);
});

test('each (object, key) is described once per call, even when the state is the action, and never read by get', () => {
  /** @type {string[]} */ const seen = [];
  /** @type {string[]} */ const got = [];
  const watch = (/** @type {any} */ target, /** @type {string} */ tag) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      seen.push(`${tag}:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    get(t, key, receiver) { got.push(`${tag}:${String(key)}`); return Reflect.get(t, key, receiver); },
  });
  const start = createShell('page-builder', { width: 1280 });
  const both = watch({ ...start, collapsedPanels: watch({ ...start.collapsedPanels }, 'c'), type: 'set-focus',
    zone: 'inspector' }, 's');
  const focused = reduce(both, both);
  deepEqual(focused, reduce(start, { type: 'set-focus', zone: 'inspector' }));
  deepEqual(seen, ['s:type', 's:zone', 's:profileId', 's:mode', 's:activeSurface', 's:width', 's:splitRatio',
    's:focusZone', 's:collapsedPanels', 'c:inspector', 'c:comparison', 'c:fields']);
  seen.length = 0;
  const same = watch({ ...start, type: 'set-width' }, 's');
  equal(reduce(same, same), same);
  deepEqual(seen.filter((key) => key === 's:width'), ['s:width']);
  deepEqual(got, []);
});

test('replaced Array, Object, Number, Math and Map members change no state and no layout', () => {
  /** @type {any} */ let inside;
  const none = () => undefined;
  planted(Array.prototype, { includes: value(() => false), find: value(none), indexOf: value(() => -1),
    push: value(() => 0), [Symbol.iterator]: value(function* () { /* empty */ }) }, () => {
    planted(Object, { hasOwn: value(() => false), freeze: value((/** @type {any} */ o) => o),
      getOwnPropertyDescriptor: value(none), defineProperty: value(none) }, () => {
      planted(Number, { isFinite: value(() => false) }, () => {
        planted(Math, { max: value(() => 0.5), min: value(() => 0.5) }, () => {
          planted(Map.prototype, { get: value(none), set: value(none) }, () => { inside = run(); });
        });
      });
    });
  });
  equal(Array.prototype.length, 0);
  deepEqual(plain(inside), baseline);
  for (const state of inside.states) ok(Object.isFrozen(state) && Object.isFrozen(state.collapsedPanels));
});

test('setters on Array.prototype indexes and get or set on Object.prototype intercept no output', () => {
  /** @type {any} */ let inside;
  let hits = 0;
  const hit = () => { hits += 1; };
  planted(Array.prototype, { 2: { __proto__: null, get: none, set: hit, configurable: true } }, () => {
    planted(Object.prototype, { get: value(hit), set: value(hit), focusZone: { __proto__: null, get: none, set: hit,
      configurable: true }, expanded: { __proto__: null, get: none, set: hit, configurable: true } }, () => {
      inside = run();
    });
  });
  equal(Array.prototype.length, 0);
  deepEqual(plain(inside), baseline);
  equal(hits, 0);
  deepEqual(baseline.layouts[0].focusZones, ['surface-tabs', 'surface', 'comparison']);
});

function none() { return undefined; }
