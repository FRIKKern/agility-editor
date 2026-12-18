// Content, options, nodes, areas and viewports are read as own data: no prototype, getter or trap decides a row.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTuiViewport as viewportOf, end as endOf, pageDown as downOf, pageUp as upOf,
  scrollIntoView as revealOf } from './tui-viewport.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} content @param {unknown} options */
const computeTuiViewport = (content, options) => viewportOf(/** @type {any} */ (content), /** @type {any} */ (options));
/** @param {unknown} viewport @param {unknown} block @param {unknown} [align] */
const scrollIntoView = (viewport, block, align) => revealOf(/** @type {any} */ (viewport), /** @type {any} */ (block),
  /** @type {any} */ (align));
/** @param {unknown} viewport */
const pageUp = (viewport) => upOf(/** @type {any} */ (viewport));
/** @param {unknown} viewport */
const pageDown = (viewport) => downOf(/** @type {any} */ (viewport));
/** @param {unknown} viewport */
const end = (viewport) => endOf(/** @type {any} */ (viewport));

/** @param {string} id @param {number} start @param {number} stop */
const block = (id, start, stop) => ({ id, area: [start + 1, 1, stop + 1, 25] });
const pane = () => block('pane', 0, 10);
const shown = (/** @type {string} */ id, /** @type {number} */ startRow, /** @type {number} */ endRow) => ({
  id, startRow, endRow, clipTopRows: 0, clipBottomRows: 0, completelyVisible: true });

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function planted(proto, key, entry, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ configurable: true, enumerable: false, ...entry }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}
/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
const polluted = (proto, key, value, run) => planted(proto, key, { value, writable: true }, run);

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** @param {unknown} error */
const refused = (error) => (error instanceof RangeError || error instanceof TypeError) && !/trap|revoked/.test(
  /** @type {Error} */ (error).message);

test('Object.prototype supplies no header, footer, scroll offset, inset or row line', () => {
  /** @type {unknown[]} */ const seen = [];
  const content = { cols: 80, rows: 40, nodes: [pane()] };
  for (const [key, value] of /** @type {[string, unknown][]} */ ([['headerRows', 3], ['footerRows', 4],
    ['scrollTop', 5], ['left', 80], ['right', 80]])) {
    polluted(Object.prototype, key, value, () => { seen.push(computeTuiViewport(content, { rows: 24 })); });
  }
  for (const viewport of seen) {
    const at = /** @type {any} */ (viewport);
    assert.deepEqual([at.headerRows, at.footerRows, at.scrollTop, at.bodyHeight], [0, 0, 0, 23]);
    assert.deepEqual(at.visibleBlocks, [shown('pane', 0, 10)]);
  }
  /** @type {unknown} */ let thrown;
  polluted(Object.prototype, 2, 3, () => {
    try { computeTuiViewport({ cols: 80, rows: 10, nodes: [{ id: 'ghost', area: { 0: 1 } }] }, { rows: 24 }); }
    catch (error) { thrown = error; }
  });
  assert.ok(thrown instanceof RangeError);
});

test('no getter runs on content, options, a node or its area', () => {
  let calls = 0;
  const count = () => { calls += 1; return 10; };
  // A getter option is no option: the default stands, as if the field were missing.
  const options = Object.defineProperty({ rows: 24 }, 'scrollTop', { get: count, enumerable: true });
  assert.equal(computeTuiViewport({ cols: 80, rows: 40, nodes: [pane()] }, options).scrollTop, 0);
  const cases = [
    [Object.defineProperty({ cols: 80, nodes: [pane()] }, 'rows', { get: count, enumerable: true }), { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: [Object.defineProperty({ area: [1, 1, 11, 25] }, 'id', {
      get() { calls += 1; return 'pane'; }, enumerable: true })] }, { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: [{ id: 'pane', area: Object.defineProperty([1, 1, 0, 25], 2, { get: count,
      enumerable: true }) }] }, { rows: 24 }],
  ];
  for (const [content, options] of cases) assert.throws(() => computeTuiViewport(content, options), refused);
  assert.equal(calls, 0);
  // A hidden (non-enumerable) row count is no row count either.
  const hidden = Object.defineProperty({ cols: 80, nodes: [] }, 'rows', { value: 10, enumerable: false });
  assert.throws(() => computeTuiViewport(hidden, { rows: 24 }), RangeError);
});

test('a hole is no node: Array.prototype never fills it, and no own iterator replaces the list', () => {
  /** @type {unknown} */ let thrown;
  polluted(Array.prototype, 0, block('ghost', 0, 3), () => {
    try { computeTuiViewport({ cols: 80, rows: 10, nodes: [, pane()] }, { rows: 24 }); }
    catch (error) { thrown = error; }
  });
  assert.ok(thrown instanceof TypeError);
  const nodes = [pane()];
  Object.defineProperty(nodes, Symbol.iterator, { value: function* () { yield block('ghost', 0, 3); } });
  const viewport = computeTuiViewport({ cols: 80, rows: 10, nodes }, { rows: 24 });
  assert.deepEqual(viewport.visibleBlocks, [shown('pane', 0, 10)]);
  assert.throws(() => computeTuiViewport({ cols: 80, rows: 10, nodes: new Set([pane()]) }, { rows: 24 }), TypeError);
});

test('replaced Set, String, Number, Math and Array members change no viewport', () => {
  const content = { cols: 80, rows: 12, nodes: [pane(), block('second', 10, 12)] };
  /** @type {unknown[]} */ const outcomes = [];
  /** @param {() => unknown} run */
  const attempt = (run) => {
    try { outcomes.push(run()); } catch (error) { outcomes.push(error); }
  };
  polluted(Set.prototype, 'has', () => false, () => attempt(() => computeTuiViewport(
    { cols: 80, rows: 10, nodes: [pane(), pane()] }, { rows: 24 })));
  polluted(String.prototype, 'trim', () => 'filled', () => attempt(() => computeTuiViewport(
    { cols: 80, rows: 10, nodes: [block('  ', 0, 10)] }, { rows: 24 })));
  polluted(Number, 'isSafeInteger', () => true, () => attempt(() => computeTuiViewport(content,
    { rows: 24, scrollTop: 1.5 })));
  polluted(Math, 'min', () => 0, () => attempt(() => computeTuiViewport(content, { rows: 24 }).visibleBlocks));
  planted(Array.prototype, 0, { set() {} }, () => attempt(() => Object.keys(computeTuiViewport(content,
    { rows: 24 }).visibleBlocks)));
  const [duplicate, blankId, fraction, visible, pushed] = outcomes;
  assert.ok(duplicate instanceof TypeError);
  assert.ok(blankId instanceof TypeError);
  assert.ok(fraction instanceof RangeError);
  assert.deepEqual(visible, [shown('pane', 0, 10), shown('second', 10, 12)]);
  assert.deepEqual(pushed, ['0', '1']);
});

test('a throwing or revoked proxy is refused with the module error, never the trap error', () => {
  const nodes = [pane()];
  for (const [content, options] of [
    [throwing({}), { rows: 24 }],
    [{ cols: 80, rows: 10, nodes }, throwing({})],
    [{ cols: 80, rows: 10, nodes: throwing([]) }, { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: revoked() }, { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: [throwing({})] }, { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: [{ id: 'pane', area: throwing([]) }] }, { rows: 24 }],
    [{ cols: 80, rows: 10, nodes: [{ id: 'pane', area: revoked() }] }, { rows: 24 }],
  ]) assert.throws(() => computeTuiViewport(content, options), refused);
  const viewport = computeTuiViewport({ cols: 80, rows: 40, nodes }, { rows: 24 });
  for (const run of [() => pageUp(throwing({})), () => pageDown(revoked()), () => end(throwing({})),
    () => scrollIntoView(throwing({}), pane()), () => scrollIntoView(viewport, throwing({})),
    () => scrollIntoView(viewport, { area: revoked() })]) assert.throws(run, refused);
});

test('scroll moves read the viewport own fields only, read once each', () => {
  const viewport = computeTuiViewport({ cols: 80, rows: 40, nodes: [block('low', 30, 32)] }, { rows: 24 });
  assert.deepEqual([pageUp(viewport), pageDown(viewport), end(viewport)], [0, 17, 17]);
  assert.equal(scrollIntoView(viewport, block('low', 30, 32)), 9);
  /** @type {number[]} */ const outcomes = [];
  polluted(Object.prototype, 'maxScroll', 9, () => {
    for (const run of [() => end({}), () => pageDown({ scrollTop: 0, bodyHeight: 5, contentRows: 40 })]) {
      try { outcomes.push(/** @type {number} */ (run())); } catch { outcomes.push(-1); }
    }
  });
  polluted(Object.prototype, 'area', [31, 1, 33, 25], () => {
    try { outcomes.push(scrollIntoView(viewport, {})); } catch { outcomes.push(-1); }
  });
  assert.deepEqual(outcomes, [-1, -1, -1]);
  // Each field is one descriptor read, so a proxy cannot answer one value to a check and another to the move.
  let reads = 0;
  const counted = new Proxy({ ...viewport }, {
    get() { throw new Error('trap'); },
    getOwnPropertyDescriptor(target, key) { reads += 1; return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  assert.equal(pageDown(counted), 17);
  assert.equal(reads, 4);
  assert.throws(() => pageUp({ ...viewport, bodyHeight: 0 }), RangeError);
  assert.throws(() => end({ ...viewport, maxScroll: Infinity }), RangeError);
  assert.throws(() => scrollIntoView({ ...viewport, scrollTop: NaN }, block('low', 30, 32)), RangeError);
});
