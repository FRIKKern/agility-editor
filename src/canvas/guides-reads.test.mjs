// Sections, areas, guide lists and render state are read as own data: no prototype, getter, trap or replaced built-in
// decides a guide, a badge or an overlay.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeSnapGuides as snapOf, formatAreaBadge as badgeOf, renderCanvasGuides as renderOf } from './guides.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} section @param {unknown} frame @param {unknown} active @param {unknown} area */
const snap = (section, frame, active, area) => snapOf(/** @type {never} */ (section), /** @type {never} */ (frame),
  /** @type {never} */ (active), area);
/** @param {unknown} area */
const badge = (area) => badgeOf(area);

/** @param {Record<string, unknown>} places @param {unknown[]} [relations] */
const section = (places, relations) => ({
  type: 'section', id: 's', blocks: [{ id: 'active', type: 'text' }, { id: 'peer', type: 'text' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    ...(relations ? { relations } : {}), frames: { wide: { cols: 12, ref: true, places } } },
});
const AREA = [1, 2, 3, 6];
const plain = () => section({ active: { area: [1, 2, 3, 6] }, peer: { area: [1, 8, 4, 10] } });
const TOP = [{ axis: 'row', line: 1, edge: 'top', matches: ['peer'] }];

/** Runs `run` with `key` set on `proto` as plain data, and puts back what was there whatever happens.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function planted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Reflect.getOwnPropertyDescriptor(proto, key);
  const entry = /** @type {PropertyDescriptor} */ ({ __proto__: null, value, configurable: true, writable: true });
  Reflect.defineProperty(proto, key, entry);
  try {
    run();
  } finally {
    Reflect.deleteProperty(proto, key);
    if (had) Reflect.defineProperty(proto, key, had);
    Array.prototype.length = length;
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

/** A canvas stand-in: only what the overlays use. */
function canvas() {
  /** @type {{ dataset: Record<string, string>, remove: () => void }[]} */ const children = [];
  /** @returns {Record<string, unknown>} */
  const node = () => {
    const made = { dataset: {}, style: { setProperty() {} }, textContent: '', ownerDocument: doc,
      setAttribute() {}, toggleAttribute() {}, replaceChildren() {}, append() {},
      remove() { children.splice(children.indexOf(made), 1); } };
    return made;
  };
  const doc = { createElement: node };
  const host = { ...node(), children, append(/** @type {never} */ child) { children.push(child); } };
  const slots = () => children.map((child) => child.dataset.slot).join(' ');
  return { host: /** @type {HTMLElement} */ (/** @type {unknown} */ (host)), slots };
}

test('Object.prototype and Array.prototype supply no relation, area, line, guide or badge', () => {
  planted(Object.prototype, 'relations', [{ rel: 'align', edge: 'top', blocks: ['active', 'peer'] }], () => {
    assert.deepEqual(snap(plain(), 'wide', 'active', AREA), TOP, 'an inherited relation marks nothing');
  });
  planted(Object.prototype, 'area', [1, 8, 4, 10], () => {
    assert.deepEqual(snap(section({ peer: { area: [5, 8, 6, 10] }, other: {} }), 'wide', 'active', AREA), [],
      'a place with no area of its own is no peer');
  });
  planted(Array.prototype, 1, 2, () => {
    assert.deepEqual(snap(plain(), 'wide', 'active', [1, , 3, 6]), [], 'a hole is no line'); // eslint-disable-line
    assert.equal(badge([1, , 3, 6]), ''); // eslint-disable-line no-sparse-arrays
  });
  planted(Object.prototype, 'guides', TOP, () => {
    const { host, slots } = canvas();
    renderOf(host, /** @type {never} */ ({ cols: 12 }));
    assert.equal(slots(), '', 'an inherited guide list draws nothing');
  });
  planted(Object.prototype, 'activeArea', AREA, () => {
    const { host, slots } = canvas();
    renderOf(host, /** @type {never} */ ({ cols: 12 }));
    assert.equal(slots(), '', 'an inherited area draws no badge');
  });
});

test('a getter is never run: a line, a section part or a guide behind one is not there', () => {
  let runs = 0;
  const area = [1, 2, 3, 6];
  Object.defineProperty(area, 1, { get() { runs += 1; return 2; }, enumerable: true });
  const hidden = plain();
  Object.defineProperty(hidden, 'layout', { get() { runs += 1; return plain().layout; }, enumerable: true });
  const relation = { rel: 'align', edge: 'top' };
  Object.defineProperty(relation, 'blocks', { get() { runs += 1; return ['active', 'peer']; }, enumerable: true });
  const state = { cols: 12 };
  Object.defineProperty(state, 'guides', { get() { runs += 1; return TOP; }, enumerable: true });
  const { host, slots } = canvas();
  assert.deepEqual(snap(plain(), 'wide', 'active', area), []);
  assert.equal(badge(area), '');
  assert.deepEqual(snap(hidden, 'wide', 'active', AREA), []);
  const related = section(plain().layout.frames.wide.places, [relation]);
  assert.deepEqual(snap(related, 'wide', 'active', AREA), TOP);
  renderOf(host, /** @type {never} */ (state));
  assert.equal(slots(), '');
  assert.equal(runs, 0);
});

test('an area\'s length and each line are described once, and nothing is read through get', () => {
  /** @type {string[]} */ const reads = [];
  const area = new Proxy([1, 2, 3, 6], {
    get(target, key, receiver) { reads.push(`get:${String(key)}`); return Reflect.get(target, key, receiver); },
    getOwnPropertyDescriptor(target, key) {
      reads.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(snap(plain(), 'wide', 'active', area), TOP);
  assert.deepEqual(reads.filter((read) => read.startsWith('get:')), []);
  for (const key of ['length', '0', '1', '2', '3']) {
    assert.equal(reads.filter((read) => read === `describe:${key}`).length, 1, key);
  }
});

test('a hostile proxy reads as no data instead of throwing', () => {
  const hostile = [throwing({}), throwing([]), revoked()];
  for (let i = 0; i < hostile.length; i += 1) {
    const bad = hostile[i];
    assert.deepEqual(snap(bad, 'wide', 'active', AREA), [], 'section');
    assert.deepEqual(snap(plain(), 'wide', 'active', bad), [], 'area');
    assert.equal(badge(bad), '');
    const placesBad = section({ peer: bad });
    assert.deepEqual(snap(placesBad, 'wide', 'active', AREA), [], 'a place');
    assert.deepEqual(snap(section(plain().layout.frames.wide.places, [bad]), 'wide', 'active', AREA), TOP,
      'a relation');
    const { host, slots } = canvas();
    renderOf(host, /** @type {never} */ (bad));
    renderOf(host, /** @type {never} */ ({ cols: 12, guides: bad, activeArea: bad }));
    renderOf(host, /** @type {never} */ ({ cols: 12, guides: [bad, TOP[0]] }));
    assert.equal(slots(), 'agility-snap-guide', 'a bad guide is skipped');
  }
});

test('replaced Array and Object built-ins, hasOwn, values and find among them, decide nothing', () => {
  const array = /** @type {Record<PropertyKey, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  const names = ['filter', 'map', 'some', 'every', 'includes', 'sort', 'find', Symbol.iterator];
  const saved = names.map((name) => array[name]);
  const objects = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object));
  const statics = ['entries', 'values', 'hasOwn'];
  const kept = statics.map((name) => objects[name]);
  /** @type {unknown[]} */ const out = [];
  const { host, slots } = canvas();
  // The compact frame a wide reference implies, with its places derived: the path through frames and places.
  const derived = snap(plain(), 'compact', 'active', [1, 1, 3, 9]);
  assert.notDeepEqual(derived, []);
  try {
    for (const name of statics) objects[name] = () => { throw new Error('replaced'); };
    for (const name of names) array[name] = () => { throw new Error('replaced'); };
    out[0] = snap(plain(), 'wide', 'active', AREA);
    out[4] = snap(plain(), 'compact', 'active', [1, 1, 3, 9]);
    out[1] = badge(AREA);
    renderOf(host, /** @type {never} */ ({ cols: 12, guides: TOP, activeArea: AREA }));
  } catch (error) {
    out[3] = error;
  } finally {
    names.forEach((name, i) => { array[name] = saved[i]; });
    statics.forEach((name, i) => { objects[name] = kept[i]; });
  }
  out[2] = slots();
  assert.equal(out[3], undefined);
  assert.deepEqual(out.slice(0, 3), [TOP, 'Col 2–5 · Row 1–2', 'agility-snap-guide agility-area-badge']);
  assert.deepEqual(out[4], derived);
});
