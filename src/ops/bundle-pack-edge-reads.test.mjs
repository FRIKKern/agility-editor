// The bundle reader's edges: every sort comparison is spent from the call's budget, a list's length is a visit with
// a depth of its own, hidden list items and record values are visited before their refusal, an empty schema handed
// back is never shared with the next call, and a url field is checked on built-ins taken at load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packTier1Bundle as packWith } from './bundle-pack.js';
import { canonical } from './bundle-pack-hash.js';
import { DEPTH, newReader, readData } from './bundle-pack-read.js';

/** The packer, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [options] */
const packTier1Bundle = (section, options) => packWith(section, /** @type {import('./bundle-pack.js').Options} */ (
  options));
const section = () => ({ type: 'section', id: 's', _rev: 'rev-1', fields: {}, blocks: [] });
const TOO_MANY = /the bundle input needs more than 1000000 read steps/;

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
  // 300000 keys and their values come to 600001 steps; sorting them takes millions of comparisons more.
  assert.throws(() => packTier1Bundle({ ...section(), wide: shuffled(300000) }), TOO_MANY);
});

test('visits a list\'s length, which costs a step and sits one level deeper', () => {
  const reader = newReader();
  readData(reader, [], 'x');
  assert.equal(reader.steps, 3);
  assert.ok(readData(newReader(), wrap([], DEPTH - 1), 'x'));
  assert.throws(() => readData(newReader(), wrap([], DEPTH), 'x'), /\.length nests deeper than 256 levels/);
  assert.ok(readData(newReader(), wrap({}, DEPTH), 'x'));
});

test('visits a hidden list item and every record value before refusing them', () => {
  let traps = 0;
  const counted = new Proxy({ a: 1 }, { ownKeys: (t) => { traps++; return Reflect.ownKeys(t); } });
  const hidden = Object.defineProperty(['a'], 0, { value: counted, enumerable: false });
  assert.throws(() => readData(newReader(), hidden, 'x'), /x expected enumerable data properties/);
  assert.equal(traps, 1);
  const loop = ['a'];
  Object.defineProperty(loop, 0, { value: loop, enumerable: false });
  assert.throws(() => readData(newReader(), loop, 'x'), /x\.0 expected acyclic JSON data/);
  const record = Object.defineProperty({ a: counted }, 'note', { value: 1, enumerable: false });
  assert.throws(() => readData(newReader(), record, 'x'), /x expected enumerable data properties/);
  assert.equal(traps, 2);
  const deep = Object.defineProperty({ a: 1 }, 'note', { value: wrap(1, DEPTH), enumerable: false });
  assert.throws(() => readData(newReader(), deep, 'x'), /x\.note\..* nests deeper/);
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

test('checks a url field on built-ins taken at load', () => {
  const schema = { type: 'page', fields: [{ name: 'link', type: 'url', title: 'Link' }] };
  const linked = (link) => ({ ...section(), fields: { link },
    blocks: [{ type: 'text', id: 't', text: 'Go', intent: { boundFieldRefs: ['link'] } }] });
  const status = (link) => packTier1Bundle(linked(link), { schema }).bindings[0].status;
  assert.equal(status('https://example.com/a'), 'resolved');
  assert.equal(status('/a'), 'resolved');
  assert.equal(status('not a url'), 'stale');
  const clean = packTier1Bundle(linked('https://example.com/a'), { schema });
  const exec = RegExp.prototype.exec, canParse = URL.canParse, trim = String.prototype.trim;
  let packed, bad;
  try {
    RegExp.prototype.exec = () => null;
    URL.canParse = () => false;
    String.prototype.trim = () => 'changed';
    packed = packTier1Bundle(linked('https://example.com/a'), { schema });
    bad = status('not a url');
  } finally {
    RegExp.prototype.exec = exec;
    URL.canParse = canParse;
    String.prototype.trim = trim;
  }
  assert.deepEqual(packed, clean);
  assert.equal(bad, 'stale');
});
