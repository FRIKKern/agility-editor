// The bridge's link, field and binding checks. Each reads only the copy portable-bridge-read.js made: null-prototype
// records and dense lists, walked by index with built-ins taken at load.

import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { validateFieldSchema } from './field-schema.js';
import { BRIDGE, has, invalid, isList, isRec, keysOf, list, matches, own, put, record }
  from './portable-bridge-read.js';

/** @typedef {Record<string, unknown>} Data */

const UNSAFE_URL = /^(?:\/\/|(?:mailto|tel):$)|[\x00-\x1f\x7f-\x9f]/i;
const ALIASES = /** @type {Record<string, string>} */ ({ __proto__: null, text: 'paragraph', 'rich-text': 'paragraph',
  button: 'action', link: 'action' });

/** The reader-facing type `type` is an alias of, if any. @param {unknown} type @returns {string | undefined} */
export const alias = (type) => typeof type === 'string' && has(ALIASES, type) ? ALIASES[type] : undefined;

/** `block`'s slots, in order, with `type` set. @param {Data} block @param {string} type */
export function withType(block, type) {
  const copy = record(), keys = keysOf(block);
  for (let i = 0; i < keys.length; i++) put(copy, keys[i], block[keys[i]]);
  put(copy, 'type', type);
  return copy;
}

/** @param {unknown} values @param {string} name */
function read(values, name) {
  const parts = fieldPath(name);
  if (parts === undefined) return undefined;
  let owner = values;
  for (let i = 0; i < parts.length; i++) owner = isRec(owner) && has(owner, parts[i]) ? owner[parts[i]] : undefined;
  return owner;
}

/** @param {unknown} value @param {string} path */
export function checkUrl(value, path) {
  if (!acceptsFieldValue('url', value) || matches(UNSAFE_URL, /** @type {string} */ (value)))
    invalid(path, 'expected a safe link target');
}

/** Inspect links in nested blocks, inline nodes, and inline mark attributes. @param {unknown} value
 * @param {string} path */
export function checkLinks(value, path) {
  if (isList(value)) {
    for (let index = 0; index < value.length; index++) checkLinks(value[index], `${path}[${index}]`);
  } else if (isRec(value)) {
    const action = value.type === 'action' || alias(value.type) === 'action';
    if (action && value.href === undefined && value.url === undefined && typeof value.content === 'string')
      checkUrl(value.content, `${path}.content`);
    const keys = keysOf(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], at = `${path}.${key}`;
      if (key === 'href' || (key === 'url' && action)) checkUrl(value[key], at);
      else if (key !== BRIDGE) checkLinks(value[key], at);
    }
  }
}

/** A fresh empty schema for a document that declares none. */
function emptySchema() {
  const schema = record();
  put(schema, 'type', 'page');
  put(schema, 'fields', list());
  return schema;
}

/** @param {unknown} schema @param {unknown} values @param {string} path @returns {Data} */
export function checkFields(schema, values, path) {
  if (values !== undefined && !isRec(values)) invalid(path, 'expected a field values record');
  if (schema === undefined) return emptySchema();
  const issues = validateFieldSchema(/** @type {never} */ (schema));
  if (issues.length > 0) {
    const issue = issues[0];
    invalid(issue.path ? `schema.${issue.path}` : 'schema', issue.message);
  }
  const fields = /** @type {Data[]} */ (/** @type {Data} */ (schema).fields);
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i], name = /** @type {string} */ (field.name);
    const value = read(values, name), at = `${path}.${name}`;
    if (value != null && !acceptsFieldValue(/** @type {never} */ (field.type), value))
      invalid(at, 'value does not fit its field type');
    if (field.type === 'url' && value != null) checkUrl(value, at);
    if (field.type === 'url' && has(field, 'default')) checkUrl(field.default, `schema.${field.name}.default`);
    if (field.type === 'portableDoc') {
      checkLinks(own(value, 'blocks'), at);
      checkLinks(own(field.default, 'blocks'), `schema.${field.name}.default`);
    }
  }
  return /** @type {Data} */ (schema);
}

/** @param {Data} block @param {Data} schema @param {string} path */
export function checkBinding(block, schema, path) {
  if (!has(block, 'binding')) return;
  const binding = block.binding;
  if (!isRec(binding) || !fieldPath(binding.field)) invalid(path, 'expected a safe field binding');
  const source = block.type === 'action' ? withType(block, 'button') : block;
  const issue = bindingFinding(/** @type {never} */ (source), /** @type {never} */ (schema), path);
  if (issue) invalid(issue.path, issue.message);
  const fields = /** @type {Data[]} */ (schema.fields);
  let field;
  for (let i = 0; field === undefined && i < fields.length; i++)
    if (fields[i].name === binding.field) field = fields[i];
  if (field !== undefined && field.type === 'url' && binding.fallback !== undefined)
    checkUrl(binding.fallback, `${path}.fallback`);
}
