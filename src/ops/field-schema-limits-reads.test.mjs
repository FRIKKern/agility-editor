// A call's reads are charged to its own budget and depth: every visit, memo hits and primitives included, and every
// own key before any is described. A shared object met again costs its first read and the levels below it again, none
// for an empty record or list, so a memo hit and a fresh read agree at both limits, and no call spends another's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applySchemaMigration, diffFieldSchemas, planSchemaMigration, validateFieldSchema } from './field-schema.js';
import { DEPTH, STEPS } from './field-schema-read.js';

/** @param {string} name @param {Record<string, unknown>} [extra] */
const field = (name, extra = {}) => ({ name, type: 'string', title: name, ...extra });
/** @param {...unknown} fields */
const schema = (...fields) => ({ type: 'page', fields });
/** The first finding's code and message. @param {unknown} value */
const first = (value) => {
  const [finding] = validateFieldSchema(value);
  return finding ? `${finding.code}: ${finding.message}` : '';
};
/** `value` nested `levels` records deep. @param {number} levels @param {unknown} value @returns {unknown} */
const wrap = (levels, value) => levels === 0 ? value : { a: wrap(levels - 1, value) };
// A default sits three levels below its schema: the schema, its field list, the field.
const AT = 3;

test('own keys are charged before any is described', () => {
  let described = 0;
  const keys = Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => keys,
    getOwnPropertyDescriptor(t, key) { described += 1; return Reflect.getOwnPropertyDescriptor(t, key); } });
  assert.match(first(wide), /^schema-data: .*over 500000 reads/);
  const list = new Proxy([], { ownKeys: () => [...keys.map((_, i) => `${i}`), 'length'],
    getOwnPropertyDescriptor(t, key) { described += 1; return Reflect.getOwnPropertyDescriptor(t, key); } });
  assert.throws(() => diffFieldSchemas(schema(), schema(), list), { code: 'data', message: /over 500000 reads/ });
  assert.equal(described, 0);
});

/** A field with `width` extra keys, listed `count` times. @param {number} width @param {number} count */
function sharedFields(width, count) {
  const big = field('a', Object.fromEntries(Array.from({ length: width }, (_, i) => [`x${i}`, 0])));
  return schema(...Array.from({ length: count }, () => big));
}

test('memo hits are charged: a shared field met again costs its whole read again', () => {
  // Read once, the field, its 1003 keys, descriptors and values, and a 200-item list cost under 4000 steps.
  assert.doesNotMatch(first(sharedFields(1000, 1)), /reads/);
  assert.match(first(sharedFields(1000, 200)), /^schema-data: .*over 500000 reads/);
  // Under the budget the shared field is read as it is: one field-name finding for each repeat.
  assert.equal(validateFieldSchema(sharedFields(1000, 100)).filter(({ code }) => code === 'field-name').length, 99);
});

test('the budget is each call\'s own: calls just under it never add up', () => {
  for (let i = 0; i < 3; i++) assert.doesNotMatch(first(sharedFields(1000, 150)), /reads/);
  assert.match(first(sharedFields(1000, 200)), /reads/);
  assert.deepEqual(validateFieldSchema(schema(field('a'))), []);
});

test('a value sits at most DEPTH levels deep, a leaf too', () => {
  const at = (/** @type {number} */ levels) => first(schema(field('a', { default: wrap(levels, 'leaf') })));
  assert.equal(at(DEPTH - AT), 'field-default: invalid default');
  assert.match(at(DEPTH - AT + 1), /^schema-data: .*nests over 64 deep/);
});

test('a memo hit charges the levels it read below itself, as a fresh read would', () => {
  const shared = wrap(40, 'leaf');
  const twice = (/** @type {number} */ levels) => first(schema(
    field('a', { default: shared }), field('b', { default: wrap(levels, shared) })));
  const fresh = (/** @type {number} */ levels) => first(schema(
    field('b', { default: wrap(levels, wrap(40, 'leaf')) })));
  const room = DEPTH - AT - 40;
  assert.equal(twice(room), 'field-default: invalid default');
  assert.equal(fresh(room), 'field-default: invalid default');
  assert.match(twice(room + 1), /nests over 64 deep/);
  assert.match(fresh(room + 1), /nests over 64 deep/);
});

test('an empty record or list reads no level below itself, met fresh or again', () => {
  for (const empty of [{}, []]) {
    const twice = (/** @type {number} */ levels) => first(schema(
      field('a', { default: empty }), field('b', { default: wrap(levels, empty) })));
    assert.equal(twice(DEPTH - AT), 'field-default: invalid default');
    assert.match(twice(DEPTH - AT + 1), /nests over 64 deep/);
  }
});

test('a plan made from a schema at the depth limit can be applied: its schema is read as deep as it was', () => {
  // A rich default's blocks list sits five levels below the schema, so its item's leaf sits five below that.
  const deep = (/** @type {number} */ levels) => schema({ name: 'body', type: 'portableDoc', title: 'Body',
    default: { blocks: [wrap(levels, 'leaf')] } });
  const room = DEPTH - 5;
  const plan = planSchemaMigration(schema(), deep(room), []);
  assert.deepEqual(applySchemaMigration(schema(), [], plan).schema, deep(room));
  assert.throws(() => planSchemaMigration(schema(), deep(room + 1), []), { code: 'data', message: /nests over 64/ });
});
