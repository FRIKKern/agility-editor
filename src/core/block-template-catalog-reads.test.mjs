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

test('an inherited priority or group never stands in, and its getter never runs', () => {
  let reads = 0;
  const getter = (/** @type {string} */ value) => ({ get() { reads++; return value; } });
  const result = planted(Object.prototype, 'priority', getter('high'),
    () => planted(Object.prototype, 'group', getter('basics'), () => admitBlockTemplate(card())));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.ok && result.composition.metadata.priority, 'normal');
  assert.equal(result.ok && result.composition.metadata.group, 'layouts');
  assert.equal(reads, 0);
});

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

test('a proxy\'s traps run in the catalogue\'s one read, never in admission', () => {
  /** @type {Record<string, number>} */ const traps = {};
  /** @param {object} target */
  const watched = (target) => new Proxy(target, {
    get(t, k, r) { traps.get = (traps.get ?? 0) + 1; return Reflect.get(t, k, r); },
    ownKeys(t) { traps.ownKeys = (traps.ownKeys ?? 0) + 1; return Reflect.ownKeys(t); },
  });
  const input = card();
  input.members[0].block = watched(input.members[0].block);
  input.members = watched(input.members);
  const result = admitBlockTemplate(watched(input));
  assert.equal(codes(result), 'ok');
  assert.deepEqual(traps, { ownKeys: 3 }, 'no get trap, one ownKeys per proxy');
  assert.deepEqual(result.ok && Object.keys(result.composition.members[0].block), ['type', 'items']);
  const sentinel = new Error('trap');
  const throwing = new Proxy(card(), { ownKeys() { throw sentinel; }, get() { throw sentinel; } });
  assert.deepEqual(codes(admitBlockTemplate(throwing)), ['data composition']);
  const sparse = card();
  sparse.members[0].wide = [1, 1, , 17];
  const hole = planted(ARRAY, '2', { get() { throw sentinel; } }, () => admitBlockTemplate(sparse));
  assert.deepEqual(codes(hole), ['data composition.members.0.wide']);
});

test('a built-in\'s id stays taken when Set.prototype.has is replaced after load', () => {
  const has = describe(Set.prototype, 'has');
  /** @type {any} */ let result;
  define(Set.prototype, 'has', { ...has, value() { return false; } });
  try {
    result = admitBlockTemplate({ ...card(), id: 'hero' });
  } finally { define(Set.prototype, 'has', has); }
  assert.deepEqual(codes(result), ['id-taken composition.id']);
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
