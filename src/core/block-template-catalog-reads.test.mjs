// admitBlockTemplate reads a third party's composition as own data before admission: no inherited key or getter
// stands in for a missing field, a proxy's traps run once in that read and never in admission, a built-in's id stays
// taken and a replaced built-in never makes the door throw. Every composition here is synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admitBlockTemplate } from './block-template-catalog.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const ARRAY = Array.prototype, ARRAY_LENGTH = describe(Array.prototype, 'length');

/** @returns {any} */
const card = () => ({ id: 'note-card', title: 'Note card', members: [
  { key: 'items', block: { type: 'list', items: ['First', 'Second'] }, wide: [1, 1, 2, 17] }] });

/** Runs `fn` with `key` planted on `on`, then puts back what was there, Array.prototype's length too.
 * @param {object} on @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => any} fn */
function planted(on, key, entry, fn) {
  const was = describe(on, key);
  define(on, key, { configurable: true, ...entry });
  try {
    return fn();
  } finally {
    if (was) define(on, key, was);
    else delete on[key];
    if (on === ARRAY) define(ARRAY, 'length', ARRAY_LENGTH);
  }
}

/** @param {any} result */
const codes = (result) => result.ok ? 'ok' : result.findings.map((/** @type {any} */ f) => `${f.code} ${f.path}`);

test('a missing field is refused as missing, whatever Object.prototype holds', () => {
  /** @type {[string, unknown, (c: any) => void, string][]} */
  const cases = [
    ['id', 'sneak-card', (c) => { delete c.id; }, 'id composition.id'],
    ['title', 'Sneak', (c) => { delete c.title; }, 'title composition.title'],
    ['members', card().members, (c) => { delete c.members; }, 'members composition.members'],
    ['key', 'sneak', (c) => { delete c.members[0].key; }, 'key composition.members.0.key'],
    ['wide', [1, 1, 2, 17], (c) => { delete c.members[0].wide; }, 'area composition.members.0.wide'],
  ];
  for (const [key, value, drop, finding] of cases) {
    const input = card();
    drop(input);
    let reads = 0;
    const got = planted(Object.prototype, key, { get() { reads++; return value; } }, () => admitBlockTemplate(input));
    assert.deepEqual(codes(got), [finding], key);
    assert.equal(reads, 0, key);
  }
});

test('a built-in replaced so that admission throws comes back as a refusal, never the thrown error', () => {
  const has = describe(WeakSet.prototype, 'has');
  /** @type {any} */ let result;
  define(WeakSet.prototype, 'has', { ...has, value() { throw new Error('replaced'); } });
  try {
    result = admitBlockTemplate({ ...card(), title: ' Spaced ' });
  } finally { define(WeakSet.prototype, 'has', has); }
  assert.deepEqual(codes(result), ['data composition']);
  assert.equal(result.reason, 'invalid-composition');
});
