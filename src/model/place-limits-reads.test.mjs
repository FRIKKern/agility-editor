// validateSection reads each object once per call, a failure included, and charges every visit and own key to the
// call's own budget and depth, memo hits included, so a shared value costs what walking it again would cost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSection } from './place.js';
import { DEPTH, STEPS, reader } from './place-read.js';

// One JSON text, parsed afresh for each case, so each case may break its own section in any way.
const SECTION = JSON.stringify({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16], z: 1 }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'top', blocks: ['h1', 'img'] }],
  },
});
const valid = () => JSON.parse(SECTION);
const codes = (/** @type {unknown} */ section) => validateSection(section).map((f) => f.code);
const READS = `a section is at most ${STEPS} reads`, DEEP = `a section nests at most ${DEPTH} deep`;
const stop = (/** @type {string} */ message) => [{ code: 'section', path: '', message }];

/** `target` behind a proxy that counts its ownKeys and descriptor traps by key. @param {object} target
 * @param {Record<string, number>} log */
const counted = (target, log) => new Proxy(target, {
  ownKeys: (t) => (log.keys = (log.keys ?? 0) + 1, Reflect.ownKeys(t)),
  getOwnPropertyDescriptor: (t, k) => (log[String(k)] = (log[String(k)] ?? 0) + 1,
  Reflect.getOwnPropertyDescriptor(t, k)),
});

test('an object met in the blocks, in two frames and in a relation has its keys and each descriptor read once', () => {
  /** @type {Record<string, number>} */ const log = {};
  const s = valid(), shared = counted({ by: 'owner', reason: 'kept', id: 'h1' }, log);
  s.blocks.push(shared);
  s.layout.frames.wide.pin = shared;
  s.layout.frames.compact.pin = shared;
  s.layout.relations[0].via = shared;
  assert.deepEqual(codes(s), []);
  assert.deepEqual({ ...log }, { keys: 1, by: 1, reason: 1, id: 1 });
});

test('an object a trap makes unreadable is read once: met again by the same call, no trap runs again', () => {
  let calls = 0;
  const broken = new Proxy({}, { ownKeys: () => { calls++; throw new Error('no keys'); } });
  const s = valid();
  s.layout.frames.wide.pin = broken;
  assert.deepEqual(validateSection(s), stop('a section is data the validator can read'));
  assert.equal(calls, 1);
  // One reader meets it twice, each failure caught, as one call would at a second place.
  const r = reader();
  for (let i = 0; i < 2; i++) {
    assert.throws(() => r.copy(broken, 1), (error) => error !== null && !(error instanceof Error));
    assert.throws(() => r.shape(broken, 1), (error) => error !== null && !(error instanceof Error));
  }
  assert.equal(calls, 2);
});

test('an own key whose value is undefined is a value, apart from a key the section lacks', () => {
  const s = valid();
  assert.deepEqual(codes({ ...s, variant: undefined }), ['variant']);
  assert.deepEqual(codes(s), []);
  s.layout.relations[1].blocks = [undefined, 'h1'];
  assert.deepEqual(validateSection(s).map((f) => f.path), ['layout.relations.1.blocks.0']);
});

test('memo hits alone push a call over its budget, and the next call has a budget of its own', () => {
  /** @type {unknown} */ let node = 1;
  for (let i = 0; i < 20; i++) node = [node, node];
  const s = valid();
  s.layout.frames.wide.pin = { by: 'owner', reason: 'kept', node };
  // Twenty fresh lists of three keys each: about a hundred fresh reads. Two to the twentieth visits by memo hits.
  assert.deepEqual(validateSection(s), stop(READS));
  assert.deepEqual(codes(valid()), []);
  assert.deepEqual(validateSection(s), stop(READS));
});

/** A chain of `n` records, `{ a: { a: ... { a: leaf } } }`. @param {number} n @param {unknown} leaf */
function chain(n, leaf) {
  let node = leaf;
  for (let i = 0; i < n; i++) node = { a: node };
  return node;
}

test('a value past the depth stops the call, a primitive leaf as much as a record', () => {
  // layout.deep sits at depth 2, so a chain of n records puts its leaf at depth 2 + n.
  for (const leaf of [1, undefined, null, 'x']) {
    const fits = valid(), over = valid();
    fits.layout.deep = chain(DEPTH - 2, leaf);
    over.layout.deep = chain(DEPTH - 1, leaf);
    assert.deepEqual(codes(fits), [], `${leaf}`);
    assert.deepEqual(validateSection(over), stop(DEEP), `${leaf}`);
  }
});

test('a memo hit checks the levels below it as a fresh read does; an empty record or list has none', () => {
  const tail = chain(20, 1);
  const shared = valid(), fresh = valid();
  shared.layout.first = tail;
  shared.layout.deep = chain(DEPTH - 21, tail);
  fresh.layout.deep = chain(DEPTH - 21, chain(20, 1));
  assert.deepEqual(validateSection(fresh), stop(DEEP));
  assert.deepEqual(validateSection(shared), stop(DEEP));
  for (const empty of [{}, []]) {
    const s = valid();
    s.layout.first = empty;
    s.layout.deep = chain(DEPTH - 2, empty);
    assert.deepEqual(codes(s), [], JSON.stringify(empty));
    s.layout.deep = chain(DEPTH - 1, empty);
    assert.deepEqual(validateSection(s), stop(DEEP), JSON.stringify(empty));
  }
});
