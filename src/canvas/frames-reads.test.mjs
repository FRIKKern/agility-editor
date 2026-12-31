// effectiveFrame, availableFrames, resolvePlaces, placeOf and tokenVar read a section as own data: no prototype,
// getter or throwing proxy supplies a frame, a reference, places or columns, each (object, key) and each key list is
// read once per call even when frames are shared, and built-ins replaced after load change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableFrames, effectiveFrame, frameAt, placeOf, resolvePlaces, tokenVar } from './frames.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, SavedError = Error;
const keys = Object.keys, hasOwn = Object.hasOwn;

/** A wide-only section: its compact frame is implied and drawn from the M0 suggestion. @returns {any} */
const section = (frames = wideOnly()) => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }, { type: 'text', id: 'b2' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames },
});
/** @returns {any} */
const wideOnly = () => ({ wide: { cols: 12, ref: true, places: { b1: { area: [1, 1, 3, 7] },
  b2: { area: [1, 7, 3, 13] } } } });
const M0 = resolvePlaces(section(), 'compact');
const PINNED = { b1: { area: [1, 1, 2, 9] } };

/** Runs `fn` with each [obj, key, value] set, then puts back what was there.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const [obj, key, value] = list[0], was = describe(obj, key);
  define(obj, key, { value, writable: true, configurable: true });
  try {
    return patched(list.slice(1), fn);
  } finally {
    if (was) define(obj, key, was);
    else delete obj[key];
  }
}

/** A proxy that counts every get, own-property read and key listing. @param {object} target */
function counted(target) {
  const n = Object.create(null);
  const bump = (/** @type {PropertyKey} */ k) => { n[String(k)] = (n[String(k)] || 0) + 1; };
  const proxy = new Proxy(target, {
    get: (t, k, r) => (bump(k), Reflect.get(t, k, r)),
    getOwnPropertyDescriptor: (t, k) => (bump(k), Reflect.getOwnPropertyDescriptor(t, k)),
    ownKeys: (t) => (bump('#keys'), Reflect.ownKeys(t)),
  });
  return { proxy: /** @type {any} */ (proxy), n };
}
const twice = (/** @type {Record<string, number>} */ n) => keys(n).filter((k) => n[k] > 1);

const thrower = () => /** @type {any} */ (new Proxy({}, {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
  has() { throw new SavedError('has'); },
}));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return /** @type {any} */ (r.proxy); };

test('a prototype names no frame, no reference frame and no columns', () => {
  const bare = section();
  delete bare.layout.frames;
  const inherited = patched([[Object.prototype, 'frames', wideOnly()]], () => effectiveFrame(bare, 'compact'));
  const two = section({ a: { cols: 8 }, b: { cols: 12, ref: true } });
  const ref = patched([[Object.prototype, 'ref', true]], () => effectiveFrame(two, 'nope'));
  const cols = patched([[Object.prototype, 'cols', 4]], () => resolvePlaces(section(), 'compact'));
  assert.equal(inherited, 'compact', 'an inherited frames record named a frame');
  assert.equal(ref, 'b', 'an inherited ref made the first frame the reference');
  assert.deepEqual(cols, M0, 'inherited columns drew the derived frame');
  assert.equal(hasOwn(Object.prototype, 'cols'), false);
});

test('a getter is never run and supplies nothing, in a place too', () => {
  let runs = 0;
  const hiddenLayout = section();
  define(hiddenLayout, 'layout', { enumerable: true, get() { runs++; return section().layout; } });
  const frames = wideOnly();
  define(frames, 'compact', { enumerable: true, get() { runs++; return { cols: 8, places: PINNED }; } });
  const refs = section({ a: { cols: 8, get ref() { runs++; return true; } }, b: { cols: 12, ref: true } });
  const colsGetter = wideOnly();
  define(colsGetter.wide, 'cols', { enumerable: true, get() { runs++; return 4; } });
  const got = [effectiveFrame(hiddenLayout, 'wide'), resolvePlaces(section(frames), 'compact'),
    effectiveFrame(refs, 'nope'), resolvePlaces(section(colsGetter), 'wide'),
    placeOf(/** @type {any} */ ({ get b1() { runs++; return PINNED.b1; } }), 'b1')];
  assert.deepEqual(got, ['wide', M0, 'b', resolvePlaces(section(), 'wide'), undefined]);
  assert.equal(runs, 0);
});

test('each (object, key) and each key list is read once per call, a shared frame too', () => {
  const build = () => {
    const wide = counted(wideOnly().wide), frames = counted({ wide: wide.proxy });
    const layout = counted({ ...section().layout, frames: frames.proxy });
    const s = counted({ ...section(), layout: layout.proxy });
    return { s: s.proxy, all: [s.n, layout.n, frames.n, wide.n] };
  };
  /** @type {((s: any) => unknown)[]} */
  const calls = [(s) => resolvePlaces(s, 'compact'), (s) => effectiveFrame(s, 'x'), (s) => availableFrames(s),
    (s) => resolvePlaces(s, 'wide')];
  const got = calls.map((call) => {
    const { s, all } = build(), out = call(s);
    assert.deepEqual(all.map(twice), [[], [], [], []]);
    return out;
  });
  assert.deepEqual(got, [M0, 'wide', ['wide', 'compact'], resolvePlaces(section(), 'wide')]);
  const shared = counted({ cols: 12, ref: true }), places = counted(wideOnly().wide.places);
  const both = resolvePlaces(section({ wide: shared.proxy, compact: shared.proxy }), 'compact');
  const pinned = resolvePlaces(section({ wide: { cols: 12, ref: true, places: places.proxy } }), 'wide');
  assert.deepEqual([twice(shared.n), twice(places.n)], [[], []]);
  assert.deepEqual(both, resolvePlaces(section({ wide: { cols: 12, ref: true }, compact: { cols: 12, ref: true } }),
    'compact'));
  assert.equal(pinned, places.proxy);
});

test('the M0 suggestion reads a shared block, place, area or focal point once per call', () => {
  const plain = section(), s = section(), focal = counted([0.5, 0.5]), area = counted([1, 1, 3, 7]);
  const block = counted({ type: 'text', id: 'b1' }), place = counted({ area: [1, 7, 3, 13] });
  plain.layout.frames.wide.places = { b1: { area: [1, 1, 3, 7], focal: [0.5, 0.5] },
    b2: { area: [1, 1, 3, 7], focal: [0.5, 0.5] }, b3: { area: [1, 7, 3, 13] }, b4: { area: [1, 7, 3, 13] } };
  plain.blocks = [{ type: 'text', id: 'b1' }, { type: 'text', id: 'b1' }];
  s.layout.frames.wide.places = { b1: { area: area.proxy, focal: focal.proxy },
    b2: { area: area.proxy, focal: focal.proxy }, b3: place.proxy, b4: place.proxy };
  const blocks = counted([block.proxy, block.proxy]);
  s.blocks = blocks.proxy;
  const got = resolvePlaces(s, 'compact');
  assert.deepEqual([twice(focal.n), twice(area.n), twice(block.n), twice(place.n), twice(blocks.n)],
    [[], [], [], [], []]);
  assert.deepEqual(got, resolvePlaces(plain, 'compact'));
});

test('a throwing or revoked proxy holds nothing and throws nothing', () => {
  const s = thrower(), frames = section(thrower()), frame = section({ wide: thrower() });
  const pinnedRevoked = section({ wide: { cols: 12, ref: true, places: revoked() } });
  const results = [
    effectiveFrame(s, 'wide'), availableFrames(s), resolvePlaces(s, 'wide'),
    effectiveFrame(frames, 'wide'), availableFrames(frames), resolvePlaces(frames, 'compact'),
    effectiveFrame(frame, 'compact'), availableFrames(frame), resolvePlaces(frame, 'wide'),
    effectiveFrame(revoked(), 'wide'), placeOf(revoked(), 'b1'), placeOf(thrower(), 'b1'),
  ];
  assert.deepEqual(results, ['wide', [], {}, 'wide', [], {}, 'wide', ['wide'], {}, 'wide', undefined, undefined]);
  const derived = resolvePlaces(section({ wide: { cols: 12, ref: true } }), 'wide');
  assert.deepEqual(resolvePlaces(pinnedRevoked, 'wide'), derived, 'revoked places were drawn as pinned');
});

test('a hidden frame is no frame, as frameAt reads it', () => {
  const s = section({ compact: { cols: 8, places: PINNED } });
  define(s.layout.frames, 'wide', { value: { cols: 12, ref: true, places: PINNED } });
  assert.equal(frameAt(s, 'wide'), undefined);
  assert.equal(effectiveFrame(s, 'wide'), 'compact');
  assert.deepEqual(availableFrames(s), ['compact']);
  assert.equal(resolvePlaces(s, 'wide'), s.layout.frames.compact.places);
  assert.equal(placeOf(s.layout.frames.compact.places, 'b2'), undefined);
});

test('built-ins replaced after load change nothing', () => {
  const two = section({ a: { cols: 8 }, b: { cols: 12, ref: true } });
  const none = () => [], miss = () => undefined, yes = () => true;
  const got = patched([[Object, 'keys', none], [Object, 'values', none], [Array.prototype, 'find', miss],
    [Object, 'hasOwn', yes], [RegExp.prototype, 'exec', () => null], [String.prototype, 'replace', () => 'x'],
    [String.prototype, 'match', () => null], [Array.prototype, 'push', () => 0]],
  () => [effectiveFrame(two, 'nope'), availableFrames(section()), placeOf(/** @type {any} */ ({}), 'constructor'),
    tokenVar('token:row.m', 'fallback')]);
  // The M0 suggestion itself (geometry/derive.js) is out of scope here: only the reads that lead to it are patched.
  const derived = patched([[Object, 'keys', none], [Object, 'values', none], [Array.prototype, 'find', miss]],
    () => resolvePlaces(section(), 'compact'));
  const mapped = patched([[Map.prototype, 'get', miss], [Map.prototype, 'set', miss], [Map.prototype, 'has', yes]],
    () => effectiveFrame(two, 'nope'));
  assert.deepEqual(got, ['b', ['wide', 'compact'], undefined, 'var(--bark-grid-row-m, var(--agility-row-m))']);
  assert.deepEqual([derived, mapped], [M0, 'b']);
});
