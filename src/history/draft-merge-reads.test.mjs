// The draft merge reads drafts and ops by their own data: an inherited field never names a place, replaced array
// methods and an object's toPrimitive never run, a getter or a revoked proxy in a draft is no section, and a restore
// whose draft holds an accessor is null with the accessor never run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { mergeDraftTraces } from './draft-merge.js';

const hasOwn = Object.hasOwn, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;

/** Runs `body` with each `[target, key, descriptor]` patched, then puts back every original descriptor (or none).
 * @param {[object, PropertyKey, PropertyDescriptor][]} patches @param {() => void} body */
function patched(patches, body) {
  const saved = patches.map(([target, key]) => [target, key, describe(target, key)]);
  saved.push([Array.prototype, 'length', describe(Array.prototype, 'length')]);
  try {
    for (const [target, key, d] of patches) define(target, key, { configurable: true, ...d });
    body();
  } finally {
    for (const [target, key, d] of /** @type {any[]} */ (saved).reverse()) {
      if (d) define(target, key, d);
      else delete target[key];
    }
  }
  for (const [target, key, d] of /** @type {any[]} */ (saved)) assert.deepEqual(describe(target, key), d);
}

/** The draft section a test works on: the first one with id 's1'. @param {any} doc */
function s1(doc) {
  for (let i = 0; i < doc.sections.length; i++) {
    try {
      if (describe(describe(doc.sections, i)?.value, 'id')?.value === 's1') return i;
    } catch { /* a revoked proxy is no s1 */ }
  }
  throw new OpRefused('section', 'no s1');
}

/** Applies relate, unrelate and the set ops to 's1' by plain loops, never by an array method. A set op's `shape`
 * gives its section a hostile value. @param {any} doc @param {any} op */
function step(doc, op) {
  const at = s1(doc), section = doc.sections[at], old = section.layout.relations, relations = [];
  const sections = [];
  for (let i = 0; i < doc.sections.length; i++) sections[i] = doc.sections[i];
  if (op.op === 'relate') {
    const place = hasOwn(op, 'at') ? op.at : old.length;
    if (!Number.isSafeInteger(place) || place < 0 || place > old.length) throw new OpRefused('index', 'no place');
    for (let k = 0; k < old.length; k++) relations[relations.length] = old[k];
    for (let k = relations.length; k > place; k--) relations[k] = relations[k - 1];
    relations[place] = op.relation;
  } else if (op.op === 'unrelate') {
    if (!Number.isSafeInteger(op.index) || op.index < 0 || op.index >= old.length) throw new OpRefused('index', 'none');
    for (let k = 0; k < old.length; k++) if (k !== op.index) relations[relations.length] = old[k];
  } else if (op.op === 'set-site-styles' || op.op === 'set-section-variant') {
    for (let k = 0; k < old.length; k++) relations[k] = old[k];
  } else throw new OpRefused('op', 'not here');
  sections[at] = { ...section, layout: { ...section.layout, relations } };
  if (op.shape) shapes[op.shape](sections[at], op);
  return { ...doc, sections };
}
const runs = { tone: 0 };
const tone = { enumerable: true, configurable: true, get: () => { runs.tone += 1; return 'loud'; } };
/** @type {Record<string, (section: any, op: any) => void>} */
const shapes = {
  getter(section, op) { section.siteStyles = define({ ...op.siteStyles }, 'tone', tone); },
  // An accessor on the first look at `tone`, data on every later one.
  flip(section, op) {
    let looks = 0;
    section.siteStyles = new Proxy({ ...op.siteStyles, tone: 'calm' }, {
      getOwnPropertyDescriptor: (target, key) => key === 'tone' && (looks += 1) === 1 ? tone : describe(target, key),
    });
  },
  ownGetter(section, op) { define(section, 'siteStyles', { enumerable: true, get: () => ({ ...op.siteStyles }) }); },
  revoked(section) {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    section.variant = proxy;
  },
};

/** @returns {any} */
const base = (/** @type {unknown[]} */ relations, /** @type {unknown[]} */ before = []) =>
  ({ _rev: 'r0', sections: [...before, { id: 's1', blocks: [], layout: { relations } }] });
const stamp = (/** @type {string} */ clientId, /** @type {any} */ op) => [{ clientId, seq: 1, lamport: 1, op }];
/** @param {any} merged */
const relationsOf = (merged) => merged.doc.sections[s1(merged.doc)].layout.relations;

test('an inherited at never makes a relate positional: it appends', () => {
  const op = { op: 'relate', section: 's1', relation: 'r1' };
  /** @type {any} */ let merged;
  patched([[Object.prototype, 'at', { value: 0, writable: true }]], () => {
    merged = mergeDraftTraces(base(['r0']), [stamp('a', op)], step);
  });
  assert.deepEqual(relationsOf(merged), ['r0', 'r1']);
  assert.deepEqual(merged.rejected, []);
  assert.equal(merged.applied.length, 1);
});

test('replaced find, indexOf, slice and splice never run while relations are followed', () => {
  const thrower = (/** @type {string} */ name) => ({ value() { throw new Error(`${name} ran`); }, writable: true });
  const unrelate = { op: 'unrelate', section: 's1', index: 0 }, relate = { op: 'relate', section: 's1', relation: 'r2',
    at: 1 };
  /** @type {any} */ let merged;
  patched(['find', 'indexOf', 'slice', 'splice'].map((name) => [Array.prototype, name, thrower(name)]), () => {
    merged = mergeDraftTraces(base(['r0', 'r1']), [stamp('a', unrelate), stamp('b', relate)], step);
  });
  assert.deepEqual(relationsOf(merged), ['r2', 'r1']);
  assert.deepEqual(merged.rejected, []);
  assert.equal(merged.applied.length, 2);
});

test('a getter or a revoked proxy among the sections is no section, and no getter runs', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  let reads = 0;
  const getter = { get id() { reads += 1; throw new Error('getter ran'); } };
  const relate = { op: 'relate', section: 's1', relation: 'r1', at: 0 };
  const merged = mergeDraftTraces(base(['r0'], [proxy, getter]), [stamp('a', relate)], step);
  assert.deepEqual(relationsOf(merged), ['r1', 'r0']);
  assert.deepEqual(merged.rejected, []);
  assert.equal(merged.applied.length, 1);
  assert.equal(reads, 0);
});

test('an at that is no place is refused by words, and Object.prototype toPrimitive never runs', () => {
  const relate = { op: 'relate', section: 's1', relation: 'r1', at: {} };
  const value = () => { throw new Error('toPrimitive ran'); };
  /** @type {any} */ let merged;
  patched([[Object.prototype, Symbol.toPrimitive, { value, writable: true }]], () => {
    merged = mergeDraftTraces(base(['r0']), [stamp('a', relate)], step);
  });
  assert.deepEqual(merged.rejected.map((/** @type {any} */ r) => [r.code, r.message]),
    [['index', 'an object was not a place in its own relation list']]);
  assert.deepEqual(relationsOf(merged), ['r0']);
});

test('a restore whose site styles hold an accessor is null, and the accessor never runs', () => {
  runs.tone = 0;
  const styles = (/** @type {string} */ by) =>
    ({ op: 'set-site-styles', section: 's1', siteStyles: { by }, shape: 'getter' });
  const merged = mergeDraftTraces(base(['r0']), [stamp('a', styles('a')), stamp('b', styles('b'))], step);
  assert.equal(merged.applied.length, 2);
  assert.deepEqual(merged.restores.map((/** @type {any} */ r) => [r.key, r.loser.clientId, r.restoreOp]),
    [['["site-styles","s1"]', 'a', null]]);
  assert.equal(runs.tone, 0);
});

/** Merges two clients' set ops on 's1' and returns the one restore. @param {any} a @param {any} b */
function restoreOf(a, b) {
  const merged = mergeDraftTraces(base(['r0']), [stamp('a', a), stamp('b', b)], step);
  assert.deepEqual(merged.rejected, []);
  assert.equal(merged.restores.length, 1);
  return merged.restores[0].restoreOp;
}

test('an inherited id never turns an unrelate into an insert: two removals of one relation remove it once', () => {
  const unrelate = { op: 'unrelate', section: 's1', index: 0 };
  /** @type {any} */ let merged;
  patched([[Object.prototype, 'id', { value: 1, writable: true }]], () => {
    merged = mergeDraftTraces(base(['r0', 'r1', 'r2']), [stamp('a', unrelate), stamp('b', unrelate)], step);
  });
  assert.deepEqual(relationsOf(merged), ['r1', 'r2']);
  assert.deepEqual(merged.rejected, []);
  assert.equal(merged.applied.length, 2);
});

test('site styles whose proxy shows an accessor, then data, are described once: the restore is null', () => {
  const styles = (/** @type {string} */ by) =>
    ({ op: 'set-site-styles', section: 's1', siteStyles: { by }, shape: 'flip' });
  assert.equal(restoreOf(styles('a'), styles('b')), null);
  assert.equal(runs.tone, 0);
});

test('site styles held by an accessor of the section make the restore null, not a restore to none', () => {
  const styles = (/** @type {string} */ by) =>
    ({ op: 'set-site-styles', section: 's1', siteStyles: { by }, shape: 'ownGetter' });
  assert.equal(restoreOf(styles('a'), styles('b')), null);
});

test('a revoked proxy as the variant makes the restore null and never reaches the clone', () => {
  const variant = (/** @type {string} */ v) =>
    ({ op: 'set-section-variant', section: 's1', variant: v, shape: 'revoked' });
  assert.equal(restoreOf(variant('a'), variant('b')), null);
});
