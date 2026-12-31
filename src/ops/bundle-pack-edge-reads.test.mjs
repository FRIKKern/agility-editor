// The bundle reader's edges: every sort comparison is spent from the call's budget, a list's length is a visit with
// a depth of its own, hidden list items and record values are visited before their refusal, an empty schema handed
// back is never shared with the next call, and a url field is checked on built-ins taken at load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packTier1Bundle as packWith } from './bundle-pack.js';
import { canonical } from './bundle-pack-hash.js';
import { STEPS, DEPTH, newReader, readData } from './bundle-pack-read.js';

/** The packer, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [options] */
const packTier1Bundle = (section, options) => packWith(section, /** @type {import('./bundle-pack.js').Options} */ (
  options));
const section = () => ({ type: 'section', id: 's', _rev: 'rev-1', fields: {}, blocks: [] });

/** A record of `count` keys in a shuffled order. @param {number} count */
function shuffled(count) {
  const keys = Array.from({ length: count }, (_, i) => `k${(i * 7919) % count}`);
  /** @type {Record<string, number>} */ const record = {};
  for (const key of keys) record[key] = 0;
  return record;
}

/** `value` inside `levels` records. @param {unknown} value @param {number} levels */
function wrap(value, levels) {
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
}

test('spends every comparison of a key sort, so a record that fits its keys can still be over budget', () => {
  const reader = newReader(), count = 2000;
  readData(reader, shuffled(count), 'x');
  // One visit, the listed keys and one visit per value come to 1 + 2 * count; the sort spends the rest.
  assert.ok(reader.steps > 1 + 2 * count + count);
  const digest = newReader();
  canonical({ c: 1, a: 2, b: 3 }, digest);
  assert.ok(digest.steps >= 2);
  // With room for the visits, the keys and one comparison for each key, it is the sort that goes over.
  const near = newReader();
  near.steps = STEPS - (1 + 2 * count + count);
  assert.throws(() => readData(near, shuffled(count), 'x'), (error) => error === near.stop);
});

test('visits a list\'s length, which costs a step and sits one level deeper', () => {
  const reader = newReader();
  readData(reader, [], 'x');
  assert.equal(reader.steps, 3);
  assert.ok(readData(newReader(), wrap([], DEPTH - 1), 'x'));
  assert.throws(() => readData(newReader(), wrap([], DEPTH), 'x'), /\.length nests deeper than 256 levels/);
  assert.ok(readData(newReader(), wrap({}, DEPTH), 'x'));
});

test('hands back a fresh empty schema, so changing one never reaches the next call', () => {
  const clean = packTier1Bundle(section());
  const first = packTier1Bundle(section());
  let ran = 0;
  Object.defineProperty(first.source.schema, 'fields', { get: () => { ran++; return [{ name: 'x' }]; } });
  Object.defineProperty(first.source.schema, 'type', { value: 'changed' });
  const next = packTier1Bundle(section());
  assert.equal(ran, 0);
  assert.deepEqual(next, clean);
  assert.notEqual(next.source.schema, clean.source.schema);
});

test('checks a url field', () => {
  const schema = { type: 'page', fields: [{ name: 'link', type: 'url', title: 'Link' }] };
  const linked = (link) => ({ ...section(), fields: { link },
    blocks: [{ type: 'text', id: 't', text: 'Go', intent: { boundFieldRefs: ['link'] } }] });
  const status = (link) => packTier1Bundle(linked(link), { schema }).bindings[0].status;
  assert.equal(status('https://example.com/a'), 'resolved');
  assert.equal(status('/a'), 'resolved');
  assert.equal(status('not a url'), 'stale');
});
