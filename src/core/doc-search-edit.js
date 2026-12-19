// The writes doc-search.js plans and applies: a value with one leaf replaced, a text with its spans replaced and a
// block tree with one block replaced. Each builds fresh records and lists from own data slots, with built-ins taken
// at load, so no prototype setter, iterator or species constructor runs.

import { put } from './doc-search-read.js';
import { add, cut, listed, own } from './doc-search-walk.js';

const REFLECT = globalThis.Reflect, apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const ArrayCtor = globalThis.Array;

/** @typedef {(string | number)[]} Path */
/** @typedef {{ start: number, end: number, match: string }} Span */
/** @typedef {Record<string, unknown>} Rec */
/** @typedef {(steps: number) => void} Spend */

/** `value` with `next` at `path` from `at`, as fresh records and lists; each slot copied costs a step.
 * @param {unknown} value @param {Path} path @param {number} at @param {string} next @param {Spend} spend
 * @returns {unknown} */
export function write(value, path, at, next, spend) {
  if (at >= path.length) return next;
  const key = path[at], child = write(own(value, key), path, at + 1, next, spend);
  spend(apply(ownKeys, undefined, [value]).length);
  if (listed(value)) {
    const source = /** @type {unknown[]} */ (value), list = construct(ArrayCtor, []);
    for (let i = 0; i < source.length; i++) add(list, own(source, i));
    put(list, key, child);
    return list;
  }
  return { .../** @type {object} */ (value), [key]: child };
}

/** @param {string} text @param {Span[]} spans @param {number} offset @param {string} replacement */
export function spliceHits(text, spans, offset, replacement) {
  let at = 0, out = '';
  for (let i = 0; i < spans.length; i++) {
    out += cut(text, at, spans[i].start - offset) + replacement;
    at = spans[i].end - offset;
  }
  return out + cut(text, at);
}

/** @param {{ spans: Span[] }} hit @param {string} replacement */
export function changes(hit, replacement) {
  for (let i = 0; i < hit.spans.length; i++) if (hit.spans[i].match !== replacement) return true;
  return false;
}

/** `tree` with `next` at `path` from `at`; each block copied costs a step. @param {unknown} tree
 * @param {number[]} path @param {number} at @param {Rec} next @param {Spend} spend @returns {Rec} */
export function replaceInTree(tree, path, at, next, spend) {
  const source = /** @type {unknown[]} */ (own(tree, 'blocks')), blocks = construct(ArrayCtor, []);
  spend(source.length);
  for (let i = 0; i < source.length; i++) add(blocks, own(source, i));
  const index = path[at];
  put(blocks, index, at + 1 < path.length ? replaceInTree(own(source, index), path, at + 1, next, spend) : next);
  return { .../** @type {object} */ (tree), blocks };
}

/** Every span of `groups`, in order. @param {{ hits: { spans: Span[] }[] }[]} groups @returns {Span[]} */
export function spansOf(groups) {
  /** @type {Span[]} */ const out = [];
  for (let g = 0; g < groups.length; g++) {
    const hits = groups[g].hits;
    for (let h = 0; h < hits.length; h++) for (let s = 0; s < hits[h].spans.length; s++) add(out, hits[h].spans[s]);
  }
  return out;
}
