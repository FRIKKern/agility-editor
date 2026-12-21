// Field autocomplete reads a caller's document, context and choice once per call as own data: one key list and one
// descriptor per (object, key) however often a call asks, a hostile proxy as no value, a lying list refused before any
// item is described, a step budget of the call's own, and built-ins taken at load. Synthetic schemas only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterCompatibleFields, planInlineFieldInsertion, rankFieldSuggestions } from './field-autocomplete.js';
import { STEPS } from './field-autocomplete-read.js';

const SavedRangeError = RangeError;

/** @import { FieldSchema } from '../model/binding.js' */
/** @param {string} name @param {FieldSchema['type']} [type] @param {string} [title] @returns {FieldSchema} */
const field = (name, type = 'string', title = name) => ({ name, type, title });

/** A proxy over `target` that counts every trap by name and key. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const counts = new Map();
  const bump = (/** @type {string} */ name) => counts.set(name, (counts.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => (bump(`describe:${String(key)}`), Reflect.getOwnPropertyDescriptor(t, key)),
    get: (t, key, r) => (bump(`get:${String(key)}`), Reflect.get(t, key, r)),
    has: (t, key) => (bump(`has:${String(key)}`), Reflect.has(t, key)),
  });
  return { proxy, counts };
}

/** @param {Map<string, number>} counts @param {string} what */
function once(counts, what) {
  for (const [name, count] of counts) assert.equal(count, 1, `${what}: ${name} read ${count} times`);
  assert.equal([...counts.keys()].some((name) => name.startsWith('get:')), false, `${what}: no get trap runs`);
}

test('one plan reads the document, context, choice and each field once, however often it asks', () => {
  const entry = counted(field('title'));
  const list = counted([entry.proxy, field('photo', 'image')]);
  const doc = counted({ type: 'page', fields: list.proxy });
  const context = counted({ slot: 'heading', blockId: 'lead', query: 'doc.title', surface: 'web',
    values: entry.proxy });
  const [row] = rankFieldSuggestions({ fields: [field('title')] }, { slot: 'heading', query: 'doc.title' });
  const choice = counted({ kind: row.kind, field: counted({ name: 'title', type: 'string' }).proxy });
  const plan = planInlineFieldInsertion(/** @type {never} */ (doc.proxy), /** @type {never} */ (context.proxy),
    /** @type {never} */ (choice.proxy));
  assert.deepEqual(plan?.forward, [{ op: 'bind-field', id: 'lead', field: 'title', mode: 'text' }]);
  for (const [what, { counts }] of Object.entries({ entry, list, doc, context, choice })) once(counts, what);
  assert.equal(list.counts.get('describe:length'), 1);
  assert.equal(doc.counts.get('describe:readOnly'), 1);
  assert.equal(entry.counts.get('ownKeys'), 1, 'the entry, met again as the values, lists its keys once');
});

test('a revoked or throwing proxy anywhere is no value, never a throw', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const throwing = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap ran'); },
    ownKeys() { throw new Error('trap ran'); } });
  const doc = { fields: [field('title')] }, context = { slot: 'heading', blockId: 'lead' };
  for (const bad of [revoked.proxy, throwing]) {
    assert.deepEqual(rankFieldSuggestions(/** @type {never} */ (bad), /** @type {never} */ (context)), []);
    assert.deepEqual(rankFieldSuggestions(/** @type {never} */ (doc), /** @type {never} */ (bad)), []);
    assert.deepEqual(filterCompatibleFields(/** @type {never} */ ({ fields: bad }), 'heading'), []);
    assert.deepEqual(filterCompatibleFields(/** @type {never} */ ({ fields: [bad, field('title')] }), 'heading'),
      [field('title')]);
    const [row] = rankFieldSuggestions(doc, /** @type {never} */ (context));
    assert.equal(planInlineFieldInsertion(doc, /** @type {never} */ (context), /** @type {never} */ (bad)), null);
    assert.equal(planInlineFieldInsertion(doc, /** @type {never} */ (context),
      /** @type {never} */ ({ kind: 'field', field: bad })), null);
    const values = rankFieldSuggestions(doc, /** @type {never} */ ({ ...context, values: bad }));
    assert.deepEqual(values.map(({ kind }) => kind), ['field'], 'unreadable values propose no new field');
    assert.equal(row.kind, 'field');
  }
});

test('a list whose keys or length lie is refused before any item is described', () => {
  let described = 0;
  const lying = (/** @type {string[]} */ keys, /** @type {number} */ length) => new Proxy([field('title')], {
    ownKeys: () => keys,
    getOwnPropertyDescriptor(t, key) {
      if (key === 'length') return { value: length, writable: true, enumerable: false, configurable: false };
      described++;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  for (const [keys, length] of /** @type {[string[], number][]} */ ([[['0', '5', 'length'], 1],
    [['0', 'extra', 'length'], 1], [['0', 'length'], 2 ** 32], [['0', 'length'], 0.5], [['00', 'length'], 1]])) {
    assert.deepEqual(filterCompatibleFields(/** @type {never} */ ({ fields: lying(keys, length) }), 'heading'), [],
      `${keys} with length ${length}`);
  }
  assert.equal(described, 0);
  // A hole is skipped, and items keep their index order whatever order the keys come in.
  const order = new Proxy([field('a'), field('b'), field('c')], { ownKeys: () => ['2', '0', 'length'] });
  assert.deepEqual(filterCompatibleFields(/** @type {never} */ ({ fields: order }), 'heading').map((f) => f.name),
    ['a', 'c']);
});

test('the step budget is the call\'s own: past it the call refuses, and the next call starts afresh', () => {
  const huge = { fields: new Array(STEPS + 1).fill(0) };
  assert.throws(() => filterCompatibleFields(/** @type {never} */ (huge), 'heading'),
    (/** @type {unknown} */ error) => error instanceof SavedRangeError && /over \d+ reads/.test(String(error)));
  const shared = field('title');
  // 20,000 entries list and describe about 40,000 steps; only their memo-hit visits carry the call past STEPS.
  const many = { fields: new Array(20000).fill(shared) };
  assert.throws(() => filterCompatibleFields(/** @type {never} */ (many), 'heading'), SavedRangeError,
    'a memo hit still costs a step');
  assert.deepEqual(filterCompatibleFields({ fields: [shared] }, 'heading'), [shared]);
  // A trap that calls in again gets a budget of its own, and the outer call's answer is whole.
  const nested = new Proxy(field('title'), { getOwnPropertyDescriptor(t, key) {
    assert.throws(() => filterCompatibleFields(/** @type {never} */ (huge), 'heading'), SavedRangeError);
    return Reflect.getOwnPropertyDescriptor(t, key);
  } });
  assert.deepEqual(filterCompatibleFields({ fields: [nested] }, 'heading'), [field('title')]);
});

test('replaced Array, String, RegExp, Set, Map and Object members change no answer', () => {
  const doc = { fields: [field('title'), field('story.title', 'string', 'Story title'), field('photo', 'image')] };
  const context = { slot: 'heading', blockId: 'lead', query: '  doc.Story ', label: 'Lead', values: { lead: 1 } };
  const ranked = rankFieldSuggestions(doc, /** @type {never} */ (context));
  const plan = planInlineFieldInsertion(doc, /** @type {never} */ (context), ranked[0]);
  const targets = /** @type {[object, string][]} */ ([[Array.prototype, 'map'], [Array.prototype, 'filter'],
    [Array.prototype, 'sort'], [Array.prototype, 'push'], [Array.prototype, 'find'], [Array.prototype, 'includes'],
    [Array.prototype, 'some'], [Array.prototype, 'indexOf'], [Array.prototype, 'at'], [String.prototype, 'trim'],
    [String.prototype, 'toLowerCase'], [String.prototype, 'replace'], [String.prototype, 'startsWith'],
    [String.prototype, 'includes'], [String.prototype, 'split'], [RegExp.prototype, 'test'], [RegExp.prototype, 'exec'],
    [Set.prototype, 'add'], [Map.prototype, 'set'], [Map.prototype, 'get'], [Map.prototype, 'has'],
    [Object, 'getOwnPropertyDescriptor'], [Object, 'getOwnPropertyNames'], [Object, 'hasOwn'], [Object, 'freeze'],
    [Object, 'fromEntries'], [Reflect, 'ownKeys'], [Array, 'isArray'], [globalThis, 'Number']]);
  const saved = targets.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  /** @type {unknown[]} */ let after = [];
  try {
    for (const [owner, key] of targets) {
      Object.defineProperty(owner, key, { value() { throw new Error(`${key} ran`); }, configurable: true,
        writable: true });
    }
    after = [rankFieldSuggestions(doc, /** @type {never} */ (context)),
      planInlineFieldInsertion(doc, /** @type {never} */ (context), ranked[0]),
      filterCompatibleFields(doc, 'heading')];
  } catch (error) {
    after = [error];
  } finally {
    targets.forEach(([owner, key], i) => Object.defineProperty(owner, key, /** @type {PropertyDescriptor} */
      (saved[i])));
  }
  assert.deepEqual(after, [ranked, plan, filterCompatibleFields(doc, 'heading')]);
  assert.deepEqual(ranked.map((row) => row.field.name), ['story.title', 'title', 'story_2']);
});

test('an email or read-only context never lists its values', () => {
  const doc = { fields: [field('title')] };
  let listed = 0;
  const values = new Proxy(Object.fromEntries(Array.from({ length: STEPS }, (_, i) => [`v${i}`, i])),
    { ownKeys: (t) => (listed++, Reflect.ownKeys(t)) });
  for (const context of [{ slot: 'heading', surface: 'email', values }, { slot: 'heading', readOnly: true, values },
    { slot: 'heading', surface: 'mail', values }]) {
    assert.deepEqual(rankFieldSuggestions(doc, /** @type {never} */ (context)).map(({ kind }) => kind), ['field']);
  }
  assert.deepEqual(rankFieldSuggestions({ ...doc, readOnly: true }, /** @type {never} */ ({ slot: 'heading', values }))
    .map(({ kind }) => kind), ['field']);
  assert.equal(listed, 0);
});
