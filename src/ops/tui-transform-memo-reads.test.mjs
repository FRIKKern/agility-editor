// Each public call of the terminal projection reads its caller's objects once: one memo per call keeps each read and
// its failure, every key is described at most once, a callable is left out before any trap fires, and built-ins
// replaced after load or keys planted on a prototype decide nothing. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as tui from './tui-transform.js';

/** The value, untyped: fixtures here are deliberately not the shapes the types promise. */
function loose(value) {
  return value;
}

// Called untyped, so a fixture may break the shapes the projection's types promise.
const { computeTuiFocusOrder, transformWebToTui, verifyTuiSurfaceIntegrity } = loose(tui);

const section = () => loose({
  type: 'section', id: 'intro',
  blocks: [
    { id: 'title', type: 'heading', heading: 'A field guide', level: 1, binding: { field: 'title', mode: 'text' } },
    { id: 'image', type: 'figure', caption: 'Arrival', child: { type: 'image', width: 800, height: 450 } },
    { id: 'details', type: 'paragraph', text: 'Bring a coat.' },
  ],
  layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: {
    title: { area: [1, 1, 3, 13] }, image: { area: [1, 13, 4, 25], focal: [0.35, 0.65] } } } } },
});

/** A proxy over `target` that counts each trap per key and throws if a get trap ever runs. */
function counted(target, counts) {
  const tally = (name) => { counts[name] = (counts[name] ?? 0) + 1; };
  return new Proxy(target, {
    ownKeys: (t) => (tally('ownKeys'), Reflect.ownKeys(t)),
    getPrototypeOf: (t) => (tally('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    getOwnPropertyDescriptor: (t, key) => (tally(`describe:${String(key)}`), Reflect.getOwnPropertyDescriptor(t, key)),
    get() { throw new Error('get ran'); },
  });
}

test('a shared object is listed and each of its keys described once per call, on every path to it', () => {
  const counts = {};
  const web = section();
  const shared = counted({ field: 'title', mode: 'text', extra: [1, 2] }, counts);
  web.blocks[0].binding = shared;
  web.blocks[2].binding = shared;
  web.blocks[1].note = shared;
  const surface = transformWebToTui(web);
  assert.equal(counts.ownKeys, 1);
  assert.equal(counts.getPrototypeOf, undefined);
  for (const key of ['field', 'mode', 'extra']) assert.equal(counts[`describe:${key}`], 1, key);
  assert.deepEqual(surface.nodes[0].binding, { field: 'title', mode: 'text', extra: [1, 2] });
  assert.deepEqual(surface.nodes[2].binding, surface.nodes[0].binding);
  assert.notEqual(surface.nodes[2].binding, surface.nodes[0].binding);
  assert.notEqual(surface.nodes[1].block.note, surface.nodes[0].binding);
  const again = {};
  transformWebToTui(counted(section(), again));
  assert.equal(again.ownKeys, 1);
});

test('an object that fails after its first read reads the same on every later path in the call', () => {
  let reads = 0;
  const binding = new Proxy({ field: 'title' }, {
    ownKeys(t) {
      if (reads++ > 0) throw new Error('second read');
      return Reflect.ownKeys(t);
    },
  });
  const web = section();
  web.blocks[0].binding = binding;
  web.blocks[2].binding = binding;
  const [first, , last] = transformWebToTui(web).nodes;
  assert.equal(reads, 1);
  assert.deepEqual(first.binding, { field: 'title' });
  assert.deepEqual(last.binding, { field: 'title' });

  let fails = 0;
  const broken = new Proxy({}, { ownKeys() { fails++; throw new Error('never readable'); } });
  const other = section();
  other.blocks[0].binding = broken;
  other.blocks[2].binding = broken;
  const nodes = transformWebToTui(other).nodes;
  assert.equal(fails, 1);
  assert.equal(nodes[0].binding, null);
  assert.equal(nodes[2].binding, null);
});

test('a callable, a callable proxy or a list as options or a block value is left out before any trap fires', () => {
  let traps = 0;
  const handler = new Proxy({}, { get: () => () => { traps++; throw new Error('trap ran'); } });
  const callable = new Proxy(() => {}, handler);
  const plain = transformWebToTui(section());
  assert.deepEqual(transformWebToTui(section(), callable), plain);
  assert.deepEqual(transformWebToTui(section(), Object.assign(() => {}, { cols: 120 })), plain);
  assert.deepEqual(transformWebToTui(section(), Object.assign([], { cols: 120 })), plain);
  const web = section();
  web.blocks[0].binding = callable;
  web.blocks[1].child.width = callable;
  const surface = transformWebToTui(web);
  assert.equal(surface.nodes[0].binding, null);
  assert.equal(Object.hasOwn(surface.nodes[1].block.child, 'width'), false);
  assert.deepEqual(verifyTuiSurfaceIntegrity(callable), [{ code: 'surface', path: '',
    message: 'expected a terminal surface with a source and integer columns' }]);
  assert.throws(() => computeTuiFocusOrder(callable), TypeError);
  assert.equal(traps, 0);
});

test('Symbol, hidden and accessor keys are read once and left out; a list keeps its trailing holes', () => {
  const web = section();
  let ran = 0;
  const block = web.blocks[2];
  block[Symbol('secret')] = 'symbol';
  Object.defineProperty(block, 'hidden', { value: 'hidden', enumerable: false });
  Object.defineProperty(block, 'later', { enumerable: true, get: () => (ran++, 'getter') });
  block.extra = [1, , 3, , ,];
  const copied = transformWebToTui(web).nodes[2].block;
  assert.deepEqual(Reflect.ownKeys(copied), ['id', 'type', 'text', 'extra']);
  assert.equal(copied.extra.length, 5);
  assert.deepEqual(Object.keys(copied.extra), ['0', '2']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(copied.extra, 'length'),
    { value: 5, writable: true, enumerable: false, configurable: false });
  assert.equal(ran, 0);
});

test('no hole or missing key reads Array.prototype or Object.prototype', () => {
  const web = section();
  delete web.blocks[2].type;
  web.layout.frames.wide.places.title.area = [1, , 3, 13];
  web.blocks[1].focal = [0.5, ,];
  delete web.layout.frames.wide.places.image.focal;
  const own = transformWebToTui(web);
  const lures = loose([[Array.prototype, '1', 1], [Object.prototype, 'type', 'heading'], [Array.prototype, '3', 25]]);
  for (const [proto, key, value] of lures) {
    Object.defineProperty(proto, key, { value, configurable: true, writable: true });
    let lured;
    try {
      lured = transformWebToTui(web);
    } finally {
      delete proto[key];
    }
    assert.deepEqual(lured, own, key);
  }
  assert.equal(own.nodes[2].type, undefined);
  assert.deepEqual(own.nodes[0].area, [1, 1, 2, 81]);
  assert.equal(own.nodes[1].fallback.focal, null);
});

test('built-ins replaced after load change neither the projection, the check nor the focus order', () => {
  const own = transformWebToTui(section(), { cols: 100 });
  const order = computeTuiFocusOrder([...own.nodes].reverse());
  const broken = () => { throw new Error('replaced built-in ran'); };
  const swaps = loose([]);
  for (const key of ['map', 'some', 'every', 'find', 'reduce', 'toSorted', 'at', 'entries', Symbol.iterator]) {
    swaps.push([Array.prototype, key, broken]);
  }
  swaps.push([Array, 'isArray', () => false], [String.prototype, 'startsWith', broken]);
  for (const key of ['keys', 'entries', 'hasOwn']) swaps.push([Object, key, broken]);
  for (const key of ['has', 'add']) swaps.push([Set.prototype, key, broken]);
  for (const key of ['get', 'set', 'has']) swaps.push([WeakMap.prototype, key, broken]);
  for (const key of ['max', 'round']) swaps.push([Math, key, broken]);
  for (const key of ['ownKeys', 'getOwnPropertyDescriptor', 'defineProperty']) swaps.push([Reflect, key, broken]);
  const saved = swaps.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
  const define = Object.defineProperty, count = swaps.length;
  let surface, findings, focus;
  // No iterator, no Array, Object or Reflect member runs here while the built-ins are replaced.
  try {
    for (let i = 0; i < count; i++) {
      define(swaps[i][0], swaps[i][1], { value: swaps[i][2], configurable: true, writable: true });
    }
    surface = transformWebToTui(section(), { cols: 100 });
    findings = verifyTuiSurfaceIntegrity(surface);
    const nodes = surface.nodes;
    focus = computeTuiFocusOrder([nodes[2], nodes[1], nodes[0]]);
  } finally {
    for (let i = count - 1; i >= 0; i--) define(swaps[i][0], swaps[i][1], saved[i]);
  }
  assert.deepEqual(surface, own);
  assert.deepEqual(findings, []);
  assert.deepEqual(focus, order);
});

test('no prototype Symbol.toPrimitive runs when a pane area holds an object or a list', () => {
  const panes = () => [{ id: 'x', area: [{}, 0] }, { id: 'y', area: [[], 0] }];
  let ran = 0;
  const own = computeTuiFocusOrder(panes());
  // Converted, x's object would read as row 5 and y's list as row 1, and y would come first.
  const planted = [[Object.prototype, 5], [Array.prototype, 1]];
  for (const [proto, row] of planted) {
    Object.defineProperty(proto, Symbol.toPrimitive, { configurable: true, get: () => (ran++, () => row) });
  }
  let lured;
  try {
    lured = computeTuiFocusOrder(panes());
  } finally {
    for (const [proto] of planted) delete proto[Symbol.toPrimitive];
  }
  assert.equal(ran, 0);
  assert.deepEqual(own, ['x', 'y']);
  assert.deepEqual(lured, own);
});
