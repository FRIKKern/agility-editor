// Headers, inbox copy and text/plain. Document and options are first copied as own JSON data, records without a
// prototype; a proxy's throwing trap is refused as mail-data. Built-ins are taken at load; helpers bring their own.
import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { budget, preheaderHtml, spacer } from './mail-inbox-copy.js';
import { isMailbox } from './mail-address.js';
import { boundValue, CONTROL, plainText } from './mail-plain-text.js';
import { listed, names } from '../model/plain-tools.js';
import { readableValues } from '../model/readable-values.js';
import { readerParts } from '../model/reader-parts.js';
import { readerShown } from '../model/reader-shown.js';
import { OpRefused } from './place.js';

const { apply, construct, defineProperty: define, getOwnPropertyDescriptor: describe, getPrototypeOf, ownKeys } =
  Reflect;
const { hasOwn, prototype: ObjectPrototype } = Object, { isArray, prototype: ArrayPrototype } = Array;
const { isFinite, isSafeInteger } = Number, { exec } = RegExp.prototype, { slice, indexOf, trim } = String.prototype;
const { sort } = ArrayPrototype, SavedSet = Set, { add: setAdd, has: setHas, delete: setDelete } = Set.prototype;
const SavedURL = URL, decode = decodeURIComponent, CONTROLS = construct(RegExp, [CONTROL]);
const part = (name) => describe(SavedURL.prototype, name).get;
const PROTOCOL = part('protocol'), USER = part('username'), PASSWORD = part('password'), PATH = part('pathname');

/** A `{{ doc.fields.path }}` template, with a whole-copy fallback, or `{ text }`.
 * @typedef {string | { template: string, fallback: string } | { text: string }} Copy */
/** @typedef {{ from?: string, replyTo?: string, listUnsubscribe?: string | readonly string[], subject?: Copy,
 *   preheader?: Copy, fieldTitles?: import('../model/bound-display.js').FieldTitles, surface?: 'mail' | 'email'
 * }} Options */

const SUBJECT_LIMIT = 78, MOBILE_LIMIT = 45, PREHEADER_LIMIT = 140;
const REFERENCE = /\{\{([^{}]*)\}\}/g, BRACES = /\{\{|\}\}/, FIELD = /^doc\.fields\.(.+)$/, SPACE = /\s+/gu;
const UNSAFE = /[<>\x22]/, SCHEME = /^https:\/\/[^/?#]|^mailto:[^/?#]/i;

const has = (re, text) => apply(exec, re, [text]) !== null;
const put = (target, key, value) => define(target, key,
  /** @type {any} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
const isRecord = (value) => value !== null && typeof value === 'object' && !isArray(value);

/** @returns {never} */
function refuse(code, path, message) {
  throw construct(OpRefused, [code, `${path}: ${message}`, [{ code, path, message }]]);
}

/** Own JSON data: lists dense from 0, records without a prototype; the root (no `seen` ancestors) a record. */
function copy(value, path, seen) {
  const invalid = (message) => refuse('mail-data', path, message), root = !seen;
  if (root && (value === null || typeof value !== 'object')) invalid('expected a plain data record');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && isFinite(value)) return value + 0;
  seen ??= construct(SavedSet, []);
  if (typeof value !== 'object' || apply(setHas, seen, [value])) invalid('expected acyclic JSON data');
  let proto, list, keys, size;
  try {
    proto = getPrototypeOf(value);
    list = isArray(value);
    keys = /** @type {string[]} */ (ownKeys(value));
    size = list ? describe(value, 'length') : undefined;
  } catch {
    invalid('cannot be read as JSON data');
  }
  const record = proto === ObjectPrototype || proto === null;
  if (root && (list || !record)) invalid('expected a plain data record');
  if (list ? proto !== ArrayPrototype : !record) invalid('expected acyclic JSON data');
  const length = size && hasOwn(size, 'value') ? size.value : 0, count = keys.length;
  if (list && (!isSafeInteger(length) || length < 0 || length > 0xffffffff || count !== length + 1)) {
    invalid('expected a dense list');
  }
  for (let i = 0; i < count; i++) {
    const key = keys[i], at = typeof key === 'string' ? +key : invalid('expected string keys');
    const index = isSafeInteger(at) && at >= 0 && at < length && `${at}` === key;
    if (list && key !== 'length' && !index) invalid('expected a dense list');
  }
  if (!list) apply(sort, keys, []);
  const out = list ? [] : { __proto__: null };
  apply(setAdd, seen, [value]);
  for (let i = 0; i < (list ? length : count); i++) {
    const key = list ? `${i}` : keys[i];
    let entry;
    try {
      entry = describe(value, key);
    } catch {
      invalid('cannot be read as JSON data');
    }
    if (!entry || !hasOwn(entry, 'value') || entry.enumerable !== true) invalid('expected enumerable data properties');
    put(out, key, copy(entry.value, `${path}.${key}`, seen));
  }
  apply(setDelete, seen, [value]);
  return out;
}

/** `text`, each match of the global `re` swapped for `fill`'s. */
function swap(re, text, fill) {
  let out = '', at = 0;
  re.lastIndex = 0;
  for (let match; (match = apply(exec, re, [text])) !== null; at = re.lastIndex) {
    out += apply(slice, text, [at, match.index]) + fill(match);
  }
  return out + apply(slice, text, [at]);
}

function singleLine(value, path) {
  if (typeof value !== 'string' || has(CONTROLS, value)) refuse('mail-header-value', path, 'expected single-line text');
  return value;
}

function mailbox(value, path) {
  const address = singleLine(value, path);
  if (!isMailbox(address)) refuse('mail-address', path, 'expected one mailbox address');
  return address;
}

function unsubscribeUrl(value, path) {
  const url = singleLine(value, path);
  const invalid = () => refuse('mail-unsubscribe-url', path, 'expected a safe HTTPS or mailto URL');
  if (!acceptsFieldValue('url', url) || has(UNSAFE, url) || !has(SCHEME, url)) return invalid();
  let parsed, protocol, mailto;
  try {
    if (has(CONTROLS, decode(url))) return invalid();
    parsed = construct(SavedURL, [url]);
    protocol = apply(PROTOCOL, parsed, []);
    mailto = protocol === 'mailto:' ? decode(apply(PATH, parsed, [])) : '';
  } catch {
    return invalid();
  }
  if (protocol === 'https:' && apply(USER, parsed, []) === '' && apply(PASSWORD, parsed, []) === '') return url;
  if (protocol === 'mailto:' && apply(indexOf, url, ['#']) < 0 && isMailbox(mailto)) return url;
  return invalid();
}

function resolveCopy(words, fields, path) {
  const spec = isRecord(words) ? words : { __proto__: null }, plain = typeof words === 'string';
  if (typeof spec.text === 'string') return singleLine(spec.text, path);
  const template = singleLine(plain ? words : spec.template, path);
  const fallback = plain ? undefined : singleLine(spec.fallback, `${path}.fallback`);
  if (has(BRACES, swap(REFERENCE, template, () => ''))) refuse('mail-template', path, 'incomplete field reference');
  let missing = false;
  const text = swap(REFERENCE, template, (match) => {
    const field = apply(exec, FIELD, [apply(trim, match[1], [])]);
    if (field === null || !fieldPath(field[1])) refuse('mail-template', path, 'expected a safe doc.fields reference');
    const value = boundValue(fields, field[1]), type = typeof value;
    if (type === 'string' || type === 'boolean' || type === 'number') return singleLine(`${value}`, path);
    missing = true;
    return '';
  });
  return !missing ? text : fallback ?? refuse('mail-template-field', path, 'missing field fallback');
}

// The types text/plain words itself (mail-plain-text.js), beside the ones readerBlock leaves alone.
const WORDED = names(['doc', 'section', 'list-item', 'listItem', 'bullet-list', 'bulletList', 'ordered-list',
  'orderedList', 'media']);

/** Any other type as its words, with the document's values in them, a section's own blocks too. */
function worded(block, fields) {
  if (!isRecord(block) || typeof block.type !== 'string') return block;
  const next = listed(WORDED, block.type) ? readerParts(block).shown : readerShown(block, fields);
  const section = next.type === 'section', inside = next.blocks ?? (section ? next.children ?? [] : undefined);
  if (!isArray(inside)) return next;
  const blocks = [];
  if (section && next.title) put(blocks, 0, { type: 'paragraph', text: next.title });
  for (let i = 0; i < inside.length; i++) put(blocks, blocks.length, worded(inside[i], fields));
  return { ...next, blocks };
}

function readDocument(doc) {
  const source = copy(doc, 'doc');
  const fields = readableValues(source.values ?? (source.fields === undefined ? { __proto__: null } : source.fields));
  if (!isRecord(fields)) refuse('mail-data', 'doc.fields', 'expected a field record');
  if (isArray(source.blocks)) put(source, 'blocks', worded({ type: 'doc', blocks: source.blocks }, fields).blocks);
  return { source, fields };
}

/** Render Stage 1 `blocks` or `sections` in order. @param {unknown} doc @param {any} [titles] */
export function renderMailPlainText(doc, titles) {
  const { source, fields } = readDocument(doc);
  return plainText(source, fields, titles);
}

/** Plan bare-mailbox headers, inbox copy and text/plain, which leads with the preheader. The preheader's `html` is
 * the hidden element that opens the message, before visible HTML. Without `from`, the sender adds From.
 * @param {unknown} doc @param {Options} options
 */
export function planMailEnvelope(doc, options) {
  const { source, fields } = readDocument(doc), set = copy(options, 'options');
  const pick = (key, none) => set[key] === undefined ? none : set[key];
  const surface = pick('surface', 'mail'), list = pick('listUnsubscribe', []), urls = isArray(list) ? list : [list];
  if (surface !== 'mail' && surface !== 'email') refuse('mail-surface', 'surface', 'expected mail or email');
  const sender = set.from === undefined ? undefined : mailbox(set.from, 'from');
  const reply = set.replyTo === undefined ? undefined : mailbox(set.replyTo, 'replyTo');
  let unsubscribe = '';
  for (let i = 0; i < urls.length; i++) {
    unsubscribe += `${i ? ', ' : ''}<${unsubscribeUrl(urls[i], `listUnsubscribe[${i}]`)}>`;
  }
  const subjectCopy = budget(resolveCopy(pick('subject', ''), fields, 'subject'), SUBJECT_LIMIT);
  const words = swap(SPACE, resolveCopy(pick('preheader', ''), fields, 'preheader'), () => ' ');
  const preview = budget(apply(trim, words, []), PREHEADER_LIMIT), spaces = PREHEADER_LIMIT - preview.graphemes;
  const warnings = [], long = subjectCopy.sourceGraphemes, cut = 'mail-copy-truncated';
  const warn = (on, code, path, message) => on && put(warnings, warnings.length, { code, path, message });
  warn(long > MOBILE_LIMIT, 'mail-subject-mobile', 'subject', `Mobile subject exceeds ${MOBILE_LIMIT} graphemes`);
  warn(long > SUBJECT_LIMIT, cut, 'subject', `Cut at ${SUBJECT_LIMIT} graphemes`);
  warn(preview.sourceGraphemes > PREHEADER_LIMIT, cut, 'preheader', `Cut at ${PREHEADER_LIMIT} graphemes`);
  const body = plainText(source, fields, set.fieldTitles);
  return {
    surface: /** @type {const} */ ('mail'),
    headers: { ...(sender && { From: sender }), Subject: subjectCopy.text,
      ...(reply && { 'Reply-To': reply }), ...(unsubscribe && { 'List-Unsubscribe': unsubscribe }) },
    subject: { ...subjectCopy, mobileLimit: MOBILE_LIMIT },
    preheader: { ...preview, spacer: spacer(spaces), html: preheaderHtml(preview.text, spaces) },
    multipart: { contentType: 'multipart/alternative', plainText: { contentType: 'text/plain', charset: 'UTF-8',
      body: preview.text && body ? `${preview.text}\n\n${body}` : preview.text || body } },
    warnings,
  };
}
