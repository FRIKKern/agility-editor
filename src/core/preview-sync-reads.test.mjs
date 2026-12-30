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
