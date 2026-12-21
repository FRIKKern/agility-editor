// How field-derived.js compiles formulas, orders them and applies one transform. Formulas are read through the call's
// one reader (field-derived-read.js); what is kept of them is null-prototype records and lists, worked on only with
// built-ins taken at load, so a page that replaces a String, Array or Math member changes nothing here.

import { fieldPath } from '../model/binding.js';
import { apply, hasOwn, list, push, put, record, refuse } from './field-derived-read.js';

/** @typedef {import('./field-derived-read.js').Reader} Reader */
/** @typedef {import('./field-derived.js').Operand} Operand */
/** @typedef {import('./field-derived.js').Scalar} Scalar */
/** @typedef {{op: string, refs: string[], args: unknown[]}} Recipe */
/** @typedef {{recipes: Record<string, Recipe>, names: string[]}} Compiled */
/** @typedef {{field: string, index: number, low: number, refs: string[], next: number, active: boolean}} Node */

const GLOBAL = globalThis, StringCtor = GLOBAL.String, STRING = StringCtor.prototype;
const indexOf = STRING.indexOf, slice = STRING.slice, trim = STRING.trim, charCodeAt = STRING.charCodeAt;
const toUpper = STRING.toUpperCase, toLower = STRING.toLowerCase, sort = GLOBAL.Array.prototype.sort;
const isFinite = GLOBAL.Number.isFinite, round = GLOBAL.Math.round;
const TEXT_LIMIT = 1_000_000;
const TOO_LONG = 'Derived text exceeds one million UTF-16 units';
const VARIADIC = { __proto__: null, concat: true, coalesce: true };
const UNARY = { __proto__: null, upper: true, lower: true, trim: true, count: true, round: true };

/** @param {unknown} value @returns {value is Scalar} */
export const scalar = (value) => value === null || typeof value === 'string'
  || typeof value === 'boolean' || (typeof value === 'number' && isFinite(value));

/** Sorts `items` in place with the saved sort.
 * @param {unknown[]} items @param {(a: unknown, b: unknown) => number} by */
export const sortBy = (items, by) => { apply(sort, items, [by]); };

/** An ordinary list holding `items`, for what the caller gets back. @param {unknown[]} items @returns {unknown[]} */
export function ordinary(items) {
  const out = [];
  for (let i = 0; i < items.length; i++) put(out, i, items[i]);
  return out;
}

/** @param {string} template @param {string} path @returns {unknown[]} */
function templateArgs(template, path) {
  const args = list();
  let cursor = 0;
  for (let start = apply(indexOf, template, ['{{']); start !== -1;
    start = apply(indexOf, template, ['{{', cursor])) {
    const end = apply(indexOf, template, ['}}', start + 2]);
    const field = end === -1 ? '' : apply(trim, apply(slice, template, [start + 2, end]), []);
    if (!fieldPath(field)) refuse('derived-template', path, 'A placeholder needs a closed, safe field path');
    push(args, apply(slice, template, [cursor, start]));
    push(args, { __proto__: null, field });
    cursor = end + 2;
  }
  push(args, apply(slice, template, [cursor]));
  return args;
}

/** @param {Reader} reader @param {unknown} value @param {string} path @returns {{op: string, args: unknown[]}} */
function transformArgs(reader, value, path) {
  const raw = reader.view(value, 1, 'derived-formula', path);
  const args = reader.at(raw, 'args', 'derived-formula', path);
  const op = reader.at(raw, 'op', 'derived-formula', path);
  const variadic = typeof op === 'string' && hasOwn(VARIADIC, op);
  const unary = typeof op === 'string' && hasOwn(UNARY, op);
  const formula = () => refuse('derived-formula', path, 'Expected a supported transform and its arguments');
  if (raw === undefined || !raw.plain || !(variadic || unary)) formula();
  // A list that is sparse, lying or holds an accessor is a bad operand, as a hole or a getter in it always was.
  const items = reader.view(args, 2, 'derived-operand', path);
  if (items === undefined || !items.list || (variadic ? items.items.length === 0 : items.items.length !== 1))
    formula();
  const operands = list();
  for (let index = 0; index < items.items.length; index++) {
    const operand = reader.item(items, index, 'derived-operand', path);
    if (scalar(operand)) { push(operands, operand); continue; }
    const slots = reader.view(operand, 3, 'derived-operand', path);
    const field = reader.at(slots, 'field', 'derived-operand', path);
    if (slots !== undefined && slots.plain && fieldPath(field)) push(operands, { __proto__: null, field });
    else refuse('derived-operand', path, 'Expected a finite scalar or a safe field reference');
  }
  const out = { __proto__: null, op, args: operands };
  return /** @type {{op: string, args: unknown[]}} */ (/** @type {unknown} */ (out));
}

/** @param {Reader} reader @param {unknown} definitions @returns {Compiled} */
export function compile(reader, definitions) {
  const root = reader.view(definitions, 0, 'derived-definitions', 'definitions');
  if (root === undefined || !root.plain)
    refuse('derived-definitions', 'definitions', 'Expected formulas keyed by field path');
  const names = list(), recipes = /** @type {Record<string, Recipe>} */ (record());
  for (let i = 0; i < root.keys.length; i++) push(names, root.keys[i]);
  const byName = (a, b) => reader.compare(a, b, 'derived-definitions', 'definitions');
  sortBy(names, byName);
  for (let i = 0; i < names.length; i++) {
    const field = /** @type {string} */ (names[i]), path = `definitions.${field}`;
    if (!fieldPath(field)) refuse('derived-field', path, 'Expected a safe field path');
    const value = reader.at(root, field, 'derived-formula', path);
    const { op, args } = typeof value === 'string'
      ? { op: 'template', args: templateArgs(value, path) } : transformArgs(reader, value, path);
    const refs = list(), seen = record();
    for (let a = 0; a < args.length; a++) {
      const arg = args[a];
      if (arg === null || typeof arg !== 'object') continue;
      const ref = /** @type {{field: string}} */ (arg).field;
      if (!hasOwn(seen, ref)) { seen[ref] = true; push(refs, ref); }
    }
    put(recipes, field, { __proto__: null, op, refs, args });
  }
  return /** @type {Compiled} */ (/** @type {unknown} */ ({ __proto__: null, recipes, names }));
}

/** Iterative Tarjan traversal in dependency-first order. @param {Reader} reader @param {Compiled} compiled */
export function analyze(reader, { recipes, names }) {
  const seen = record(), active = list(), stack = list(), order = [], cycles = [];
  const byName = (a, b) => reader.compare(a, b, 'derived-definitions', 'definitions');
  let count = 0;
  const enter = (field) => {
    const node = { __proto__: null, field, index: count, low: count, refs: recipes[field].refs, next: 0, active: true };
    count++;
    put(seen, field, node);
    push(active, node);
    push(stack, node);
  };
  for (let i = 0; i < names.length; i++) {
    if (hasOwn(seen, names[i])) continue;
    enter(names[i]);
    while (stack.length > 0) {
      const node = /** @type {Node} */ (stack[stack.length - 1]);
      if (node.next < node.refs.length) {
        const ref = node.refs[node.next++];
        if (!hasOwn(recipes, ref)) continue;
        const dependency = hasOwn(seen, ref) ? /** @type {Node} */ (seen[ref]) : undefined;
        if (dependency === undefined) enter(ref);
        else if (dependency.active && dependency.index < node.low) node.low = dependency.index;
        continue;
      }
      stack.length -= 1;
      const parent = stack.length > 0 ? /** @type {Node} */ (stack[stack.length - 1]) : undefined;
      if (parent !== undefined && node.low < parent.low) parent.low = node.low;
      if (node.low !== node.index) continue;
      const members = list();
      let member, self = false;
      do {
        member = /** @type {Node} */ (active[active.length - 1]);
        active.length -= 1;
        member.active = false;
        push(members, member.field);
      } while (member !== node);
      for (let r = 0; r < node.refs.length; r++) if (node.refs[r] === node.field) self = true;
      if (members.length > 1 || self) {
        sortBy(members, byName);
        push(cycles, ordinary(members));
      } else push(order, node.field);
    }
  }
  sortBy(cycles, (a, b) => byName(a[0], b[0]));
  return { order: /** @type {string[]} */ (order), cycles: /** @type {string[][]} */ (cycles) };
}

/** @param {unknown} value @param {string} path */
export function asText(value, path) {
  if (!scalar(value)) refuse('derived-value', path, 'Expected a finite scalar for text');
  const text = value === null ? '' : StringCtor(value);
  if (text.length > TEXT_LIMIT) refuse('derived-length', path, TOO_LONG);
  return text;
}

/** Code points in `text`, a lone surrogate counting as one, as the string iterator yields them. @param {string} text */
function codePoints(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const c = apply(charCodeAt, text, [i]);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = apply(charCodeAt, text, [i + 1]);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

/** @param {Reader} reader @param {string} op @param {unknown[]} args @param {number} depth where the first input
 * was found in the doc @param {string} path @returns {Scalar} */
export function applyOp(reader, op, args, depth, path) {
  const first = args.length > 0 ? args[0] : undefined;
  switch (op) {
    case 'template':
    case 'concat': {
      let joined = '';
      for (let i = 0; i < args.length; i++) {
        const text = asText(args[i], path);
        if (joined.length + text.length > TEXT_LIMIT) refuse('derived-length', path, TOO_LONG);
        joined += text;
      }
      return joined;
    }
    case 'coalesce':
      for (let i = 0; i < args.length; i++)
        if (!scalar(args[i])) refuse('derived-value', path, 'Coalesce needs finite scalars');
      for (let i = 0; i < args.length; i++)
        if (args[i] !== null && args[i] !== '') return /** @type {Scalar} */ (args[i]);
      return null;
    case 'upper': return apply(toUpper, asText(first, path), []);
    case 'lower': return apply(toLower, asText(first, path), []);
    case 'trim': return apply(trim, asText(first, path), []);
    case 'count': {
      if (typeof first === 'string') return codePoints(first);
      const raw = reader.view(first, depth, 'derived-value', path);
      if (raw === undefined || !raw.list) refuse('derived-value', path, 'Count needs a string or a list');
      return raw.items.length;
    }
    case 'round':
      if (typeof first !== 'number' || !isFinite(first)) refuse('derived-value', path, 'Round needs a finite number');
      return round(first) || 0;
  }
}
