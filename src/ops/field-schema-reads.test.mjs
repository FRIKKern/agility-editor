// Each call reads its schemas, blocks, renames, ledger, options and plan once, as own JSON data, through one memo:
// no getter or `get` trap runs, no key Object.prototype holds is read, no built-in a page replaces is called, and a
// callable, revoked or lying value is refused with the code of where it sits, never with a trap's own error.
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateFieldSchema } from './field-schema.js';

/** @typedef {import('./field-schema.js').DynamicField} Field */
/** @param {string} name @param {Field['type']} [type] @returns {Field} */
const field = (name, type = 'string') => ({ name, type, title: name });
/** @param {...Field} fields */
const schema = (...fields) => ({ type: 'page', fields });
/** @param {unknown} value */
const codes = (value) => validateFieldSchema(value).map(({ code }) => code);

test('a key listed with no descriptor is no property, but an own undefined is no JSON', () => {
  const ghost = new Proxy(field('a'), { ownKeys: (t) => [...Reflect.ownKeys(t), 'ghost'] });
  assert.deepEqual(codes(schema(ghost)), []);
  assert.deepEqual(codes(schema({ ...field('a'), default: undefined })), ['schema-data']);
});
