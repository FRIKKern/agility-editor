// What a screen reader says when focus lands on a canvas block. Chrome builds the group's focus speech from its
// accessible name, then its role description, then its description: "<name>, <role>, <description>". The block's
// type has to come first, so it leads the name, ahead of the block's words cut to 48 graphemes; the role description
// is the plain word "block", so the type is said once: "Heading: Welcome, block, 1 of 4, selected". A block with no
// words is named by its canvas label alone ("Divider", "Image (decorative)"), and one of an unknown type by its words.
// An undo step names its block the same way, with the words in quotes: 'Edited Heading “Harbour notes”'.
// The block, doc and fields are read once, as own enumerable data, into null-prototype copies the naming rules get:
// no getter runs, a prototype supplies nothing, a hole, a cycle or a list that is not one refuses the block, and a
// proxy trap that throws or a revoked proxy is refused with a fresh TypeError, never its own. Neither name throws:
// a refused block is named by its own type alone, the one read for its copy. Every built-in used here is taken at
// load, so a page that replaces one later changes nothing.
import { canvasLabel } from './block-name.js';
import { olderName } from './older-names.js';
import { displayBlock } from './bound-display.js';
import { shortLabel, withoutStop } from './short-label.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, SavedMap = Map, SavedTypeError = TypeError;
const mapHas = Map.prototype.has, mapSet = Map.prototype.set, mapDelete = Map.prototype.delete;
const hasOwn = Object.hasOwn, trimText = String.prototype.trim, SavedWeakSet = WeakSet;
const weakAdd = WeakSet.prototype.add, weakHas = WeakSet.prototype.has;
const MAX_LENGTH = 2 ** 32 - 1, MAX_DEPTH = 64, MAX_NODES = 100000;

// Every saved built-in is called through the saved Reflect.apply, so no later Function.prototype change reaches it.
const keysOf = (/** @type {object} */ v) => apply(ownKeys, undefined, [v]);
const entryOf = (/** @type {object} */ v, /** @type {PropertyKey} */ k) => apply(describe, undefined, [v, k]);
const listy = (/** @type {unknown} */ v) => apply(isArray, undefined, [v]);
const safe = (/** @type {unknown} */ n) => apply(isSafeInteger, undefined, [n]);

/** Said in place of "group" for every canvas block; the type is in the name. */
export const BLOCK_ROLE = 'block';

/** `type` is the block's own type, read once before the walk: the walk takes it from here, never reads it again.
 * @typedef {{ open: Map<unknown, unknown>, nodes: number, type?: unknown }} Walk */

/** The refusals this module made, told apart from any error a proxy trap throws. */
const OURS = construct(SavedWeakSet, []);

/** A fresh TypeError from the constructor taken at load. @param {string} message @returns {TypeError} */
function refused(message) {
  const error = construct(SavedTypeError, [message]);
  apply(weakAdd, OURS, [error]);
  return error;
}

/** Whether entry describes enumerable data. @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && entry.enumerable === true
  && apply(hasOwn, undefined, [entry, 'value']);

/** Sets key on out past any setter on a prototype. @param {object} out @param {PropertyKey} key
 * @param {unknown} value */
function put(out, key, value) {
  apply(define, undefined, [out, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true })]);
}

/** An own enumerable data value, else undefined; a getter never runs. @param {object} from @param {PropertyKey} key */
function own(from, key) {
  const entry = entryOf(from, key);
  return isData(entry) ? /** @type {PropertyDescriptor} */ (entry).value : undefined;
}

/** A copy of value as own enumerable data: arrays stay arrays with no holes, objects get a null prototype.
 * Functions and symbols are left out. Throws on anything that is not data. @param {unknown} value
 * @param {Walk} walk @param {number} depth @returns {unknown} */
function copy(value, walk, depth) {
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_DEPTH || ++walk.nodes > MAX_NODES) throw refused('a block nests too deep or holds too much');
  if (apply(mapHas, walk.open, [value])) throw refused('a block holds itself');
  apply(mapSet, walk.open, [value, true]);
  const list = listy(value), keys = keysOf(value);
  /** @type {any} */ let out;
  if (list) {
    const length = entryOf(value, 'length')?.value;
    if (typeof length !== 'number' || !safe(length) || length < 0 || length > MAX_LENGTH) {
      throw refused('a list has no length');
    }
    // Every own key is `length` or an item below it: a key past the length a proxy reports is refused, not dropped.
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], n = typeof key === 'string' ? +key : -1;
      if (key === 'length') continue;
      if (!safe(n) || n < 0 || n >= length || '' + n !== key) throw refused('a list has a key that is not an item');
      count++;
    }
    if (count !== length || keys.length !== length + 1) throw refused('a list has a hole');
    out = [];
    for (let i = 0; i < length; i++) {
      const entry = entryOf(value, '' + i);
      if (!isData(entry)) throw refused('a list item is not data');
      put(out, i, copy(/** @type {PropertyDescriptor} */ (entry).value, walk, depth + 1));
    }
  } else {
    out = { __proto__: null };
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], given = depth === 0 && key === 'type' && apply(hasOwn, undefined, [walk, 'type']);
      const item = typeof key !== 'string' ? undefined : copy(given ? walk.type : own(value, key), walk, depth + 1);
      if (item !== undefined) put(out, key, item);
    }
  }
  apply(mapDelete, walk.open, [value]);
  return out;
}

/** The copy of a block, doc or fields, or a fresh TypeError for one that is not data. With `type` given, a top-level
 * `type` key takes that value and is not read again. @param {unknown} value @param {[unknown]} [type]
 * @returns {any} */
function read(value, type) {
  try {
    const walk = /** @type {Walk} */ ({ __proto__: null, open: construct(SavedMap, []), nodes: 0 });
    if (type) put(walk, 'type', type[0]);
    return copy(value, walk, 0);
  } catch (error) {
    throw refused(`a block is read as plain data: ${apply(weakHas, OURS, [error])
      ? entryOf(error, 'message')?.value : 'it cannot be read'}`);
  }
}

/** A copy of block that is an object, else a fresh TypeError. @param {unknown} block
 * @param {[unknown]} [type] its own type, read once already @returns {any} */
function blockOf(block, type) {
  const out = read(block, type);
  if (out === null || typeof out !== 'object' || listy(out)) throw refused('a block is an object');
  return out;
}

/** Whether value is an object and not a list. @param {unknown} value */
const isObject = (value) => value !== null && typeof value === 'object' && !listy(value);

/** block, with an image's `child` and `content` made empty null-prototype objects when they are not objects: the
 * image naming rule reads `alt` and `caption` off `{}` in their place, and so off Object.prototype.
 * @param {any} block @returns {any} */
function imageSlots(block) {
  if (block.type !== 'figure' && block.type !== 'image') return block;
  if (!isObject(block.child)) put(block, 'child', { __proto__: null });
  if (!isObject(block.content)) put(block, 'content', { __proto__: null });
  return block;
}

/** The type, then the words cut short, as `words` lays them out. @param {any} block
 * @param {(cut: string) => string} words @param {string} gap */
function typed(block, words, gap) {
  const label = canvasLabel(block, '');
  const text = typeof label === 'string' ? apply(trimText, label, []) : '';
  if (!text) return canvasLabel(block, olderName(block.type));
  const type = olderName(block.type), cut = words(shortLabel(text));
  return type === 'Block' ? cut : `${type}${gap}${cut}`;
}

/** A canvas block's accessible name: its type, then its words cut short. "Heading: Welcome",
 * "Paragraph: Shapes snap to the grid so every edge…", "Image: A triangle centered on a plain background.".
 * Never throws: the canvas names every cell it draws, so a block that is not plain data is named by its own
 * type alone ("Paragraph"), as stepName does.
 * @param {import('./types.js').Block} block a block as the canvas shows it */
export function blockSaid(block) {
  const type = typeOf(block);
  try {
    return typed(imageSlots(blockOf(block, [type])), (cut) => cut, ': ');
  } catch {
    return olderName(type);
  }
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** The block's own type, or undefined; never throws. Read once per name: the copy and the fallback both use it.
 * @param {unknown} block */
function typeOf(block) {
  try {
    return block !== null && typeof block === 'object' ? own(block, 'type') : undefined;
  } catch {
    return undefined;
  }
}

/** The block an undo step names, as the canvas shows it: 'Heading “Harbour notes”', 'Divider'. A name that
 * ends a sentence drops its full stop, as Proof's names do: 'Image “A triangle on a plain background”'.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function stepName(block, doc, fields) {
  const type = typeOf(block);
  try {
    // A bound block comes back as a fresh object over Object.prototype, so it is copied again before it is named.
    const shown = blockOf(displayBlock(blockOf(block, [type]), read(doc) ?? { __proto__: null }, read(fields)));
    return typed(imageSlots(shown), (cut) => `“${withoutStop(cut)}”`, ' ');
  } catch {
    return olderName(type);
  }
}
