import { acceptsFieldValue, fieldPath, isFieldType, isRecord } from './binding.js';
import { copyData } from './intent.js';

/** @typedef {import('./binding.js').FieldSchema['type']} FieldType */
/** @typedef {'web' | 'email' | 'tui'} TierOneSurface */

const SURFACES = new Set(['web', 'email', 'tui']);
const UNSAFE_SEGMENT = /^(?:__proto__|constructor|prototype)$/i;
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
const LABEL_TYPES = /** @type {const} */ ([
  [/\b(?:portable doc|rich text)$/, 'portableDoc'],
  [/\b(?:image|photo|picture|thumbnail|avatar|logo)$/, 'image'],
  [/\b(?:url|link|href|website)$/, 'url'],
  [/\b(?:number|count|quantity|price|amount|total|score)$/, 'number'],
  [/^(?:is|has) |\b(?:boolean|enabled|visible|published|toggle)$/, 'boolean'],
  [/\bstring$/, 'string'],
]);

/** @param {string} code @param {string} message @returns {never} */
function refuse(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

/** @param {string} label */
function words(label) {
  return label.normalize('NFKD').replace(/\p{Mark}/gu, '')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** @param {unknown} value @returns {string} */
function plainText(value) {
  if (typeof value !== 'string' || TEXT_CONTROLS.test(value)) refuse('field-value', 'expected plain text');
  return value;
}

/** @param {unknown} value @param {boolean} media @returns {string} */
function urlValue(value, media) {
  if (typeof value !== 'string' || CONTROLS.test(value)) refuse('field-url', 'expected a safe URL');
  const url = value.trim();
  if (!url || url.startsWith('//') || /[\s\\<>"`]|%(?:0[\da-f]|1[\da-f]|7f)/i.test(url))
    refuse('field-url', 'expected a safe URL');
  if (WEB_URL.test(url)) {
    const parsed = URL.parse(url);
    if (parsed && !parsed.username && !parsed.password) return url;
  } else if (media ? !/^[?#]|^[^/?#]*:/.test(url)
    : acceptsFieldValue('url', url) && !/^(?:https?:|(?:mailto|tel):(?:[?#:]|$))/i.test(url)) {
    return url;
  }
  return refuse('field-url', 'expected a safe URL');
}

/** @param {unknown} value @returns {number} */
function numberValue(value) {
  const input = typeof value === 'string' ? plainText(value).trim() : value;
  const number = typeof input === 'string' && DECIMAL.test(input) ? Number(input) : input;
  if (typeof number !== 'number' || !Number.isFinite(number)) refuse('field-value', 'expected a finite decimal');
  return number === 0 ? 0 : number;
}

/** @param {unknown} value */
function checkData(value) {
  if (typeof value === 'string') plainText(value);
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key.split('.').some((part) => UNSAFE_SEGMENT.test(part))) refuse('field-name', 'unsafe field name');
    if (key === 'href' || key === 'src') value[key] = urlValue(child, key === 'src');
    else checkData(child);
  }
}

/** @param {'image' | 'portableDoc'} type @param {unknown} value */
function structuredValue(type, value) {
  const copy = copyData(value, 'value', (_path, message) => refuse('field-value', message));
  if (!acceptsFieldValue(type, copy)) refuse('field-value', 'expected an image or a document with blocks');
  checkData(copy);
  return copy;
}

/**
 * Coerce an inline value into canonical field data, or throw a TypeError with a stable code.
 * The same safety rules apply to Web, Email and TUI. Text stays literal and structured values are detached.
 * @param {FieldType} type @param {unknown} value @param {TierOneSurface} [surface]
 * @returns {unknown}
 */
export function coerceFieldValue(type, value, surface = 'web') {
  if (!SURFACES.has(surface)) refuse('field-surface', 'expected a Tier-1 surface');
  if (!isFieldType(type)) refuse('field-type', 'unsupported field type');
  switch (type) {
    case 'string':
    case 'text':
      if (typeof value === 'boolean' || Number.isFinite(value)) return String(value);
      return plainText(value);
    case 'number': return numberValue(value);
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const text = typeof value === 'string' ? plainText(value).trim() : '';
      if (BOOLEAN.test(text)) return text.toLowerCase() === 'true';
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
  const labelWords = words(plainText(label)).join(' ');
  const hint = LABEL_TYPES.find(([pattern]) => pattern.test(labelWords))?.[1];
  /** @type {FieldType} */ let type;
  if (sample == null) return hint ?? 'text';
  if (typeof sample === 'boolean') type = 'boolean';
  else if (typeof sample === 'number') type = 'number';
  else if (typeof sample === 'string') {
    const value = plainText(sample).trim();
    if (!value) return hint ?? 'text';
    const urlLike = URL_SAMPLE.test(value.replace(/[\t\r\n]/g, ''));
    const imagePath = !/\s/.test(value) && IMAGE_PATH.test(value.split(/[?#]/, 1)[0]);
    if (BOOLEAN.test(value)) type = 'boolean';
    else if (DECIMAL.test(value) || NONFINITE.test(value)) type = 'number';
    else if (CONTACT_URL.test(value)) type = 'url';
    else if (imagePath || (urlLike && hint === 'image')) type = 'image';
    else if (urlLike) type = 'url';
    else type = 'text';
  } else if (acceptsFieldValue('portableDoc', sample)) type = 'portableDoc';
  else if (isRecord(sample) && acceptsFieldValue('image', sample)) type = 'image';
  else return refuse('field-value', 'unsupported inline sample');
  coerceFieldValue(type, sample);
  return type;
}

/** @param {string} segment */
function camelSegment(segment) {
  const raw = segment.trim().normalize('NFKC');
  const [first = 'field', ...rest] = words(raw);
  const capitalize = (word) => word[0].toUpperCase() + word.slice(1);
  const key = (/^\d/.test(first) ? `field${first}` : first) + rest.map(capitalize).join('');
  if (UNSAFE_SEGMENT.test(raw) || UNSAFE_SEGMENT.test(key)) refuse('field-name', 'unsafe field name');
  return key;
}

/**
 * Generate a doc-prefixed camelCase path. Occupied paths may be qualified or relative to doc.
 * Add the first available numeric suffix starting at 2 to a conflicting segment. Sibling paths can share a parent.
 * @param {string} label @param {Iterable<string>} [occupied]
 */
export function generateFieldKey(label, occupied = []) {
  if (typeof label !== 'string' || TEXT_CONTROLS.test(label)) refuse('field-name', 'expected a field label');
  const parts = label.trim().replace(/^doc\s*\./i, '').split('.');
  if (label.includes('.') && parts.some((part) => !part.trim())) refuse('field-name', 'empty field path segment');
  if (typeof occupied === 'string') refuse('field-name', 'expected a collection of occupied field paths');
  const leaves = new Set();
  const branches = new Set();
  for (const path of occupied) {
    const segments = fieldPath(path);
    if (!segments || segments.some((part) => UNSAFE_SEGMENT.test(part)))
      refuse('field-name', 'unsafe occupied field path');
    if (!path.startsWith('doc.')) segments.unshift('doc');
    leaves.add(segments.join('.'));
    for (let end = 2; end < segments.length; end++) branches.add(segments.slice(0, end).join('.'));
  }
  let parent = 'doc';
  for (const [index, part] of parts.entries()) {
    const base = `${parent}.${camelSegment(part)}`;
    const leaf = index === parts.length - 1;
    const blocked = (candidate) => leaves.has(candidate) || (leaf && branches.has(candidate));
    parent = base;
    for (let suffix = 2; blocked(parent); suffix++) parent = `${base}${suffix}`;
  }
  return parent;
}
