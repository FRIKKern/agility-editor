// The terminal projection and its integrity check read the section, its blocks, the options and the surface as own
// data alone: Object.prototype never supplies a value, an accessor never runs, and a proxy's trap never throws past.
import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from './tui-transform.js';

/** @returns {any} */
const section = () => ({
  type: 'section', id: 'intro',
  blocks: [
    { id: 'title', type: 'heading', heading: 'A field guide', level: 1 },
    { id: 'image', type: 'figure', caption: 'Arrival', child: { type: 'image', width: 800, height: 450 } },
    { id: 'details', type: 'paragraph', text: 'Bring a coat.' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        title: { area: [1, 1, 3, 13] }, image: { area: [1, 13, 4, 25], focal: [0.35, 0.65] } } },
      compact: { cols: 8 },
    },
    relations: [],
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
/** A proxy every trap of which throws `undefined`. */
const nothing = (/** @type {object} */ target) => new Proxy(target, new Proxy({}, { get: () => () => {
  throw undefined;
} }));

// What each key would pass for if Object.prototype supplied it.
const LURES = {
  cols: 30, frame: 'compact', readOnly: true, editable: false, bindable: false, binding: { field: 'title' },
  field: 'title', token: 'field:title', blocks: [{ id: 'x', type: 'paragraph' }], layout: section().layout,
  mode: 'place', frames: section().layout.frames, ref: true, places: { details: { area: [5, 1, 6, 25] } },
  area: [1, 1, 2, 25], focal: [1, 1], src: '/leak.png', alt: 'Leaked',
};

test('Object.prototype never changes the projection: options, section, frames, places and blocks are own data', () => {
  for (const [key, lure] of Object.entries(LURES)) {
    for (const [web, options] of [[section()], [section(), { cols: 80 }], [strip(section(), key), { cols: 80 }]]) {
      const own = transformWebToTui(web, options);
      const lured = withProto(Object.prototype, key, lure, () => transformWebToTui(web, options));
      assert.deepEqual(lured, own, key);
      assert.deepEqual(withProto(Object.prototype, key, lure, () => verifyTuiSurfaceIntegrity(own)), [], key);
    }
  }
});

test('an accessor never runs: options, a block list or a binding behind one is none', () => {
  let ran = 0;
  const options = Object.defineProperty({}, 'readOnly', { enumerable: true, get: () => (ran++, true) });
  Object.defineProperty(options, 'cols', { enumerable: true, get() { throw new RangeError('getter ran'); } });
  assert.equal(transformWebToTui(section(), options).readOnly, false);
  const web = section();
  Object.defineProperty(web.blocks[0], 'binding', { enumerable: true, get: () => (ran++, { field: 'title' }) });
  assert.equal(transformWebToTui(web).nodes[0].fieldKey, null);
  const { blocks } = web;
  delete web.blocks;
  Object.defineProperty(web, 'blocks', { enumerable: true, get: () => (ran++, blocks) });
  assert.deepEqual(transformWebToTui(web).nodes, []);
  assert.equal(ran, 0);
});

test('options a proxy makes unreadable are no options, and its throw never escapes', () => {
  const plain = transformWebToTui(section());
  for (const options of [revoked(), nothing({ cols: 100 })]) {
    assert.deepEqual(transformWebToTui(section(), options), plain);
  }
  const getless = new Proxy({ cols: 100 }, { get() { throw new Error('get ran'); } });
  assert.deepEqual(transformWebToTui(section(), getless), transformWebToTui(section(), { cols: 100 }));
});

test('a section, block or binding behind a proxy is read through its own data, never its get trap', () => {
  const getless = (/** @type {object} */ target) => new Proxy(target, { get() { throw new Error('get ran'); } });
  const web = section();
  web.blocks[0].binding = getless({ field: 'title', mode: 'text' });
  web.blocks = getless(web.blocks.map(getless));
  web.layout = getless(web.layout);
  const surface = transformWebToTui(getless(web));
  const expected = section();
  expected.blocks[0].binding = { field: 'title', mode: 'text' };
  assert.deepEqual(surface, transformWebToTui(expected));
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});

test('a block, binding or place no reader can read is left out, and its throw never escapes', () => {
  const web = section();
  web.blocks[0].binding = nothing({ field: 'title' });
  web.layout.frames.wide.places.image = revoked();
  const [title, image] = transformWebToTui(web).nodes;
  assert.equal(title.binding, null);
  assert.equal(title.fieldKey, null);
  assert.deepEqual(image.area, [3, 1, 4, 81]);
  for (const block of [revoked(), nothing({ id: 'title' })]) {
    const broken = section();
    broken.blocks[0] = block;
    assert.deepEqual(transformWebToTui(broken).readingOrder, ['image', 'details']);
  }
});

test('verifyTuiSurfaceIntegrity reads the surface as own data, and names one it cannot read', () => {
  const surface = transformWebToTui(section());
  const refused = [{ code: 'surface', path: '',
    message: 'expected a terminal surface with a source and integer columns' }];
  for (const hostile of [revoked(), nothing({}), nothing(surface)]) assert.deepEqual(verifyTuiSurfaceIntegrity(hostile),
    refused);
  /** @type {any} */ const bare = { ...surface };
  delete bare.surface;
  assert.deepEqual(withProto(Object.prototype, 'surface', 'tui', () => verifyTuiSurfaceIntegrity(bare)), refused);
  const nodes = surface.nodes.map((node) => ({ ...node }));
  delete nodes[0].area;
  const lured = withProto(Object.prototype, 'area', [1, 1, 3, 41],
    () => verifyTuiSurfaceIntegrity({ ...surface, nodes }));
  assert.deepEqual(lured.map((f) => f.code).slice(0, 1), ['area']);
});
