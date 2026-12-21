import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyMergeConflicts, mergeBlockRevisions, resolveConflictChoice } from './conflict-merge.js';
import { PERSON } from './stack.js';

/** @typedef {{ rev: string, actor: string, checkpointId: string, prevRev?: string, block: Record<string, unknown>,
 *   doc: Record<string, Record<string, unknown>>, surfaces: Record<string, Record<string, number>> }} Rev */
/** @param {string} rev @param {string} actor @param {string} [prevRev] @returns {Rev} */
function revisionOf(rev, actor, prevRev) {
  return { rev, actor, checkpointId: 'cp-1', ...(prevRev === undefined ? {} : { prevRev }),
    block: { id: 'title', type: 'heading', heading: 'First', level: 1, binding: { field: 'story.title' },
      intent: { boundFieldRefs: ['story.settings'] }, blocks: ['a', 'b'] },
    doc: { story: { title: 'First', subtitle: 'Notes', settings: { src: '/base' } }, media: { src: '/m' } },
    surfaces: { mail: { inset: 2 }, tui: { width: 80 } } };
}

/** A conflicting trio and what merging it, then resolving every conflict, gives. */
function scenario() {
  const base = revisionOf('base', PERSON), left = revisionOf('left', PERSON, 'base');
  const right = revisionOf('right', 'agent', 'base');
  left.block.heading = 'Left heading';
  right.block.heading = 'Right heading';
  right.block.level = 2;
  left.doc.story.title = 'Left title';
  right.doc.story.subtitle = 'Right subtitle';
  right.doc.story.settings = { src: '/right' };
  left.doc.story.settings = { src: '/left' };
  left.surfaces.mail.inset = 3;
  right.surfaces = { email: { inset: 4 }, tui: { width: 80 } };
  right.block.blocks = ['b', 'a'];
  left.block.blocks = ['a', 'b', 'c'];
  return { base, left, right };
}

/** Every input a run reads, built before a built-in is replaced. */
function inputs() {
  const { base, left, right } = scenario();
  const getter = { ...right, doc: Object.defineProperty({}, 'story', { enumerable: true, get: () => ({}) }) };
  return { base, left, right, getter, print: { ...right, surfaces: { print: {} } }, reuse: { ...right, rev: 'left' },
    fields: ['media'], unsafe: ['a.__proto__'], choices: ['keep-left', 'keep-right', 'prefer-human', 'restore-base'] };
}

/** One run with no iterator, spread or replaceable member of its own. @param {ReturnType<typeof inputs>} i */
function calls(i) {
  const result = mergeBlockRevisions(i.base, i.left, i.right, i.fields);
  let step = result;
  for (let n = 0; n < i.choices.length && !step.ok; n++) {
    step = resolveConflictChoice(step, step.conflicts[0].id, /** @type {never} */ (i.choices[n]));
  }
  const bad = (/** @type {() => unknown} */ call) => {
    try { call(); return 'no error'; } catch (e) { return String(e); }
  };
  return { result, final: step.merged, classify: classifyMergeConflicts(i.base, i.left, i.right),
    errors: [bad(() => mergeBlockRevisions(i.base, i.left, i.getter)),
      bad(() => mergeBlockRevisions(i.base, i.left, i.print)),
      bad(() => mergeBlockRevisions(i.base, i.left, i.right, i.unsafe)),
      bad(() => mergeBlockRevisions(i.base, i.left, i.reuse))] };
}

/** @param {ReturnType<typeof calls>} raw */
const snapshot = (raw) => JSON.parse(JSON.stringify({ conflicts: raw.result.conflicts, lineage: raw.result.lineage,
  final: raw.final, classify: raw.classify.map((c) => c.id), errors: raw.errors }));
const run = () => snapshot(calls(inputs()));

test('gives what the merge gave before it read through one reader', () => {
  const got = run();
  assert.deepEqual(got.classify, ['/block/blocks', '/block/heading', '/doc/story/settings', '/surfaces/email']);
  assert.deepEqual(got.conflicts[1], { id: '/block/heading', path: ['block', 'heading'], kind: 'property',
    humanAgent: true, base: 'First', left: 'Left heading', right: 'Right heading' });
  assert.deepEqual(got.lineage, { checkpointId: 'cp-1', baseRev: 'base', leftRev: 'left', rightRev: 'right',
    leftActor: PERSON, rightActor: 'agent' });
  assert.deepEqual(got.final.block.blocks, ['a', 'b', 'c']);
  assert.equal(got.final.block.heading, 'Right heading');
  assert.equal(got.final.block.level, 2);
  assert.deepEqual(got.final.doc.story, { settings: { src: '/left' }, subtitle: 'Right subtitle',
    title: 'Left title' });
  assert.deepEqual(got.final.surfaces, { email: { inset: 2 }, tui: { width: 80 } });
  assert.deepEqual(got.errors, [
    'TypeError: right.doc: expected enumerable data properties',
    'RangeError: Unsupported Tier-1 surface "print". Expected web, email (alias mail), or tui.',
    'TypeError: fieldPaths: expected a list of safe field paths',
    'TypeError: rev: different data for the same revision',
  ]);
});

test('a page that replaces built-ins, iterators or prototype setters changes no answer', () => {
  const before = run();
  const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
  /** @type {[object, PropertyKey, PropertyDescriptor | undefined][]} */ const saved = [];
  const plant = (/** @type {object} */ on, /** @type {PropertyKey} */ key, /** @type {PropertyDescriptor} */ field) => {
    saved[saved.length] = [on, key, describe(on, key)];
    define(on, key, { configurable: true, ...field });
  };
  const boom = { value() { throw new Error('a replaced built-in ran'); }, writable: true };
  /** @type {[object, PropertyKey][]} */
  const keepBoom = [[Object, 'keys'], [Object, 'entries'], [Object, 'fromEntries'], [Object, 'values'],
    [Object, 'hasOwn'], [Object, 'getOwnPropertyDescriptor'], [Object, 'freeze'], [Object, 'isFrozen'],
    [Array, 'isArray'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'getPrototypeOf'],
    [Reflect, 'defineProperty'], [Number, 'isSafeInteger'], [Number, 'isFinite']];
  for (const name of ['map', 'filter', 'every', 'some', 'find', 'sort', 'join', 'reduce', 'push', 'slice', 'includes',
    'concat', 'entries', 'keys', 'toReversed', Symbol.iterator]) keepBoom.push([Array.prototype, name]);
  for (const name of ['has', 'add', 'delete', Symbol.iterator]) keepBoom.push([Set.prototype, name]);
  for (const name of ['get', 'set', 'has', Symbol.iterator]) keepBoom.push([Map.prototype, name]);
  for (const name of ['get', 'set']) keepBoom.push([WeakMap.prototype, name]);
  for (const name of ['trim', 'replaceAll', 'charCodeAt', 'slice']) keepBoom.push([String.prototype, name]);
  const setter = { set() { throw new Error('a planted setter ran'); } };
  const given = inputs();
  let raw;
  try {
    for (let n = 0; n < keepBoom.length; n++) plant(keepBoom[n][0], keepBoom[n][1], boom);
    plant(Array.prototype, '0', setter);
    plant(Object.prototype, 'story', setter);
    plant(Object.prototype, 'value', { get: () => 'planted' });
    raw = calls(given);
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      const on = saved[i][0], key = saved[i][1], field = saved[i][2];
      if (field) define(on, key, field);
      else delete on[key];
    }
  }
  assert.deepEqual(snapshot(raw), before);
});

test('a proxied copy of the input merges exactly as the plain input does', () => {
  const wrap = (/** @type {unknown} */ value) => {
    if (value === null || typeof value !== 'object') return value;
    const copy = Array.isArray(value) ? value.map(wrap) : Object.fromEntries(Object.entries(value).map(([k, v]) =>
      [k, wrap(v)]));
    return new Proxy(copy, { get() { throw new Error('get trap ran'); } });
  };
  const { base, left, right } = scenario();
  const plain = mergeBlockRevisions(base, left, right, ['media']);
  const proxied = mergeBlockRevisions(wrap(base), wrap(left), wrap(right), /** @type {never} */ (wrap(['media'])));
  assert.deepEqual(proxied, plain);
});
