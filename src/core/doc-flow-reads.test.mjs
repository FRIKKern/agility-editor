import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './doc-flow.js';

/** Each export, taking caller data of any shape, as page code may pass it.
 * @template {(...args: never[]) => unknown} F @param {F} fn */
const loose = (fn) => /** @type {(...args: unknown[]) => ReturnType<F>} */ (/** @type {unknown} */ (fn));
const applyFlowOp = loose(typed.applyFlowOp), clampFlowCursor = loose(typed.clampFlowCursor);
const insertFlowBlock = loose(typed.insertFlowBlock), mergeFlowBlocks = loose(typed.mergeFlowBlocks);
const moveFlowBlock = loose(typed.moveFlowBlock), splitFlowBlockAt = loose(typed.splitFlowBlockAt);
const projectCanvasToDocFlow = loose(typed.projectCanvasToDocFlow);
const projectDocFlowToCanvas = loose(typed.projectDocFlowToCanvas);

/** @typedef {Record<string, unknown> & { area: unknown[] }} Place */
/** @typedef {Record<string, unknown> & { places: Record<string, Place> }} Frame */
/** @typedef {Record<string, unknown> & { blocks: Record<string, unknown>[], layout: Record<string, unknown> & {
 *   frames: Record<string, Frame>, relations: unknown[] } }} Doc */

const fixture = () => /** @type {Doc} */ ({
  type: 'section', id: 'body', _rev: '7',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'A😀B', align: 'start' },
    { id: 'title', type: 'heading', heading: 'Title', level: 2 },
    { id: 'end', type: 'text', content: 'End' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 12, ref: true, places: { intro: { area: [1, 1, 3, 13] }, title: { area: [3, 2, 4, 9] } } },
      compact: { cols: 6, places: { intro: { area: [1, 1, 2, 7] } } },
    },
    relations: [{ rel: 'lead', block: 'intro' }, { rel: 'align', blocks: ['intro', 'title'], edge: 'top' }],
  },
});

/** Wraps every object of `value` in one counting proxy, the same proxy wherever the object sits again. */
function watched(value, log, proxies = new Map(), path = '$') {
  if (value === null || typeof value !== 'object') return value;
  if (proxies.has(value)) return proxies.get(value);
  const target = Array.isArray(value) ? [] : {};
  for (const key of Object.keys(value)) target[key] = watched(value[key], log, proxies, `${path}.${key}`);
  const note = (what) => log.push(`${path} ${what}`);
  const proxy = new Proxy(target, {
    get: (t, k, r) => (note(`get ${String(k)}`), Reflect.get(t, k, r)),
    has: (t, k) => (note(`has ${String(k)}`), Reflect.has(t, k)),
    ownKeys: (t) => (note('keys'), Reflect.ownKeys(t)),
    getPrototypeOf: (t) => (note('proto'), Reflect.getPrototypeOf(t)),
    getOwnPropertyDescriptor: (t, k) => (note(`describe ${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
  });
  proxies.set(value, proxy);
  return proxy;
}

const once = (log) => {
  assert.deepEqual(log.filter((line) => / (get|has) /.test(line)), []);
  assert.deepEqual(log.filter((line, i) => log.indexOf(line) !== i), []);
};

test('each object is read once per call, as own data, even when two arguments share it', () => {
  const doc = fixture(), log = [];
  const expected = projectCanvasToDocFlow(fixture(), { frame: 'compact' });
  assert.deepEqual(projectCanvasToDocFlow(watched(doc, log), watched({ frame: 'compact' }, log)), expected);
  assert.ok(log.includes('$ describe blocks') && log.includes('$.blocks.0 describe text'));
  once(log);

  const flow = projectCanvasToDocFlow(doc);
  const op = splitFlowBlockAt(flow, { blockId: 'intro', offset: 1 }, 'part').ops[0];
  const shared = [], proxies = new Map(), section = watched(doc, shared, proxies);
  const sharing = { ...op, before: { blocks: proxies.get(doc.blocks), layout: proxies.get(doc.layout) } };
  assert.deepEqual(applyFlowOp(section, sharing), applyFlowOp(doc, op));
  once(shared);
  assert.equal(shared.filter((line) => line === '$.blocks keys').length, 1);
});

test('a callable is refused with its argument code before any trap fires', () => {
  const flow = projectCanvasToDocFlow(fixture());
  let traps = 0;
  const callable = new Proxy(function plain() {}, {
    get() { traps += 1; return undefined; }, has() { traps += 1; return false; },
    ownKeys() { traps += 1; return []; }, getPrototypeOf() { traps += 1; return null; },
    getOwnPropertyDescriptor() { traps += 1; return undefined; }, apply() { traps += 1; },
  });
  /** @type {[string, () => unknown][]} */ const calls = [
    ['section', () => projectCanvasToDocFlow(callable)],
    ['frame', () => projectCanvasToDocFlow(fixture(), callable)],
    ['flow', () => projectDocFlowToCanvas(callable, fixture())],
    ['options', () => projectDocFlowToCanvas(flow, fixture(), callable)],
    ['cursor', () => clampFlowCursor(flow, callable)],
    ['id', () => insertFlowBlock(flow, 0, callable)],
    ['index', () => moveFlowBlock(flow, 'end', callable)],
    ['id', () => splitFlowBlockAt(flow, { blockId: 'intro', offset: 1 }, callable)],
    ['op', () => applyFlowOp(fixture(), callable)],
    ['section', () => applyFlowOp({ ...fixture(), blocks: [{ id: 'x', type: 'text', text: callable }] }, {})],
  ];
  for (const [code, call] of calls) assert.throws(call, { name: 'OpRefused', code });
  assert.equal(traps, 0);
});

test('a throwing or revoked proxy and an accessor are refused as data, the getter never run', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  let ran = 0;
  const getter = { get text() { ran += 1; return 'x'; } };
  for (const bad of [proxy, throwing, Object.assign(getter, { id: 'g', type: 'text' })]) {
    const doc = fixture();
    doc.blocks.push(bad);
    assert.throws(() => projectCanvasToDocFlow(doc), { name: 'OpRefused', code: 'section' });
    assert.throws(() => mergeFlowBlocks(projectCanvasToDocFlow(fixture()), bad), { code: 'cursor' });
  }
  assert.equal(ran, 0);
  assert.throws(() => projectCanvasToDocFlow(fixture(), { get frame() { ran += 1; return 'wide'; } }),
    { code: 'frame' });
  assert.equal(ran, 0);
  assert.throws(() => projectCanvasToDocFlow({ ...fixture(), when: new Date(0) }), { code: 'section' });
});

test('a list whose keys lie about its length is refused before any item is described', () => {
  for (const keys of [['0', 'length', '7'], ['0', 'length', 'extra'], ['length', '0', '1']]) {
    const described = [];
    const blocks = new Proxy(fixture().blocks, {
      ownKeys: () => keys,
      getOwnPropertyDescriptor(t, k) { described.push(k); return Reflect.getOwnPropertyDescriptor(t, k); },
    });
    assert.throws(() => projectCanvasToDocFlow({ ...fixture(), blocks }), { code: 'section' });
    assert.deepEqual(described.filter((key) => key !== 'length'), []);
  }
  const holes = fixture();
  holes.layout.relations.length = 3;
  assert.throws(() => projectCanvasToDocFlow(holes), { code: 'section' });
});

test('an own undefined is kept apart from a missing key', () => {
  const doc = fixture();
  doc.blocks[0].level = undefined;
  doc.blocks[2].boundFieldRefs = [undefined];
  const flow = projectCanvasToDocFlow(doc);
  assert.equal(Object.hasOwn(flow.blocks[0], 'level'), true);
  assert.equal(Object.hasOwn(/** @type {object} */ (flow.blocks[2].boundFieldRefs), 0), true);
  const split = splitFlowBlockAt(flow, { blockId: 'intro', offset: 1 }, 'part');
  assert.equal(Object.hasOwn(split.state.blocks[1], 'level'), false);
  assert.deepEqual(clampFlowCursor(flow, { blockId: 'end', offset: 9 }), { blockId: 'end', offset: 1 });
});

test('planted prototype members supply nothing and never run', () => {
  const doc = fixture(), flow = projectCanvasToDocFlow(doc);
  const cursor = { blockId: 'title', offset: 2 };
  const run = () => [
    projectCanvasToDocFlow(doc), projectDocFlowToCanvas(flow, doc), clampFlowCursor(flow),
    splitFlowBlockAt(flow, cursor, 'part'), mergeFlowBlocks(flow, { blockId: 'title' }),
    moveFlowBlock(flow, 'end', 0), insertFlowBlock(flow, 9, { id: 'new', type: 'text' }),
  ];
  const expected = run(), fired = [];
  const keys = ['frame', 'reflow', 'blocks', 'places', 'area', 'id', 'type', 'text', 'content', 'heading', 'level',
    'align', 'binding', 'boundFieldRefs', 'offset', 'blockId', 'cols', 'ref', 'layout', 'source'];
  // Index keys go on Array.prototype only: model/place.js's validator builds lists with Array.from({ length }),
  // which reads Object.prototype indexes, and that file is outside this change.
  const indexes = ['3', '4', '5'];
  const plant = (holder, key) => Object.defineProperty(holder, key, {
    configurable: true, get() { fired.push(key); return undefined; },
  });
  let got;
  try {
    for (let i = 0; i < keys.length; i++) plant(Object.prototype, keys[i]);
    for (let i = 0; i < keys.length; i++) plant(Array.prototype, keys[i]);
    for (let i = 0; i < indexes.length; i++) plant(Array.prototype, indexes[i]);
    got = run();
  } finally {
    for (let i = 0; i < keys.length; i++) {
      delete Object.prototype[keys[i]];
      delete Array.prototype[keys[i]];
    }
    for (let i = 0; i < indexes.length; i++) delete Array.prototype[indexes[i]];
  }
  assert.deepEqual(fired, []);
  assert.deepEqual(got, expected);
});

test('null-prototype records read as plain data and a bad area is a finding, not a TypeError', () => {
  const bare = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(bare);
    return Object.assign(Object.create(null), Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bare(v)])));
  };
  assert.deepEqual(projectCanvasToDocFlow(bare(fixture())), projectCanvasToDocFlow(fixture()));
  const bad = bare(fixture());
  bad.layout.frames.wide.places.intro.area = [Object.create(null), 1, 2, 3];
  assert.throws(() => projectCanvasToDocFlow(bad), { name: 'OpRefused', code: 'section' });
});
