// The words a move, a drop and Layout's Apply say read their sections, ids and fields once, as own data: no planted
// prototype member, getter, inconsistent list, trap or replaced built-in changes them, and nothing throws.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as readers from './landed-said.js';

/** The three readers, taking any value, as a page may pass them.
 * @type {Record<'landedSaid' | 'overlapSaid' | 'landingSaid', (...args: unknown[]) => string>} */
const { landedSaid, landingSaid, overlapSaid } = /** @type {never} */ (readers);

const ROWS = 'Row 1, column 1. The 2 empty rows above it close.';
const OVER = 'Overlaps Paragraph: one hides part of the other.';

/** @typedef {{ area: number[] }} Place */
/** @typedef {{ type: string, id: string, blocks: object[], layout: { mode: string, frames: { wide: { cols: number,
 * ref: boolean, places: Record<string, Place> } } } }} Page */

/** Any value as the module's argument, as a page would pass it. @param {unknown} value @returns {never} */
const given = (value) => /** @type {never} */ (value);

/** A section whose one wide reference frame places block m at `m` and paragraph o at row 1, columns 1 to 3.
 * @param {number[]} m @returns {Page} */
const page = (m) => ({
  type: 'section', id: 's',
  blocks: [{ type: 'heading', id: 'm', text: 'Moved' }, { type: 'paragraph', id: 'o', text: 'Other' }],
  layout: { mode: 'place', frames: { wide: { cols: 24, ref: true,
    places: { m: { area: m }, o: { area: [1, 1, 2, 4] } } } } },
});
const now = () => page([1, 1, 2, 7]), open = () => page([3, 8, 4, 14]);

/** Every word the three readers say of `section`, `open` and `ids`. @param {unknown} section @param {unknown} was
 * @param {unknown} ids */
const words = (section, was, ids = ['m']) => [landedSaid(given(section), 'wide', 'm', given(was)),
  overlapSaid(given(section), 'wide', given(ids), given(was), undefined, true),
  landingSaid(given(section), 'wide', 'm', given(was), given(was))];

test('own data says where the block lands and what it covers', () => {
  const said = words(now(), open());
  equal(said[0], ROWS);
  equal(said[1], OVER);
  equal(said[2], `${ROWS} ${OVER}`);
});

test('a member planted on Object.prototype or an index setter on Array.prototype supplies no place or id', () => {
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype), arrays = Array.prototype;
  let sets = 0;
  proto.layout = { frames: { wide: { cols: 24, ref: true, places: { m: { area: [1, 1, 2, 7] },
    o: { area: [1, 1, 2, 4] } } } } };
  proto.area = [9, 9, 10, 10];
  proto.id = 'o';
  for (let i = 0; i < 6; i += 1) {
    Object.defineProperty(arrays, i, { configurable: true, get: () => 'planted', set: () => { sets += 1; } });
  }
  /** @type {string[]} */ let said = [];
  try {
    const before = { type: 'section', id: 's', blocks: now().blocks }; // no own layout: nothing overlapped before
    const section = now();
    Object.defineProperty(section.blocks, 2, { value: { type: 'quote', text: 'No own id' }, enumerable: true });
    said = [overlapSaid(section, 'wide', ['m'], given(before), undefined, true),
      landingSaid(section, 'wide', 'm', open(), given(before)), landedSaid(section, 'wide', 'm', given(before))];
  } finally {
    delete proto.layout;
    delete proto.area;
    delete proto.id;
    for (let i = 0; i < 6; i += 1) delete arrays[i];
  }
  equal(said[0], OVER, 'an inherited layout is none');
  equal(said[1], `${ROWS} ${OVER}`);
  equal(said[2], '', 'a section with no own layout places nothing');
  equal(sets, 0, 'no index setter ran');
});

test('a getter never runs, and a block read through one is no block', () => {
  let runs = 0;
  const section = now();
  Object.defineProperty(section.blocks[1], 'id', { enumerable: true, get() { runs += 1; return 'o'; } });
  Object.defineProperty(section.blocks[0], 'text', { enumerable: true, get() { runs += 1; return 'Got'; } });
  equal(overlapSaid(section, 'wide', ['m'], open(), undefined, true), '');
  equal(landingSaid(section, 'wide', 'm', open(), open()), ROWS);
  equal(runs, 0);
});

/** A proxy over `target` that counts each trap by `name` and key. @param {object} target @param {string} name
 * @param {Map<string, number>} reads */
function counted(target, name, reads) {
  const tick = (/** @type {string} */ trap, /** @type {PropertyKey} */ key) => {
    const at = `${name} ${trap} ${String(key)}`;
    reads.set(at, (reads.get(at) ?? 0) + 1);
  };
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    has(t, key) { tick('has', key); return Reflect.has(t, key); },
    ownKeys(t) { tick('keys', ''); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
    getPrototypeOf(t) { tick('proto', ''); return Reflect.getPrototypeOf(t); },
  });
}

/** `value` with every object in it counted under its path. @param {unknown} value @param {string} path
 * @param {Map<string, number>} reads @returns {unknown} */
function countedAll(value, path, reads) {
  if (value === null || typeof value !== 'object') return value;
  const own = /** @type {Record<string, unknown>} */ (value);
  for (const key of Object.keys(own)) own[key] = countedAll(own[key], `${path}.${key}`, reads);
  return counted(own, path, reads);
}

test('each key, list length and key list is read once per call, through a descriptor, shared or not', () => {
  for (const [name, call] of /** @type {[string, (s: unknown, o: unknown) => string][]} */ ([
    ['landedSaid', (s, o) => landedSaid(s, 'wide', 'm', o)],
    ['overlapSaid', (s, o) => overlapSaid(s, 'wide', ['m'], o, undefined, true)],
    ['landingSaid', (s, o) => landingSaid(s, 'wide', 'm', o, o)],
  ])) {
    const reads = new Map();
    const said = call(countedAll(now(), 'now', reads), countedAll(open(), 'open', reads));
    equal(said, words(now(), open())[name === 'landedSaid' ? 0 : name === 'overlapSaid' ? 1 : 2], name);
    for (const [at, count] of reads) {
      equal(count, 1, `${name}: ${at}`);
      equal(/ (get|has) /.test(at), false, `${name}: ${at}`);
    }
    equal(reads.get('now.layout.frames.wide.places.m.area describe length'), 1, `${name} read the area's length`);
  }
});

test('a list whose index keys do not number its length is no list', () => {
  const ids = new Proxy(['m', 'm'], { ownKeys: () => ['0', 'length'] });
  equal(overlapSaid(now(), 'wide', ids, open(), undefined, true), '');
  const section = now();
  section.blocks = new Proxy(section.blocks, { ownKeys: () => ['0', '1', '2', 'length'],
    getOwnPropertyDescriptor: (t, key) => key === '2' ? { value: t[1], enumerable: true, configurable: true }
      : Reflect.getOwnPropertyDescriptor(t, key) });
  equal(overlapSaid(section, 'wide', ['m'], open(), undefined, true), '');
});

test('a revoked proxy or a trap that throws says nothing, and its error is never touched', () => {
  let touched = 0;
  const touch = () => { touched += 1; return null; };
  const error = new Proxy({}, { get: touch, getPrototypeOf: touch, has: () => Boolean(touch()) });
  const throwing = new Proxy({}, { ownKeys() { throw error; }, get() { throw error; } });
  const gone = Proxy.revocable({}, {});
  gone.revoke();
  for (const bad of [gone.proxy, throwing]) {
    equal(landedSaid(bad, 'wide', 'm', open()), '');
    equal(landedSaid(now(), 'wide', 'm', bad), '');
    equal(overlapSaid(bad, 'wide', ['m'], open(), undefined, true), '');
    equal(overlapSaid(now(), 'wide', bad, open(), undefined, true), '');
    equal(landingSaid(now(), 'wide', 'm', open(), bad), `${ROWS} ${OVER}`);
    const section = now();
    section.blocks[1] = bad;
    equal(landingSaid(section, 'wide', 'm', open(), open()), ROWS, 'an unreadable block covers nothing');
  }
  equal(touched, 0);
});

test('a page that replaces built-ins changes no words', () => {
  const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
  /** @type {[object, string, PropertyDescriptor | undefined][]} */ const saved = [];
  /** @param {object} owner @param {string} key @param {unknown} value */
  const swap = (owner, key, value) => {
    saved[saved.length] = [owner, key, describe(owner, key)];
    define(owner, key, { value, configurable: true, writable: true });
  };
  /** @type {string[]} */ let said = [];
  try {
    for (const key of ['filter', 'some', 'includes', 'map', 'join', 'slice', 'at', 'find', 'push', 'indexOf']) {
      swap(Array.prototype, key, () => []);
    }
    for (const key of ['keys', 'values', 'getOwnPropertyDescriptor', 'defineProperty', 'create']) {
      swap(Object, key, () => []);
    }
    swap(Object, 'hasOwn', () => true);
    swap(Array, 'isArray', () => false);
    for (const key of ['ownKeys', 'apply', 'construct', 'defineProperty', 'getOwnPropertyDescriptor']) {
      swap(Reflect, key, () => { throw new Error('replaced'); });
    }
    for (const key of ['get', 'set', 'has']) swap(Map.prototype, key, () => { throw new Error('replaced'); });
    for (const key of ['has', 'add']) swap(Set.prototype, key, () => { throw new Error('replaced'); });
    said = words(now(), open());
  } finally {
    for (let i = saved.length - 1; i >= 0; i -= 1) {
      const [owner, key, entry] = saved[i];
      if (entry) define(owner, key, entry);
      else delete owner[key];
    }
  }
  equal(said[0], ROWS);
  equal(said[1], OVER);
  equal(said[2], `${ROWS} ${OVER}`);
});
