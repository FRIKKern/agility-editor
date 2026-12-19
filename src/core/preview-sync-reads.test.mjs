// Preview sync reads each caller object once per call as own data, with built-ins taken at load: a proxy's traps run
// once, a throwing or revoked proxy is no data, a list whose keys lie about its length is refused before any item is
// read, a huge input stops on the call's own budget, and replaced built-ins change nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_STEPS } from './preview-sync-read.js';
import { projectFocusAcrossSurfaces, resolveSurfaceSplitView, syncSurfaceCursor } from './preview-sync.js';

const previews = () => ({
  web: { blocks: [{ id: 'title', binding: { field: 'title' }, top: 10 }, { id: 'body', top: 40 }] },
  email: { blocks: [{ id: 'title', boundFieldRefs: ['doc.title'] }], maxScrollTop: 5 },
});

/** A proxy over `target` that counts every trap it runs, by trap and key. */
function counted(target, counts) {
  const tally = (name) => { counts.set(name, (counts.get(name) ?? 0) + 1); };
  return new Proxy(target, {
    ownKeys: (t) => { tally('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => {
      tally(`describe:${String(k)}`);
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get: (t, k, r) => { tally(`get:${String(k)}`); return Reflect.get(t, k, r); },
    has: (t, k) => { tally(`has:${String(k)}`); return Reflect.has(t, k); },
    getPrototypeOf: (t) => { tally('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
}

test('every object, shared or not, has its keys listed once and each key described once per call', () => {
  const counts = new Map();
  const block = counted({ id: 'title', binding: counted({ field: 'title' }, counts) }, counts);
  const projection = counted({ blocks: counted([block], counts) }, counts);
  const projections = counted({ web: projection, tui: projection, email: projection }, counts);
  const view = resolveSurfaceSplitView(projections, counted({ blockId: 'title' }, counts));
  assert.deepEqual(view.panes.map((pane) => pane.highlightedBlockIds), [['title'], ['title'], ['title']]);
  assert.equal(counts.get('ownKeys'), 6);
  for (const [name, count] of counts) {
    assert.ok(!name.startsWith('get:') && !name.startsWith('has:'), `${name} ran`);
    assert.equal(count, name === 'ownKeys' ? 6 : 1, name);
  }
});

test('a throwing or revoked proxy is refused as data with a TypeError of ours', () => {
  const boom = new Proxy({}, { ownKeys() { throw new Error('trap ran'); },
    getOwnPropertyDescriptor() { throw new Error('trap ran'); } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const value of [boom, proxy]) {
    const hostile = /** @type {never} */ (value);
    assert.throws(() => syncSurfaceCursor(hostile), { name: 'TypeError', message: /plain data/ });
    assert.throws(() => syncSurfaceCursor({}, hostile), { name: 'TypeError', message: /plain data/ });
    assert.throws(() => projectFocusAcrossSurfaces({ web: { blocks: [hostile] } }), /plain data/);
    assert.throws(() => projectFocusAcrossSurfaces({ web: { blocks: hostile } }), /plain data/);
  }
});

test('a list whose own keys reach past its length is refused before any item is described', () => {
  const described = [];
  const target = [{ id: 'a' }, { id: 'b' }];
  const blocks = new Proxy(target, {
    ownKeys: () => ['0', '1', '5', 'length'],
    getOwnPropertyDescriptor: (t, k) => { described.push(k); return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  assert.throws(() => syncSurfaceCursor({ web: { blocks } }), { name: 'TypeError', message: /plain data/ });
  assert.deepEqual(described, ['length']);
});

test('a huge input stops on the call budget, and a trap cannot pass a captured refusal for this call', () => {
  const blocks = Array.from({ length: MAX_STEPS + 1 }, (_, i) => ({ id: `b${i}` }));
  let captured;
  try { syncSurfaceCursor({ web: { blocks } }); } catch (error) { captured = error; }
  assert.ok(captured instanceof RangeError && /too large/.test(captured.message));
  const replay = new Proxy({}, { ownKeys() { throw captured; } });
  assert.throws(() => syncSurfaceCursor({ web: replay }), { name: 'TypeError', message: /plain data/ });
  assert.equal(syncSurfaceCursor(previews(), { blockId: 'body' }).blockId, 'body');
});

test('built-ins replaced after load and planted prototype indexes change nothing', () => {
  const expected = resolveSurfaceSplitView(previews(), { blockId: 'title', anchorBlockId: 'body' });
  const saved = {
    push: Array.prototype.push, iterator: Array.prototype[Symbol.iterator], map: Array.prototype.map,
    find: Array.prototype.find, some: Array.prototype.some, sort: Array.prototype.sort,
    has: Map.prototype.has, get: Map.prototype.get, setHas: Set.prototype.has, trim: String.prototype.trim,
    startsWith: String.prototype.startsWith, describe: Object.getOwnPropertyDescriptor, isArray: Array.isArray,
    length: Object.getOwnPropertyDescriptor(Array.prototype, 'length'),
  };
  const fail = () => { throw new Error('a live built-in was used'); };
  let view, holey;
  try {
    Object.assign(Array.prototype, { push: fail, map: fail, find: fail, some: fail, sort: fail });
    Array.prototype[Symbol.iterator] = fail;
    Map.prototype.has = fail; Map.prototype.get = fail; Set.prototype.has = fail;
    String.prototype.trim = fail; String.prototype.startsWith = fail;
    Object.getOwnPropertyDescriptor = fail; Array.isArray = /** @type {never} */ (fail);
    Object.defineProperty(Array.prototype, '0', { value: { id: 'planted' }, configurable: true, writable: true });
    view = resolveSurfaceSplitView(previews(), { blockId: 'title', anchorBlockId: 'body' });
    holey = (() => { try { syncSurfaceCursor({ web: { blocks: new Array(1) } }); } catch (e) { return e; } })();
  } finally {
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', saved.length);
    Object.assign(Array.prototype, { push: saved.push, map: saved.map, find: saved.find, some: saved.some,
      sort: saved.sort });
    Array.prototype[Symbol.iterator] = saved.iterator;
    Map.prototype.has = saved.has; Map.prototype.get = saved.get; Set.prototype.has = saved.setHas;
    String.prototype.trim = saved.trim; String.prototype.startsWith = saved.startsWith;
    Object.getOwnPropertyDescriptor = saved.describe; Array.isArray = saved.isArray;
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(Array.prototype, 'length'), saved.length);
  assert.deepEqual(view, expected);
  assert.ok(holey instanceof TypeError && /data at index 0/.test(holey.message));
});

test('a list reporting a length past 2 ** 32 - 1 is refused before any item is described', () => {
  const described = [];
  const blocks = new Proxy([{ id: 'a' }], {
    getOwnPropertyDescriptor(t, k) {
      described.push(k);
      if (k === 'length') return { value: 2 ** 32, writable: true, enumerable: false, configurable: false };
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  assert.throws(() => syncSurfaceCursor({ web: { blocks } }), { name: 'TypeError', message: /plain data/ });
  assert.deepEqual(described, ['length']);
  const holey = new Proxy(new Array(2 ** 32 - 1), { getOwnPropertyDescriptor(t, k) {
    described.push(k);
    return Reflect.getOwnPropertyDescriptor(t, k);
  } });
  assert.throws(() => syncSurfaceCursor({ web: { blocks: holey } }), /data at index 0/);
  assert.deepEqual(described, ['length', 'length']);
});

test('the budget holds at its exact edge, and absent ref lists are charged as visits', () => {
  // 18 steps for the call, 12 for each block (its index key, its item visit, its read and own key, and eight reads,
  // two of them absent ref lists), and one for each extra key of the input.
  const blocks = Array.from({ length: 8331 }, (_, i) => ({ id: `b${i}` }));
  const pad = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`pad${i}`, i]));
  assert.equal(18 + 12 * blocks.length + 10, MAX_STEPS);
  assert.equal(syncSurfaceCursor({ web: { blocks } }, pad(10)).surface, 'web');
  assert.throws(() => syncSurfaceCursor({ web: { blocks } }, pad(11)), { name: 'RangeError', message: /too large/ });
});
