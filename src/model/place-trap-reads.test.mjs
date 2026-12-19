// validateSection checks a list's keys and length before it reads any item, refuses a callable before any of its
// traps runs, and keeps its findings when page code replaces a built-in after load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSection } from './place.js';

// One JSON text, parsed afresh for each case, so each case may break its own section in any way.
const SECTION = JSON.stringify({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16], z: 1 }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'top', blocks: ['h1', 'img'] }],
  },
});
const valid = () => JSON.parse(SECTION);
const codes = (/** @type {unknown} */ section) => validateSection(section).map((f) => f.code);

/** An area whose own keys are `keys`, behind a proxy that counts each item descriptor it is asked for.
 * @param {string[]} keys @param {{ items: number }} log */
const lying = (keys, log) => new Proxy([1, 2, 5, 16], {
  ownKeys: () => [...keys, 'length'],
  getOwnPropertyDescriptor(t, k) {
    if (k !== 'length') log.items++;
    return Reflect.getOwnPropertyDescriptor(t, k);
  },
});

test('a list whose keys lie about its length is no list, and none of its items is described', () => {
  for (const keys of [['0', '1', '2'], ['0', '1', '2', '3', '7'], ['0', '1', '2', '3', 'x'], ['0', '01', '2', '3']]) {
    const log = { items: 0 }, s = valid();
    s.layout.frames.wide.places.h1.area = lying(keys, log);
    assert.deepEqual(codes(s), ['area'], keys.join());
    assert.equal(log.items, 0, keys.join());
  }
});

test('a getter planted at index 0 on Array.prototype or Object.prototype never runs for a list with a hole', () => {
  for (const proto of [Array.prototype, Object.prototype]) {
    let ran = 0;
    const s = valid();
    s.layout.frames.wide.places.h1.area = [, 2, 5, 16];
    s.layout.relations[1].blocks = [, 'img'];
    s.blocks = [, { id: 'img' }];
    Object.defineProperty(proto, '0', { configurable: true, get: () => (ran++, 1) });
    /** @type {string[]} */ let found;
    try {
      found = codes(s);
    } finally {
      delete proto[0];
    }
    // Checked once the getter is gone: assert's own diff would meet it.
    assert.deepEqual(found, ['blocks', 'place-orphan', 'area', 'place-orphan', 'relation-block',
      'align-blocks']);
    assert.equal(ran, 0);
  }
});

/** A callable behind a proxy whose every trap counts. @param {{ traps: number }} log */
function callable(log) {
  const traps = new Proxy({}, { get: () => (...args) => (log.traps++, Reflect.get(args[0], args[1], args[2])) });
  return new Proxy(function hostile() {}, traps);
}

test('a callable is refused where it sits, with that place\'s code, before any of its traps runs', () => {
  /** @type {[string, (s: ReturnType<typeof valid>, f: unknown) => void, string[]][]} */
  const cases = [
    ['frame', (s, f) => { s.layout.frames.wide = f; }, ['ref', 'frame']],
    ['layout', (s, f) => { s.layout = f; }, ['layout']],
    ['blocks', (s, f) => { s.blocks = f; }, ['blocks', 'place-orphan', 'place-orphan', 'relation-block',
      'relation-block', 'relation-block']],
    ['rel', (s, f) => { s.layout.relations[0].rel = f; }, ['rel']],
    ['area', (s, f) => { s.layout.frames.wide.places.h1.area = f; }, ['area']],
  ];
  for (const [name, change, expected] of cases) {
    const log = { traps: 0 }, s = valid();
    change(s, callable(log));
    const found = validateSection(s);
    assert.equal(log.traps, 0, name);
    assert.deepEqual(found.map((f) => f.code), expected, name);
    if (name === 'rel') assert.match(found[0].message, /^a function is not/);
  }
  const log = { traps: 0 };
  assert.deepEqual(codes(callable(log)), ['section']);
  assert.equal(log.traps, 0);
});

test('a record with no prototype is shown as its data in a finding, never a throw', () => {
  const s = valid();
  s.layout.relations[0].rel = Object.assign(Object.create(null), { a: 1 });
  s.layout.relations[1].blocks = [Object.create(null), 'h1'];
  assert.deepEqual(validateSection(s).map((f) => f.message), [
    '{"a":1} is not in the v1 vocabulary (lead, align)', '{} is not a child of this section']);
});

/** `fn`'s result with each [owner, key, value] in place, always put back by an indexed loop. @template T */
function replaced(/** @type {[object, PropertyKey, unknown][]} */ swaps, /** @type {() => T} */ fn) {
  const saved = swaps.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  try {
    for (let i = 0; i < swaps.length; i++) Object.defineProperty(swaps[i][0], swaps[i][1], { value: swaps[i][2],
      configurable: true, writable: true });
    return fn();
  } finally {
    for (let i = 0; i < swaps.length; i++) Object.defineProperty(swaps[i][0], swaps[i][1], saved[i]);
  }
}

test('page code that replaces a built-in after load changes nothing validateSection finds', () => {
  const broken = valid();
  broken.layout.frames.wide.places.h1.area = [1, 2, 0, 16];
  broken.layout.grid.row = '4px';
  broken.layout.relations[1].edge = 'middle';
  const expected = codes(broken);
  const bad = () => { throw new Error('a live built-in ran'); };
  const seen = replaced([
    [Array, 'isArray', () => false], [Array.prototype, 'every', () => true], [Array.prototype, 'forEach', bad],
    [Array.prototype, 'push', bad], [Array.prototype, 'filter', bad], [Array.prototype, Symbol.iterator, bad],
    [Object, 'keys', () => []], [Object, 'entries', () => []], [Object, 'hasOwn', () => false],
    [Reflect, 'ownKeys', () => []], [Reflect, 'getOwnPropertyDescriptor', bad], [Reflect, 'apply', bad],
    [Number, 'isInteger', () => true], [Set.prototype, 'has', () => true], [RegExp.prototype, 'test', () => true],
    [RegExp.prototype, 'exec', () => null],
    [WeakMap.prototype, 'get', bad], [WeakMap.prototype, 'set', bad], [JSON, 'stringify', bad],
  ], () => [codes(broken), codes(valid())]);
  // Checked once every built-in is back: assert itself calls them.
  assert.deepEqual(seen, [expected, []]);
  assert.deepEqual(expected, ['grid-token', 'area', 'align-edge']);
});
