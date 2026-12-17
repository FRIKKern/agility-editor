// A heading's link target: the name an Action's `#name` reaches on every surface. The author sets it in the
// inspector, so rewording a heading never breaks a link to it. /live draws it as the heading's id, Email as its
// row's id. A name two headings share, or the page's own, marks no heading.
// Blocks, lists and anchors are read as own enumerable data, each field once per call: no getter, prototype or trap
// supplies a name, words or a link, a hole is no block, a hostile proxy is no data, and no replaceable built-in runs.
import { actionWords, headingWords } from './block-words.js';
import { boundField } from './bound-display.js';
import { shortLabel } from './short-label.js';

/** @typedef {import('./types.js').Block} Block */
/** @typedef {{ id: string, slug: string, words: string }} Target */
/** @typedef {Map<object, Map<PropertyKey, unknown>>} Reads */

// Taken once, so a page that replaces one cannot change a heading's name or which link is dead.
const getOwn = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, define = Object.defineProperty;
const isArray = Array.isArray, apply = Reflect.apply, exec = RegExp.prototype.exec;
const charCodeAt = String.prototype.charCodeAt, sliceText = String.prototype.slice, trimText = String.prototype.trim;
const normalizeText = String.prototype.normalize, lowerText = String.prototype.toLowerCase;
const decodeText = decodeURIComponent, toText = String, safeInteger = Number.isSafeInteger;
const SavedMap = Map, SavedSet = Set;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const setHas = Set.prototype.has, setAdd = Set.prototype.add;

const SHAPE = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;
const WORD = /^[\p{L}\p{N}]$/u;
const MARK = /^\p{M}$/u;
const LINKS = new SavedSet(['action', 'link', 'button']);
export const ANCHOR_MAX = 64;
export const ANCHOR_SHAPE_ERROR = 'Use letters, numbers, - and _ only, starting with a letter or number.';
export const ANCHOR_LONG_ERROR = `Keep the link target to ${ANCHOR_MAX} characters.`;

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');

/** A primitive as text; an object is null, so its own toString never runs. @param {unknown} value */
const plainText = (value) => isObject(value) ? null : toText(value);

/** Puts `value` last in `list` as data: no Array.prototype setter runs. @param {unknown[]} list @param {unknown} value
 */
function put(list, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  define(list, list.length, /** @type {PropertyDescriptor} */ (entry));
}

/** The own enumerable data value at `key`, or undefined: no getter, prototype or throwing trap supplies one.
 * @param {object} value @param {PropertyKey} key @returns {unknown} */
function own(value, key) {
  try {
    const prop = getOwn(value, key);
    return prop !== undefined && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
  } catch {
    return undefined;
  }
}

/** `own(value, key)`, read once per call: a later read of the same object and key answers from `reads`.
 * @param {Reads} reads @param {unknown} value @param {PropertyKey} key @returns {any} */
function field(reads, value, key) {
  if (!isObject(value)) return undefined;
  let fields = apply(mapGet, reads, [value]);
  if (!fields) apply(mapSet, reads, [value, fields = new SavedMap()]);
  if (!apply(mapHas, fields, [key])) apply(mapSet, fields, [key, own(value, key)]);
  return apply(mapGet, fields, [key]);
}

/** The objects in a block list, in index order: a hole, an accessor and Array.prototype give none, and a list whose
 * length is not one or that a trap makes unreadable has none. @param {unknown} list @returns {object[]} */
function blocksOf(list) {
  /** @type {object[]} */ const out = [];
  let length;
  try {
    if (!isArray(list)) return out;
    const prop = getOwn(list, 'length');
    length = prop !== undefined && hasOwn(prop, 'value') ? prop.value : -1;
  } catch {
    return out;
  }
  if (typeof length !== 'number' || !safeInteger(length) || length < 0 || length > 0xffffffff) return out;
  for (let i = 0; i < length; i += 1) {
    const block = own(list, i);
    if (isObject(block)) put(out, block);
  }
  return out;
}

/** The code point of `text` at `at`, one or two units. @param {string} text @param {number} at */
function pointAt(text, at) {
  const unit = apply(charCodeAt, text, [at]);
  if (unit >= 0xd800 && unit <= 0xdbff && at + 1 < text.length) {
    const next = apply(charCodeAt, text, [at + 1]);
    if (next >= 0xdc00 && next <= 0xdfff) return apply(sliceText, text, [at, at + 2]);
  }
  return apply(sliceText, text, [at, at + 1]);
}

/** @param {Reads} reads @param {unknown} block @returns {string} */
function slugOf(reads, block) {
  const anchor = field(reads, block, 'anchor');
  const slug = anchor !== null && typeof anchor === 'object' ? field(reads, anchor, 'slug') : anchor;
  return typeof slug === 'string' ? slug : '';
}

/** A block's id as text; one that is an object is ''. @param {Reads} reads @param {unknown} block */
const idOf = (reads, block) => plainText(field(reads, block, 'id')) ?? '';

/** The saved name, `anchor` or `anchor.slug`. @param {unknown} block @returns {string} */
export function anchorOf(block) {
  return slugOf(new SavedMap(), block);
}

/** What is wrong with a name's shape, or ''. An empty name means no link target. @param {unknown} value */
export function anchorShapeIssue(value) {
  if (!value) return '';
  if (typeof value !== 'string') return ANCHOR_SHAPE_ERROR;
  let count = 0;
  for (let at = 0; at < value.length; count += 1) at += pointAt(value, at).length;
  if (count > ANCHOR_MAX) return ANCHOR_LONG_ERROR;
  return matches(SHAPE, value) ? '' : ANCHOR_SHAPE_ERROR;
}

/** @param {Reads} reads @param {readonly object[]} blocks @returns {Target[]} */
function targetsOf(reads, blocks) {
  /** @type {Target[]} */ const out = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (field(reads, block, 'type') !== 'heading') continue;
    const slug = slugOf(reads, block);
    if (!slug || anchorShapeIssue(slug)) continue;
    const words = headingWords({ __proto__: null, heading: field(reads, block, 'heading'),
      text: field(reads, block, 'text'), content: field(reads, block, 'content') });
    const named = typeof words === 'string' && apply(trimText, words, []) ? words : slug;
    put(out, { id: idOf(reads, block), slug, words: shortLabel(named) });
  }
  return out;
}

/** The headings with a well-shaped name, in page order. @param {readonly Block[]} blocks @returns {Target[]} */
export function headingTargets(blocks) {
  return targetsOf(new SavedMap(), blocksOf(blocks));
}

/** @param {readonly Target[]} targets @param {unknown} sectionId @returns {Set<string>} */
function namesOf(targets, sectionId) {
  const counts = new SavedMap();
  /** @type {string[]} */ const order = [];
  for (let i = 0; i < targets.length; i += 1) {
    const slug = targets[i].slug;
    const count = apply(mapGet, counts, [slug]);
    if (count === undefined) put(order, slug);
    apply(mapSet, counts, [slug, (count ?? 0) + 1]);
  }
  /** @type {Set<string>} */ const names = new SavedSet();
  for (let i = 0; i < order.length; i += 1) {
    if (apply(mapGet, counts, [order[i]]) === 1 && order[i] !== sectionId) apply(setAdd, names, [order[i]]);
  }
  return names;
}

/** The names that mark exactly one heading and are not the page's own.
 * @param {readonly Block[]} blocks @param {unknown} [sectionId] */
export function uniqueAnchors(blocks, sectionId) {
  return namesOf(headingTargets(blocks), sectionId);
}

/** @param {unknown} value @param {readonly Target[]} targets @param {unknown} sectionId @param {unknown} id */
function issueOf(value, targets, sectionId, id) {
  const shape = anchorShapeIssue(value);
  if (shape || !value) return shape;
  if (value === sectionId) return `The page itself is #${value}. Pick another link target.`;
  for (let i = 0; i < targets.length; i += 1) {
    const other = targets[i];
    if (other.slug === value && other.id !== id) {
      return `Heading “${other.words}” already uses #${value}. Pick another link target.`;
    }
  }
  return '';
}

/** Why a heading cannot take this name, or ''.
 * @param {string} value @param {readonly Block[]} blocks @param {unknown} sectionId @param {unknown} id */
export function anchorIssue(value, blocks, sectionId, id) {
  const shape = anchorShapeIssue(value);
  return shape || !value ? shape : issueOf(value, headingTargets(blocks), sectionId, id);
}

/** The heading words folded to a name: no marks, lower case, letter and number runs joined by one `-`.
 * @param {string} words */
function slugBase(words) {
  const folded = apply(normalizeText, words, ['NFKD']);
  let bare = '';
  for (let at = 0; at < folded.length;) {
    const point = pointAt(folded, at);
    at += point.length;
    if (!matches(MARK, point)) bare += point;
  }
  const lower = apply(lowerText, bare, []);
  let base = '', gap = false;
  for (let at = 0; at < lower.length;) {
    const point = pointAt(lower, at);
    at += point.length;
    if (!matches(WORD, point)) gap = true;
    else {
      if (gap && base) base += '-';
      gap = false;
      base += point;
    }
  }
  base = apply(sliceText, base, [0, ANCHOR_MAX - 3]);
  return base && base[base.length - 1] === '-' ? apply(sliceText, base, [0, base.length - 1]) : base;
}

/** A name from the heading's words that no other heading uses: "Specifications" → "specifications".
 * @param {string} words @param {readonly Block[]} blocks @param {unknown} sectionId @param {unknown} id */
export function suggestAnchor(words, blocks, sectionId, id) {
  if (typeof words !== 'string') return '';
  const base = slugBase(words);
  if (!base) return '';
  const targets = headingTargets(blocks);
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!issueOf(slug, targets, sectionId, id)) return slug;
  }
  return '';
}

/** @param {string} fragment */
function decoded(fragment) {
  try { return decodeText(fragment); } catch { return fragment; }
}

/**
 * Each unbound link whose `#name` marks no heading on the page: not `#`, not the page's own name. Pass the blocks
 * readers see. @param {readonly Block[]} blocks @param {unknown} [sectionId]
 * @returns {{ blockId: string, href: string, label: string, message: string }[]}
 */
export function deadAnchorLinks(blocks, sectionId) {
  const reads = new SavedMap();
  const list = blocksOf(blocks);
  const names = namesOf(targetsOf(reads, list), sectionId);
  const page = plainText(sectionId);
  /** @type {{ blockId: string, href: string, label: string, message: string }[]} */ const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const block = list[i];
    if (!apply(setHas, LINKS, [field(reads, block, 'type')])) continue;
    const href = field(reads, block, 'href');
    if (boundField({ __proto__: null, binding: field(reads, block, 'binding') }) || typeof href !== 'string') continue;
    if (!href || href[0] !== '#' || href === '#' || (page !== null && href === `#${page}`)) continue;
    const name = apply(sliceText, href, [1]);
    if (apply(setHas, names, [name]) || apply(setHas, names, [decoded(name)])) continue;
    const text = field(reads, block, 'text');
    const words = actionWords({ __proto__: null, text, label: field(reads, block, 'label') });
    const label = shortLabel((words ? plainText(words) : null) || 'Link');
    const message = `“${label}” links to ${href}, but no heading on this page has that link target.`;
    put(out, { blockId: idOf(reads, block), href, label, message });
  }
  return out;
}
