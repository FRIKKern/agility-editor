// Clipboard JSON text in and out, beside page code that may replace a JSON, RegExp, Array or Reflect member: each is
// taken here, at load, and called through the saved Reflect.apply. A primitive is written by the saved stringify,
// which looks up no toJSON on it; objects and lists are written here, so no prototype lends a toJSON either.
import { has, invalid, own, put } from './clipboard-read.js';

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const parseText = JSON.parse, stringify = JSON.stringify, exec = RegExp.prototype.exec;
// JSON.parse checks syntax first; these are its member names, strings and braces, in order.
const TOKENS = /("(?:[^"\\]|\\.)*")\s*:|"(?:[^"\\]|\\.)*"|[{}]/gs;

/** JSON text parsed by the JSON.parse saved at load. @param {string} text @returns {unknown} */
export function parseJson(text) {
  try {
    return apply(parseText, undefined, [text]);
  } catch {
    return invalid('malformed JSON');
  }
}

/** Refuses an object that names a member twice, each member name read back by the saved parse, so an escaped
 * duplicate cannot be shadowed. @param {string} text */
export function rejectDuplicateKeys(text) {
  /** @type {Record<string, true>[]} */ const objects = [];
  let top = 0;
  TOKENS.lastIndex = 0;
  for (let match = apply(exec, TOKENS, [text]); match !== null; match = apply(exec, TOKENS, [text])) {
    if (match[0] === '{') put(objects, top++, { __proto__: null });
    else if (match[0] === '}') top--;
    else if (match[1] !== undefined && top > 0) {
      const key = /** @type {string} */ (parseJson(match[1])), keys = objects[top - 1];
      if (has(keys, key)) invalid('duplicate JSON key');
      put(keys, key, true);
    }
  }
}

/** JSON text for a copy built here, keys in its own order. @param {unknown} value @returns {string} */
export function serialize(value) {
  if (value === null || typeof value !== 'object') return apply(stringify, undefined, [value]);
  let out = '';
  if (apply(isArray, undefined, [value])) {
    const list = /** @type {unknown[]} */ (value);
    for (let i = 0; i < list.length; i++) out += `${i ? ',' : ''}${serialize(list[i])}`;
    return `[${out}]`;
  }
  const keys = /** @type {string[]} */ (apply(ownKeys, undefined, [value]));
  for (let i = 0; i < keys.length; i++) {
    const item = serialize(own(/** @type {object} */ (value), keys[i]));
    out += `${i ? ',' : ''}${apply(stringify, undefined, [keys[i]])}:${item}`;
  }
  return `{${out}}`;
}
