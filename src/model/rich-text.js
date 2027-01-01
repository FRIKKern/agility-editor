// The plain words of a rich value: a string, inline runs, blocks of runs, or portable-doc text nodes. One reader for
// field display, paragraphs, callout and quote bodies, cards and list items. It reads own enumerable data properties
// only, so a getter, a prototype, a hole in a list or a proxy trap never supplies words; a list length is read once
// and must be 0 to 2^32 - 1; no prototype member a page can replace runs; a hostile proxy reads as no words instead
// of throwing. It returns plain text the surface escapes.
import { fieldPath } from './binding.js';
import { isList } from './own-data.js';
import { runValue } from './run-value.js';

// Taken once, so a page that replaces one cannot change which nodes count as ancestors.
const setHas = Set.prototype.has;
const setAdd = Set.prototype.add;
const setDelete = Set.prototype.delete;
// Every other built-in it calls, taken at load too, so replacing one later changes no words.
const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, create = Object.create;
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isSafeInteger = Number.isSafeInteger, SavedSet = Set;

// What `read` returns when a key holds no own data; distinct from an own `undefined`.
const NONE = Symbol('none');
// Stack entry kinds: a value, a list whose items are blocks, and the end of a node's subtree.
const NODE = 0, BLOCKS = 1, LEAVE = 2;

/** Puts `value` at `index` as data: no setter or read-only index on Array.prototype can intercept it.
 * @param {object} list @param {number} index @param {unknown} value */
function put(list, index, value) {
  const prop = apply(create, undefined, [null]);
  prop.value = value;
  prop.writable = true;
  prop.enumerable = true;
  prop.configurable = true;
  apply(define, undefined, [list, index, prop]);
}

/** The own data value at `key`, read once, or NONE: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} input @param {PropertyKey} key @param {boolean} [enumerable] @returns {any} */
function read(input, key, enumerable = true) {
  if (input === null || typeof input !== 'object') return NONE;
  try {
    const prop = apply(describe, undefined, [input, key]);
    if (prop === undefined || !apply(hasOwn, undefined, [prop, 'value'])) return NONE;
    return !enumerable || prop.enumerable === true ? prop.value : NONE;
  } catch {
    return NONE;
  }
}

/** The own enumerable data value at `key`, or undefined. @param {unknown} input @param {PropertyKey} key
 * @returns {any} */
function own(input, key) {
  const value = read(input, key);
  return value === NONE ? undefined : value;
}

/** A list's own length, read once: -2 for no list (a revoked proxy is none), -1 for a list whose length is not a
 * safe integer from 0 to 2^32 - 1 or cannot be read. @param {unknown} node @returns {number} */
function lengthOf(node) {
  if (!isList(node)) return -2;
  const length = read(node, 'length', false);
  return apply(isSafeInteger, undefined, [length]) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** A list's own index keys below `length`, ascending, so a sparse list is not walked hole by hole; none when a trap
 * throws. @param {object} list @param {number} length @returns {string[]} */
function indexesOf(list, length) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = apply(ownKeys, undefined, [list]);
  } catch {
    return [];
  }
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const index = +key;
    if (!apply(isSafeInteger, undefined, [index]) || index < 0 || index >= length || '' + index !== key) continue;
    let at = out.length;
    for (; at > 0 && +out[at - 1] > index; at -= 1) put(out, at, out[at - 1]);
    put(out, at, key);
  }
  return out;
}

/** The words a text node or inline code keeps in its own string `value`, else undefined. @param {object} node */
const textNodeValue = (node) => runValue(own(node, 'type'), own(node, 'value'));

/**
 * Blocks are separated by spaces. Inline runs retain their original spacing. A text node (`{ type: 'text', value }`,
 * as the goldens store a paragraph's words) and inline code read their string `value` when they have no other words
 * key.
 * @param {unknown} value
 */
export function richText(value) {
  return wordsOf(value, false);
}

/** Only action-like blocks support a rich label. Its inline text bindings have no live document here,
 * so a missing value contributes its text fallback or nothing, never the stored run or a URL.
 * @param {unknown} type @param {unknown} label */
export function labelWords(type, label) {
  if (typeof label === 'string') return label;
  if (type !== 'action' && type !== 'button' && type !== 'link') return '';
  return wordsOf(label, true);
}

/** Only code stored in pieces. An empty result keeps a second copy out of mail and Copy.
 * @param {unknown} block */
export function codePieces(block) {
  const pieces = own(block, 'text') ?? own(block, 'content');
  if (!isList(pieces)) return;
  if (own(block, 'code') != null || own(block, 'value') != null || withheld(block)) return '';
  return wordsOf(pieces, false, true);
}

/** @param {unknown} node */
const withheld = node => own(node, 'hidden') === true || own(node, 'visible') === false
  || own(node, 'binding') !== undefined;

/** @param {unknown} value @param {boolean} resolveBindings @param {boolean} [code] */
function wordsOf(value, resolveBindings, code = false) {
  // Three stacks of the same height, written with put and read by own index only. A blocks list carries the length
  // read when it was found, so that length is never read twice.
  /** @type {unknown[]} */ const nodes = [];
  /** @type {number[]} */ const kinds = [];
  /** @type {number[]} */ const lengths = [];
  let top = 0;
  const push = (/** @type {unknown} */ node, /** @type {number} */ kind, length = -2) => {
    put(nodes, top, node);
    put(kinds, top, kind);
    put(lengths, top, length);
    top += 1;
  };
  const ancestors = construct(SavedSet, []);
  let words = '';
  push(value, NODE);
  while (top > 0) {
    top -= 1;
    const node = nodes[top], kind = kinds[top], carried = lengths[top];
    if (typeof node === 'string') words += node;
    else if (kind === LEAVE) apply(setDelete, ancestors, [node]);
    else if (node !== null && typeof node === 'object' && !apply(setHas, ancestors, [node])) {
      apply(setAdd, ancestors, [node]);
      const length = kind === BLOCKS ? carried : lengthOf(node);
      push(node, LEAVE);
      if (length >= 0) {
        const keys = indexesOf(node, length);
        for (let i = keys.length - 1; i >= 0; i -= 1) {
          const item = read(node, keys[i]);
          if (item === NONE) continue;
          if (kind === BLOCKS) push(' ', NODE);
          push(item, NODE);
        }
      } else if (length === -2) {
        if (code) {
          if (withheld(node)) continue;
          const type = own(node, 'type');
          if (type === 'hardBreak' || type === 'hard_break' || type === 'break') {
            words += '\n';
            continue;
          }
          push(own(node, 'text') ?? own(node, 'content') ?? own(node, 'inline') ?? own(node, 'runs')
            ?? own(node, 'children') ?? runValue(type, own(node, 'value')), NODE);
          continue;
        }
        const binding = resolveBindings && own(node, 'binding');
        if (binding && fieldPath(own(binding, 'field'))) {
          const mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
          if ((mode === undefined || mode === 'text' || mode === 'rich') && typeof fallback === 'string') {
            words += fallback;
          }
          continue;
        }
        const children = own(node, 'blocks');
        const blocks = lengthOf(children);
        if (blocks !== -2) push(children, BLOCKS, blocks);
        else {
          push(own(node, 'heading') ?? own(node, 'text') ?? own(node, 'content') ?? own(node, 'inline')
            ?? own(node, 'runs') ?? own(node, 'children') ?? textNodeValue(node), NODE);
        }
      }
    }
  }
  return words;
}
