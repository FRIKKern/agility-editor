// Viewports, insets, item lists and items are read as own data: no prototype, getter, trap or replaced built-in
// decides a grid, a box or a finding.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeSurfaceGrid as gridOf, fitSurfaceGrid as fitOf } from './surface-grid.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} viewport */
const computeSurfaceGrid = (viewport) => gridOf(/** @type {any} */ (viewport));
/** @param {unknown} viewport @param {unknown} items */
const fitSurfaceGrid = (viewport, items) => fitOf(/** @type {any} */ (viewport), /** @type {any} */ (items));

const web = () => ({ surface: 'web', width: 375, height: 667 });
const tui = () => ({ surface: 'tui', width: 80, height: 24 });
const pane = (id = 'pane', height = 50) => ({ id, height });
const plain = computeSurfaceGrid(web());
const plainFit = fitSurfaceGrid(web(), [pane('a'), pane('b')]);

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target @param {unknown} [value] */
const throwing = (target, value = new Error('trap')) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('a prototype never supplies a viewport field, an inset or an item field', () => {
  polluted(Object.prototype, 'width', 375, () => {
    assert.throws(() => computeSurfaceGrid({ surface: 'web', height: 667 }), /invalid viewport width/);
  });
  polluted(Object.prototype, 'insets', { left: 10 }, () => {
    assert.deepEqual(computeSurfaceGrid(web()), plain, 'an inherited insets object is not there');
  });
  polluted(Object.prototype, 'left', 10, () => {
    assert.deepEqual(computeSurfaceGrid({ ...web(), insets: {} }), plain, 'an inherited inset is not there');
  });
  polluted(Object.prototype, 'id', 'ghost', () => {
    assert.throws(() => fitSurfaceGrid(web(), [{ height: 50 }]), /nonempty ids/);
  });
  const short = () => [pane('a', 20)];
  const touch = (/** @type {any} */ fit) => fit.findings.filter((/** @type {any} */ f) => f.code === 'touch-height');
  assert.equal(touch(fitSurfaceGrid(web(), [{ ...pane('a', 20), interactive: true }])).length, 1,
    'an own interactive item 20 pixels tall is too short to touch');
  polluted(Object.prototype, 'interactive', true, () => {
    assert.deepEqual(touch(fitSurfaceGrid(web(), short())), [], 'no inherited touch target');
  });
  polluted(Object.prototype, 'span', 1, () => {
    assert.deepEqual(fitSurfaceGrid(web(), [pane('a'), pane('b')]), plainFit, 'no inherited span');
  });
  polluted(Object.prototype, 'text', 'x'.repeat(2000), () => {
    assert.deepEqual(fitSurfaceGrid(web(), [pane('a'), pane('b')]), plainFit, 'no inherited text');
  });
});

test('a hole is no item, whatever Array.prototype holds', () => {
  // eslint-disable-next-line no-sparse-arrays
  const sparse = [pane('a'), , pane('b')];
  assert.throws(() => fitSurfaceGrid(web(), sparse), /nonempty ids/);
  polluted(Array.prototype, 1, pane('ghost'), () => {
    assert.throws(() => fitSurfaceGrid(web(), sparse), /nonempty ids/, 'a hole is not filled from Array.prototype');
  });
});

test('a getter is never run: a field behind one is not there', () => {
  let runs = 0;
  const viewport = { surface: 'web', height: 667 };
  Object.defineProperty(viewport, 'width', { get() { runs += 1; return 375; }, enumerable: true });
  assert.throws(() => computeSurfaceGrid(viewport), /invalid viewport width/);
  const item = { id: 'pane' };
  Object.defineProperty(item, 'height', { get() { runs += 1; return 50; }, enumerable: true });
  assert.throws(() => fitSurfaceGrid(web(), [item]), /invalid item height/);
  const items = [pane('a')];
  Object.defineProperty(items, 1, { get() { runs += 1; return pane('b'); }, enumerable: true });
  assert.throws(() => fitSurfaceGrid(web(), items), /nonempty ids/);
  assert.equal(runs, 0);
});

test('each field and the list length are read once, so a proxy cannot change its answer between checks', () => {
  /** @type {Map<PropertyKey, number>} */ const reads = new Map();
  /** @param {object} target */
  const counted = (target) => new Proxy(target, {
    get(t, key, receiver) {
      reads.set(key, (reads.get(key) ?? 0) + 1);
      return key === 'height' ? 3 : Reflect.get(t, key, receiver);
    },
    getOwnPropertyDescriptor(t, key) {
      reads.set(key, (reads.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const fit = fitSurfaceGrid(tui(), counted([counted({ id: 'pane', height: 1 })]));
  assert.equal(fit.boxes[0].height, 1);
  assert.equal(fit.contentHeight, 1);
  for (const [key, count] of reads) assert.equal(count, 1, `${String(key)} is read once`);
});

test('an object passed in two places, or twice in a list, is read once and gives one answer', () => {
  /** @type {Map<PropertyKey, number>} */ const reads = new Map();
  /** A proxy whose `key` answers `first` on the first read and `later` after it.
   * @param {object} target @param {PropertyKey} key @param {unknown} first @param {unknown} later */
  const shifty = (target, key, first, later) => new Proxy(target, {
    getOwnPropertyDescriptor(t, k) {
      const count = (reads.get(k) ?? 0) + 1;
      reads.set(k, count);
      const entry = Reflect.getOwnPropertyDescriptor(t, k);
      return k === key && entry ? { ...entry, value: count === 1 ? first : later } : entry;
    },
  });
  const both = shifty({ surface: 'tui', width: 80, height: 24, id: 'pane' }, 'height', 24, 30);
  const fit = fitSurfaceGrid(both, [both]);
  assert.equal(fit.boxes[0].height, 24, 'the item height is the height the viewport read');
  assert.deepEqual(fit.findings, [], 'no overflow from a second, different height');
  for (const [key, count] of reads) assert.equal(count, 1, `${String(key)} is read once`);
  reads.clear();
  const twice = shifty({ id: 'a', height: 1 }, 'id', 'a', 'b');
  assert.throws(() => fitSurfaceGrid(tui(), [twice, twice]), /unique/, 'the same item twice is a duplicate id');
  const item = pane('a');
  const Real = globalThis.Map;
  // A replaced Map that hands back a cache already holding a forged height for the item.
  globalThis.Map = /** @type {any} */ (function Forged() {
    return new Real([[item, Object.assign(Object.create(null), { height: 500 })]]);
  });
  /** @type {any} */ let forged;
  try {
    forged = fitSurfaceGrid(web(), [item]);
  } finally {
    globalThis.Map = Real;
  }
  assert.equal(forged.boxes[0].height, 50, 'a replaced Map decides no field');
});

test('text is measured with own options, so no inherited zoom, scale or heading changes it', () => {
  const texts = () => [{ id: 'a', height: 20, text: 'Harbour notes' }, { id: 'b', height: 1, text: 'a b c d' }];
  const expected = [fitSurfaceGrid(web(), texts()), fitSurfaceGrid(tui(), texts())];
  for (const [key, value] of [['zoom', 0], ['copyScale', 0.5], ['zoom', 9], ['heading', 'x'.repeat(400)]]) {
    /** @type {unknown[]} */ const got = [];
    polluted(Object.prototype, key, value, () => {
      for (const viewport of [web(), tui()]) {
        try {
          got.push(fitSurfaceGrid(viewport, texts()));
        } catch (error) {
          got.push(error);
        }
      }
    });
    assert.deepEqual(got, expected, `Object.prototype.${key} is not read`);
  }
});

test('a hostile proxy reads as no data instead of throwing its own error', () => {
  assert.throws(() => computeSurfaceGrid(throwing({})), /surface must be/);
  assert.throws(() => computeSurfaceGrid(revoked()), /surface must be/);
  assert.deepEqual(computeSurfaceGrid({ ...web(), insets: throwing({}) }), plain, 'a throwing inset reads as none');
  assert.throws(() => fitSurfaceGrid(web(), throwing([])), /at least one grid item/);
  assert.throws(() => fitSurfaceGrid(web(), revoked()), /at least one grid item/);
  assert.throws(() => fitSurfaceGrid(web(), [throwing({})]), /nonempty ids/);
  assert.throws(() => computeSurfaceGrid({ ...web(), insets: null }), /insets must be an object/);
});

test('replaced built-ins and prototype methods decide no size, id or box', () => {
  /** Runs `run` with `owner[key]` replaced, puts it back, and returns what `run` returned or threw, so no assertion
   * runs while a built-in is replaced.
   * @param {object} owner @param {PropertyKey} key @param {unknown} value @param {() => unknown} run */
  const swapped = (owner, key, value, run) => {
    const had = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(owner, key));
    Object.defineProperty(owner, key, { ...had, value });
    try {
      return run();
    } catch (error) {
      return error;
    } finally {
      Object.defineProperty(owner, key, had);
    }
  };
  /** @param {unknown} error @param {RegExp} pattern */
  const refused = (error, pattern) => assert.ok(error instanceof Error && pattern.test(error.message), String(error));
  const two = () => fitSurfaceGrid(web(), [pane('a'), pane('b')]);
  refused(swapped(Number, 'isFinite', () => true, () => computeSurfaceGrid({ ...web(), width: NaN })),
    /invalid viewport width/);
  refused(swapped(Number, 'isSafeInteger', () => true, () => computeSurfaceGrid({ ...tui(), width: 80.5 })),
    /whole cells/);
  refused(swapped(Object, 'entries', () => [], () => computeSurfaceGrid({ ...web(), insets: { right: -1 } })),
    /right inset/);
  refused(swapped(String.prototype, 'trim', () => 'x', () => fitSurfaceGrid(web(), [pane(' ')])), /nonempty ids/);
  refused(swapped(Set.prototype, 'has', () => false, () => fitSurfaceGrid(web(), [pane('a'), pane('a')])), /unique/);
  refused(swapped(Array.prototype, 'entries', function* entries() {}, () => fitSurfaceGrid(web(), [{ id: '' }])),
    /nonempty ids/);
  assert.deepEqual(swapped(Array.prototype, 'push', () => 0, two), plainFit, 'boxes are not pushed');
  assert.deepEqual(swapped(Math, 'min', () => 0, two), plainFit, 'spans are not clamped by a replaced Math.min');
  /** @type {unknown} */ let fit;
  polluted(Object.prototype, 'set', () => {}, () => {
    fit = two();
  });
  assert.deepEqual(fit, plainFit, 'boxes are put as data, whatever Object.prototype.set holds');
});
