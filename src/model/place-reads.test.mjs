// validateSection and the place readers read a section's own data alone: Object.prototype and Array.prototype never
// supply a value, an accessor never runs, a hole is no item, and a proxy's trap never throws past them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBindings } from './binding.js';
import { readingOrder, validateSection } from './place.js';

/** @returns {any} */
const valid = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        h1: { area: [1, 2, 5, 16], z: 1 },
        img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'top', blocks: ['h1', 'img'] }],
  },
});

/** Runs `fn` with `key` defined on `proto`, and always takes it off again. */
function withProto(proto, key, value, fn) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    delete proto[key];
  }
}

/** The value with every own `key` taken out, at any depth. @param {any} value @param {string} key */
function strip(value, key) {
  if (value === null || typeof value !== 'object') return value;
  delete value[key];
  for (const item of Object.values(value)) strip(item, key);
  return value;
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const codes = (/** @type {unknown} */ section) => validateSection(section).map((f) => f.code);

// What each key would pass for if Object.prototype supplied it.
const LURES = {
  type: 'section', variant: 'bogus', blocks: [{ id: 'h1' }, { id: 'img' }], layout: valid().layout, mode: 'place',
  grid: { row: 'token:row.m', gap: 'token:gap.m' }, row: 'token:row.m', gap: 'token:gap.m',
  frames: valid().layout.frames,
  cols: 24, ref: true, pin: 5, places: 5, area: [1, 1, 2, 2], z: 1.5, focal: 'x', relations: [], rel: 'lead',
  block: 'h1', edge: 'top', id: 'h1',
};

test('Object.prototype never changes what validateSection finds, whether the section has the key or lacks it', () => {
  for (const [key, lure] of Object.entries(LURES)) {
    for (const section of [valid(), strip(valid(), key)]) {
      const own = codes(section);
      assert.deepEqual(withProto(Object.prototype, key, lure, () => codes(section)), own, key);
    }
  }
});

test('an accessor never runs, and a block list behind one is no list, as validateBindings reads it', () => {
  let ran = 0;
  const section = valid();
  const blocks = section.blocks;
  delete section.blocks;
  Object.defineProperty(section, 'blocks', { enumerable: true, get: () => (ran++, blocks) });
  Object.defineProperty(section.layout.frames.wide.places.h1, 'z', { enumerable: true, get() { throw undefined; } });
  assert.deepEqual(codes(section).slice(0, 1), ['blocks']);
  assert.deepEqual(validateBindings(section, {}, { type: 'document', fields: [] }), []);
  assert.equal(ran, 0);
});

test('a proxy is read through its own data, never its get trap; an unreadable one is a finding, not a throw', () => {
  const getless = (/** @type {object} */ target) => new Proxy(target, { get() { throw new Error('get ran'); } });
  const section = valid();
  section.layout = getless(section.layout);
  section.blocks = getless(section.blocks.map(getless));
  assert.deepEqual(validateSection(getless(section)), []);
  const nothing = { get: () => () => { throw undefined; } };
  for (const change of [
    (s) => { s.layout.frames.wide.places.h1.area = revoked(); },
    (s) => { s.layout.grid = new Proxy({}, new Proxy({}, nothing)); },
    (s) => { s.blocks[1] = new Proxy({}, new Proxy({}, nothing)); },
  ]) {
    const broken = valid();
    change(broken);
    assert.deepEqual(validateSection(broken), [{ code: 'section', path: '',
      message: 'a section is data the validator can read' }]);
  }
});

test('a cycle in a layout is left out, never followed', () => {
  const section = valid();
  section.layout.frames.wide.pin = { by: 'owner', reason: 'kept' };
  section.layout.frames.wide.pin.self = section.layout;
  assert.deepEqual(codes(section), []);
});

test('readingOrder reads own blocks and own ids, and never throws', () => {
  const section = valid();
  delete section.blocks;
  assert.deepEqual(withProto(Object.prototype, 'blocks', [{ id: 'x' }], () => readingOrder(section)), []);
  const blocks = [{ id: 'a' }, , null, {}, revoked()];
  assert.deepEqual(withProto(Object.prototype, 'id', 'x', () => readingOrder({ blocks })),
    ['a', undefined, undefined, undefined]);
  assert.deepEqual(readingOrder(revoked()), []);
  assert.deepEqual(readingOrder({ blocks: revoked() }), []);
});
