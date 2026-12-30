// A call's reads are charged to its own budget and depth: every visit, memo hits and primitives included, and every
// own key before any is described. A shared object met again costs its first read and the levels below it again, none
// for an empty record or list, so a memo hit and a fresh read agree at both limits, and no call spends another's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldSchema } from './field-schema.js';
import { DEPTH } from './field-schema-read.js';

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

/** A field with `width` extra keys, listed `count` times. @param {number} width @param {number} count */
function sharedFields(width, count) {
  const big = field('a', Object.fromEntries(Array.from({ length: width }, (_, i) => [`x${i}`, 0])));
  return schema(...Array.from({ length: count }, () => big));
}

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
