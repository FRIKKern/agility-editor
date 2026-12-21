// Live field edits read the state, edit, options and history once per call, as own data: no getter, `get` trap or
// prototype key, lists held to their own length first, and callable proxies refused before any trap. The budget and
// depth cap are proved in field-live-sync-limits-reads.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import * as live from './field-live-sync.js';

// The helpers take hostile values here, so the calls are typed loosely.
const history = live.createFieldLiveHistory;
/** @param {unknown[]} args @returns {ReturnType<typeof live.applyBoundFieldEdit>} */
const applyBoundFieldEdit = (...args) => Reflect.apply(live.applyBoundFieldEdit, null, args);
/** @param {unknown[]} args @returns {ReturnType<typeof live.resolveBoundValues>} */
const resolveBoundValues = (...args) => Reflect.apply(live.resolveBoundValues, null, args);
/** @param {unknown[]} args @returns {ReturnType<typeof live.fanOutFieldValue>} */
const fanOutFieldValue = (...args) => Reflect.apply(live.fanOutFieldValue, null, args);

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const layout = () => ({ mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: {} } } });
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/types.js').Section & { blocks: BindingBlock[] }} Section */
/** @typedef {import('../ops/binding.js').BindingState<Section>} State */
/** @param {unknown[]} [extra] @returns {State} */
const fixture = (extra = []) => /** @type {State} */ (/** @type {unknown} */ ({
  doc: { hero: { title: 'Old' }, body: { blocks: [] } },
  schema: { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Title' },
    { name: 'body', type: 'portableDoc', title: 'Body' }] },
  section: { type: 'section', id: 's', layout: layout(), blocks: [
    { id: 'heading', type: 'heading', heading: 'Old', level: 1, binding: { field: 'hero.title' } },
    { id: 'rich', type: 'rich-text', binding: { field: 'body' } }, ...extra] },
}));
const edit = { id: 'heading', value: 'New' };
/** @param {string} code @param {RegExp} [message] */
const refused = (code, message = /./) => (/** @type {unknown} */ e) => e instanceof OpRefused && e.code === code
  && message.test(e.message);
const data = refused('field-data');

/** Each object of `value` behind a proxy that logs every trap by key. @template T @param {T} value
 * @param {string[]} log @returns {T} */
function counted(value, log) {
  if (value === null || typeof value !== 'object') return value;
  const target = Array.isArray(value) ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    const entry = /** @type {PropertyDescriptor} */ (describe(value, key));
    define(target, key, 'value' in entry ? { ...entry, value: counted(entry.value, log) } : entry);
  }
  const id = log.push(`object`);
  /** @type {Record<string, Function>} */ const traps = {};
  for (const trap of ['get', 'has', 'ownKeys', 'getPrototypeOf', 'getOwnPropertyDescriptor']) {
    traps[trap] = (/** @type {unknown[]} */ ...args) => (log.push(`${id} ${trap} ${String(args[1] ?? '')}`),
      Reflect.apply(Reflect[trap], Reflect, args));
  }
  return /** @type {T} */ (new Proxy(target, traps));
}

/** A proxy over `target` that counts every trap. @param {object} target @param {{ traps: number }} count */
function trapping(target, count) {
  /** @type {Record<string, Function>} */ const all = {};
  for (const trap of ['get', 'has', 'ownKeys', 'getPrototypeOf', 'getOwnPropertyDescriptor', 'apply', 'set']) {
    all[trap] = (/** @type {unknown[]} */ ...args) => (count.traps++, Reflect.apply(Reflect[trap], Reflect, args));
  }
  return new Proxy(target, all);
}

/** Runs `run` with each `[owner, key, descriptor]` swapped in, then puts every one back.
 * @template T @param {[object, PropertyKey, PropertyDescriptor][]} swaps @param {() => T} run @returns {T} */
function swapped(swaps, run) {
  const saved = swaps.map(([owner, key]) => describe(owner, key));
  try {
    for (let i = 0; i < swaps.length; i++) define(swaps[i][0], swaps[i][1], { configurable: true, ...swaps[i][2] });
    return run();
  } finally {
    for (let i = 0; i < swaps.length; i++) {
      const owner = swaps[i][0], key = swaps[i][1], entry = saved[i];
      if (entry) define(owner, key, entry);
      else Reflect.deleteProperty(owner, key);
    }
  }
}

test('the edit, its options and the history are each read once, and no get or has trap runs', () => {
  /** @type {string[]} */ const log = [];
  const h = history();
  const done = applyBoundFieldEdit(fixture(), counted(edit, log), counted(h, log),
    counted({ actor: 'editor', label: 'Typed', note: 'x' }, log));
  assert.equal(done.state.section.blocks[0].heading, 'New');
  assert.deepEqual(h.steps(), [{ label: 'Typed', actor: 'editor', before: null, after: null }]);
  const traps = log.filter((line) => line !== 'object');
  assert.deepEqual(traps.filter((line) => / (get|has) /.test(line)), []);
  assert.deepEqual(traps.filter((line, i) => traps.indexOf(line) !== i), []);
  assert.ok(traps.includes('1 getOwnPropertyDescriptor id') && traps.includes('2 getOwnPropertyDescriptor gesture'));
});

test('a getter never runs: the state, a block, the edit, options and history refuse one', () => {
  let runs = 0;
  const getter = (/** @type {unknown} */ value) => ({ get: () => (runs++, value), enumerable: true });
  const h = history(), state = fixture();
  assert.throws(() => applyBoundFieldEdit(define({}, 'section', getter(state.section)), edit, h), data);
  define(state.section.blocks[0], 'id', getter('heading'));
  assert.throws(() => applyBoundFieldEdit(state, edit, h), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), define({}, 'id', getter('heading')), h), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, h, define({}, 'label', getter('x'))), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, define({}, 'gesture', getter(h.gesture))), data);
  assert.throws(() => resolveBoundValues(define(fixture(), 'doc', getter({}))), data);
  assert.equal(runs, 0);
  assert.equal(h.steps().length, 0);
});

test('a key planted on a prototype never supplies an option, and none turns a restored slot into an accessor', () => {
  const plant = (/** @type {unknown} */ value) => ({ value, writable: true, enumerable: false });
  const h = history();
  // 'Old' is the stored value: the edit writes no field, so undo replays only the block slots it changed.
  const done = swapped([[Object.prototype, 'readOnly', plant(true)], [Object.prototype, 'label', plant('Planted')]],
    () => applyBoundFieldEdit(fixture(), { id: 'heading', value: 'Old' }, h).state);
  assert.equal(h.steps()[0].label, 'Edited a field');
  const back = swapped([[Object.prototype, 'get', plant(() => 'planted')]], () => h.undo(done)?.section);
  assert.deepEqual(back, fixture());
});

test('a page that replaces a built-in after load changes no answer', () => {
  const boom = { value: () => { throw new Error('replaced'); }, writable: true, enumerable: false };
  /** @param {object} owner @param {string[]} keys @returns {[object, PropertyKey, PropertyDescriptor][]} */
  const on = (owner, ...keys) => keys.map((key) => [owner, key, boom]);
  // 'Old' is the stored value, so no field is written: only this module and the projection read the state.
  const h = history(), state = fixture(), old = { id: 'heading', value: 'Old' };
  const swaps = [...on(Array.prototype, 'findIndex', 'map', 'every'), ...on(Object, 'is', 'keys', 'create'),
    ...on(Set.prototype, 'has', 'add'), ...on(Map.prototype, 'set'), ...on(Object, 'getOwnPropertyDescriptors')];
  const done = swapped(swaps, () => applyBoundFieldEdit(state, old, h).state);
  const back = swapped(swaps, () => h.undo(done)?.section);
  assert.equal(done.section.blocks[0].content, 'Old');
  assert.deepEqual(back, state);
});

test('a list is held to its own length and indices before any block is described', () => {
  const shapes = [(/** @type {PropertyKey[]} */ k) => [...k, '99'], (k) => [...k, 'stray'], (k) => [...k, Symbol('x')],
    (k) => k.filter((key) => key !== '1')];
  for (const shape of shapes) {
    /** @type {string[]} */ const log = [];
    const state = fixture();
    state.section.blocks = new Proxy(state.section.blocks, { ownKeys: (t) => shape(Reflect.ownKeys(t)),
      getOwnPropertyDescriptor: (t, key) => (log.push(String(key)), Reflect.getOwnPropertyDescriptor(t, key)) });
    assert.throws(() => resolveBoundValues(state), refused('field-data', /dense list/));
    assert.deepEqual(log.filter((key) => key !== 'length'), [], 'no block was described');
  }
  const holes = fixture();
  holes.section.blocks.length = 3;
  assert.throws(() => applyBoundFieldEdit(holes, edit, history()), refused('field-data', /dense list/));
});

test('a listed option with no descriptor is refused, and an own undefined label takes the default', () => {
  const h = history();
  const ghost = new Proxy({}, { ownKeys: () => ['label'] });
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, h, ghost), /no descriptor/);
  applyBoundFieldEdit(fixture(), edit, h, { label: undefined, readOnly: undefined });
  assert.equal(h.steps()[0].label, 'Edited a field');
});

test('a callable proxy is refused before any trap, and a revoked one is refused as data', () => {
  const count = { traps: 0 }, h = history();
  const fn = () => trapping(function () {}, count);
  assert.throws(() => resolveBoundValues(fn()), data);
  assert.throws(() => fanOutFieldValue(fn(), 'hero.title'), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), fn(), h), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, h, fn()), data);
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, fn()), data);
  assert.throws(() => resolveBoundValues(fixture([fn()])), data);
  assert.throws(() => history(fn()), data);
  assert.equal(count.traps, 0);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => resolveBoundValues(proxy), refused('field-data', /cannot be read/));
  assert.throws(() => applyBoundFieldEdit(fixture(), proxy, h), refused('field-data', /cannot be read/));
});

test('answers and refusals stay as they were', () => {
  const h = history(), state = fixture();
  const done = applyBoundFieldEdit(state, edit, h, { actor: 'a' });
  assert.equal(done.state.section.blocks[1], state.section.blocks[1]);
  assert.equal(done.state.schema, state.schema);
  assert.deepEqual(h.undo(done.state)?.section, state);
  assert.throws(() => applyBoundFieldEdit(fixture(), null, h), TypeError);
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, h, null), TypeError);
  assert.throws(() => applyBoundFieldEdit(fixture(), { id: 'nope' }, h), refused('block'));
  assert.throws(() => applyBoundFieldEdit(fixture(), edit, h, { readOnly: 1 }), refused('readonly'));
  assert.throws(() => fanOutFieldValue(fixture(), 'nope'), refused('binding-field'));
  assert.throws(() => history(null), TypeError);
});
