// Inline field values, samples, labels and occupied paths come from page code that may hand over a proxy, plant a
// getter or a prototype member, or replace a built-in. Every member used is taken once, at load, here or in
// field-infer-read.js, and called through the saved Reflect.apply; nothing given is spread, destructured or iterated.
import { acceptsFieldValue, fieldPath, isFieldType } from './binding.js';
import {
  define, dotted, joined, nothing, occupiedPaths, refuse, swapAll, UNSAFE_SEGMENT, unsafe, words,
} from './field-infer-read.js';
import { copyData } from './intent.js';
import { apply, cut, holds, matches, push, run, trimmed } from './locale-tag.js';
import { isList } from './own-data.js';

/** @typedef {import('./binding.js').FieldSchema['type']} FieldType */
/** @typedef {'web' | 'email' | 'tui'} TierOneSurface */

const construct = Reflect.construct, describe = Reflect.getOwnPropertyDescriptor, keysOf = Object.keys;
const isFinite = Number.isFinite, SavedSet = Set, SavedString = String, SavedNumber = Number;
// The embed packager loads the bundle in a sandbox with no URL; there, a web URL throws as a missing URL does.
const SavedURL = typeof URL === 'function' ? URL : undefined, SavedReferenceError = ReferenceError;
const missing = () => { throw new SavedReferenceError('URL is not defined'); };
const parseUrl = SavedURL ? SavedURL.parse : missing, userOf = SavedURL ? describe(SavedURL.prototype, 'username').get
  : missing;
const passwordOf = SavedURL ? describe(SavedURL.prototype, 'password').get : missing;
const normalize = String.prototype.normalize, DEPTH = 64;
const lower = String.prototype.toLowerCase, upper = String.prototype.toUpperCase, indexOf = String.prototype.indexOf;
const setAdd = Set.prototype.add;

const SURFACES = new Set(['web', 'email', 'tui']);
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const NONFINITE = /^[+-]?(?:infinity|nan)$/i;
const BOOLEAN = /^(?:true|false)$/i;
const WEB_URL = /^https?:\/\/[^/?#]/i;
const URL_SAMPLE =
  /^(?:[a-z][a-z\d+.-]*:\/\/|(?:https?|mailto|tel|javascript|vbscript|data|file|blob):|[/?#]|\.\.?\/)/i;
const CONTACT_URL = /^(?:mailto|tel):/i;
const IMAGE_PATH = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i;
const CONTROLS = /[\x00-\x1f\x7f-\x9f]/;
const TEXT_CONTROLS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const UNSAFE_URL = /[\s\\<>"`]|%(?:0[\da-f]|1[\da-f]|7f)/i, MEDIA_REFUSED = /^[?#]|^[^/?#]*:/;
const BARE_CONTACT = /^(?:https?:|(?:mailto|tel):(?:[?#:]|$))/i, SPACE = /\s/, QUERY = /[?#]/, DIGIT = /^\d/;
const DOC_PREFIX = /^doc\s*\./i, BREAKS = /[\t\r\n]/g;
const LABEL_TYPES = /** @type {const} */ ([
  [/\b(?:portable doc|rich text)$/, 'portableDoc'],
  [/\b(?:image|photo|picture|thumbnail|avatar|logo)$/, 'image'],
  [/\b(?:url|link|href|website)$/, 'url'],
  [/\b(?:number|count|quantity|price|amount|total|score)$/, 'number'],
  [/^(?:is|has) |\b(?:boolean|enabled|visible|published|toggle)$/, 'boolean'],
  [/\bstring$/, 'string'],
]);

/** @param {unknown} value @returns {string} */
function plainText(value) {
  if (typeof value !== 'string' || matches(TEXT_CONTROLS, value)) refuse('field-value', 'expected plain text');
  return value;
}

/** @param {unknown} value @param {boolean} media @returns {string} */
function urlValue(value, media) {
  if (typeof value !== 'string' || matches(CONTROLS, value)) refuse('field-url', 'expected a safe URL');
  const url = trimmed(value);
  if (!url || cut(url, 0, 2) === '//' || matches(UNSAFE_URL, url)) refuse('field-url', 'expected a safe URL');
  if (matches(WEB_URL, url)) {
    const parsed = apply(parseUrl, SavedURL, [url]);
    if (parsed && !apply(userOf, parsed, []) && !apply(passwordOf, parsed, [])) return url;
  } else if (media ? !matches(MEDIA_REFUSED, url) : acceptsFieldValue('url', url) && !matches(BARE_CONTACT, url)) {
    return url;
  }
  return refuse('field-url', 'expected a safe URL');
}

/** @param {unknown} value @returns {number} */
function numberValue(value) {
  const input = typeof value === 'string' ? trimmed(plainText(value)) : value;
  const number = typeof input === 'string' && matches(DECIMAL, input) ? SavedNumber(input) : input;
  if (typeof number !== 'number' || !apply(isFinite, undefined, [number])) {
    refuse('field-value', 'expected a finite decimal');
  }
  return number === 0 ? 0 : number;
}

/** Checks a detached copy, which holds own data only, to DEPTH levels. @param {unknown} value @param {number} depth */
function checkData(value, depth) {
  if (typeof value === 'string') plainText(value);
  if (value === null || typeof value !== 'object') return;
  if (depth >= DEPTH) refuse('field-value', `expected JSON data at most ${DEPTH} levels deep`);
  const keys = apply(keysOf, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], child = value[key];
    if (unsafe([key])) refuse('field-name', 'unsafe field name');
    if (key === 'href' || key === 'src') define(value, key, urlValue(child, key === 'src'));
    else checkData(child, depth + 1);
  }
}

/** A detached copy; what a trap, a revoked proxy or a full stack throws is never passed on, only a fresh refusal
 * made here, where the stack is short. @param {'image' | 'portableDoc'} type @param {unknown} value */
function structuredValue(type, value) {
  let reason = 'expected readable JSON data', copy;
  try {
    copy = copyData(value, 'value', (_path, message) => {
      reason = message;
      return refuse('field-value', message);
    });
  } catch {
    refuse('field-value', reason);
  }
  if (!acceptsFieldValue(type, copy)) refuse('field-value', 'expected an image or a document with blocks');
  checkData(copy, 0);
  return copy;
}

/**
 * Coerce an inline value into canonical field data, or throw a TypeError with a stable code.
 * The same safety rules apply to Web, Email and TUI. Text stays literal and structured values are detached.
 * @param {FieldType} type @param {unknown} value @param {TierOneSurface} [surface]
 * @returns {unknown}
 */
export function coerceFieldValue(type, value, surface = 'web') {
  if (!holds(SURFACES, surface)) refuse('field-surface', 'expected a Tier-1 surface');
  if (!isFieldType(type)) refuse('field-type', 'unsupported field type');
  switch (type) {
    case 'string':
    case 'text':
      if (typeof value === 'boolean' || apply(isFinite, undefined, [value])) return SavedString(value);
      return plainText(value);
    case 'number': return numberValue(value);
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const text = typeof value === 'string' ? trimmed(plainText(value)) : '';
      if (matches(BOOLEAN, text)) return apply(lower, text, []) === 'true';
      return refuse('field-value', 'expected true or false');
    }
    case 'url': return urlValue(value, false);
    case 'image': return typeof value === 'string' ? urlValue(value, true) : structuredValue(type, value);
    case 'portableDoc':
      if (typeof value === 'string') return { blocks: [{ type: 'text', text: plainText(value) }] };
      return structuredValue(type, value);
  }
}

/**
 * Prefer a concrete sample. Label hints apply to empty samples and distinguish image sources from links.
 * @param {unknown} [sample] @param {string} [label] @returns {FieldType}
 */
export function inferFieldType(sample, label = '') {
  const labelWords = joined(words(plainText(label)), ' ');
  /** @type {FieldType | undefined} */ let hint;
  for (let i = 0; i < LABEL_TYPES.length && !hint; i++) {
    if (matches(LABEL_TYPES[i][0], labelWords)) hint = LABEL_TYPES[i][1];
  }
  /** @type {FieldType} */ let type;
  if (sample == null) return hint ?? 'text';
  if (typeof sample === 'boolean') type = 'boolean';
  else if (typeof sample === 'number') type = 'number';
  else if (typeof sample === 'string') {
    const value = trimmed(plainText(sample));
    if (!value) return hint ?? 'text';
    const urlLike = matches(URL_SAMPLE, swapAll(value, BREAKS, nothing));
    const query = run(QUERY, value);
    const imagePath = !matches(SPACE, value) && matches(IMAGE_PATH, query ? cut(value, 0, query.index) : value);
    if (matches(BOOLEAN, value)) type = 'boolean';
    else if (matches(DECIMAL, value) || matches(NONFINITE, value)) type = 'number';
    else if (matches(CONTACT_URL, value)) type = 'url';
    else if (imagePath || (urlLike && hint === 'image')) type = 'image';
    else if (urlLike) type = 'url';
    else type = 'text';
  } else if (acceptsFieldValue('portableDoc', sample)) type = 'portableDoc';
  else if (typeof sample === 'object' && !isList(sample) && acceptsFieldValue('image', sample)) type = 'image';
  else return refuse('field-value', 'unsupported inline sample');
  coerceFieldValue(type, sample);
  return type;
}

/** @param {string} segment */
function camelSegment(segment) {
  const raw = apply(normalize, trimmed(segment), ['NFKC']);
  const list = words(raw), first = list.length ? list[0] : 'field';
  let key = matches(DIGIT, first) ? `field${first}` : first;
  for (let i = 1; i < list.length; i++) key += apply(upper, cut(list[i], 0, 1), []) + cut(list[i], 1);
  if (matches(UNSAFE_SEGMENT, raw) || matches(UNSAFE_SEGMENT, key)) refuse('field-name', 'unsafe field name');
  return key;
}

/**
 * Generate a doc-prefixed camelCase path. Occupied paths may be qualified or relative to doc.
 * Add the first available numeric suffix starting at 2 to a conflicting segment. Sibling paths can share a parent.
 * @param {string} label @param {Iterable<string>} [occupied] an array or a Set; any other iterable is refused
 */
export function generateFieldKey(label, occupied = []) {
  if (typeof label !== 'string' || matches(TEXT_CONTROLS, label)) refuse('field-name', 'expected a field label');
  const text = trimmed(label), prefix = run(DOC_PREFIX, text);
  const parts = dotted(prefix ? cut(text, prefix[0].length) : text);
  let empty = false;
  for (let i = 0; i < parts.length; i++) empty = empty || !trimmed(parts[i]);
  if (apply(indexOf, label, ['.']) >= 0 && empty) refuse('field-name', 'empty field path segment');
  if (typeof occupied === 'string') refuse('field-name', 'expected a collection of occupied field paths');
  const paths = occupiedPaths(occupied), leaves = construct(SavedSet, []), branches = construct(SavedSet, []);
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i], found = fieldPath(path);
    if (!found || unsafe(found)) refuse('field-name', 'unsafe occupied field path');
    /** @type {string[]} */ const segments = [];
    if (cut(/** @type {string} */ (path), 0, 4) !== 'doc.') push(segments, 'doc');
    for (let j = 0; j < found.length; j++) push(segments, found[j]);
    apply(setAdd, leaves, [joined(segments, '.')]);
    for (let end = 2; end < segments.length; end++) apply(setAdd, branches, [joined(segments, '.', end)]);
  }
  let parent = 'doc';
  for (let index = 0; index < parts.length; index++) {
    const base = `${parent}.${camelSegment(parts[index])}`;
    const leaf = index === parts.length - 1;
    const blocked = (/** @type {string} */ candidate) =>
      holds(leaves, candidate) || (leaf && holds(branches, candidate));
    parent = base;
    for (let suffix = 2; blocked(parent); suffix++) parent = `${base}${suffix}`;
  }
  return parent;
}
