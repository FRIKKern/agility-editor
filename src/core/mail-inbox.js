// What an inbox shows before the email is opened: the subject over the preview text (the preheader). An author may
// set either on the section (`subject`, `preheader`; a `{{ doc.fields.path }}` template works in both). Otherwise the
// subject is the page's main heading and the preview text is the first prose after it (mail-preview.js), cut at a
// sentence or a word: never a heading, a link label, a caption or a template's starter words.
// Inputs are own data read with built-ins taken at load; a getter, hole, stray key or throwing trap is a TypeError.
import { planMailEnvelope } from '../ops/mail-envelope.js';
import { isPageTopLink, mailPageTopSectionId } from '../ops/mail-render.js';
import { starterNotes } from './starter-words.js';

/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ text: string, source: 'explicit' | 'body' | 'heading' | 'none' }} Copy */

const { apply: APPLY, construct: CONSTRUCT, defineProperty: DEFINE, getOwnPropertyDescriptor: DESCRIBE,
  getPrototypeOf: PROTO_OF, ownKeys: OWN_KEYS } = Reflect;
const { create: CREATE, hasOwn: HAS_OWN } = Object;
const { isArray: IS_ARRAY } = Array;
const { isSafeInteger: SAFE_INTEGER } = Number;
const TYPE_ERROR = TypeError;
const { slice: SLICE, trim: TRIM, trimEnd: TRIM_END } = String.prototype;
const { exec: EXEC } = RegExp.prototype;

/** The envelope's hard preheader cap; a longer lead is cut below it. */
export const PREVIEW_LIMIT = 140;
/** @param {'grapheme' | 'sentence' | 'word'} granularity */
const by = (granularity) => new Intl.Segmenter('und', { granularity });
const GRAPHEMES = by('grapheme'), SENTENCES = by('sentence'), WORDS = by('word');
const { segment: SEGMENT } = Intl.Segmenter.prototype;
const ITERATE = PROTO_OF(APPLY(SEGMENT, GRAPHEMES, ['']))[Symbol.iterator];
const { next: NEXT } = /** @type {Iterator<any>} */ (PROTO_OF(APPLY(ITERATE, APPLY(SEGMENT, GRAPHEMES, ['']), [])));
const TAIL = /[\s\p{P}]+$/u;
const INDEX = /^(?:0|[1-9]\d*)$/;
/** @type {Record<string, true>} */ const LINKS = CREATE(null);
LINKS.action = LINKS.button = LINKS.link = true;

/** @param {string} message @returns {never} */
function fail(message) {
  throw CONSTRUCT(TYPE_ERROR, [`mail inbox: ${message}`]);
}

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** @template T @param {() => T} read @param {string} path */
function attempt(read, path) {
  try { return read(); } catch { return fail(`${path} cannot be read`); }
}

/** @param {PropertyDescriptor} entry @param {string} path */
function data(entry, path) {
  return HAS_OWN(entry, 'value') ? entry.value : fail(`${path} must be data`);
}

/** @param {unknown} value @param {string} key @param {string} path @returns {any} */
function field(value, key, path) {
  if (!isObject(value)) return fail(`${path} must be a record`);
  const entry = attempt(() => DESCRIBE(value, key), `${path}.${key}`);
  return entry === undefined ? undefined : data(entry, `${path}.${key}`);
}

/** No setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  DEFINE(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true,
    configurable: true }));
}

/** A copy of a dense list. @param {unknown} value @param {string} path @returns {any[]} */
function list(value, path) {
  if (!attempt(() => IS_ARRAY(value), path)) return fail(`${path} must be a list`);
  const length = field(value, 'length', path);
  if (!SAFE_INTEGER(length) || length < 0) return fail(`${path} must be a list`);
  const keys = attempt(() => OWN_KEYS(/** @type {object} */ (value)), path);
  if (keys.length !== length + 1) return fail(`${path} must be dense`);
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at], index = typeof key === 'string' && APPLY(EXEC, INDEX, [key]) ? +key : length;
    if (key !== 'length' && index >= length) return fail(`${path} has a stray key`);
  }
  /** @type {any[]} */ const items = [];
  for (let index = 0; index < length; index++) {
    const entry = attempt(() => DESCRIBE(/** @type {object} */ (value), `${index}`), `${path}[${index}]`);
    put(items, index, entry === undefined ? fail(`${path}[${index}] is a hole`) : data(entry, `${path}[${index}]`));
  }
  return items;
}

/** @param {Intl.Segmenter} segmenter @param {string} text @param {(segment: string, index: number) => unknown} visit */
function eachSegment(segmenter, text, visit) {
  const steps = APPLY(ITERATE, APPLY(SEGMENT, segmenter, [text]), []);
  for (let step = APPLY(NEXT, steps, []); !step.done; step = APPLY(NEXT, steps, [])) {
    if (visit(step.value.segment, step.value.index) === false) return;
  }
}

/** @param {string} text */
function length(text) {
  let count = 0;
  eachSegment(GRAPHEMES, text, () => { count++; });
  return count;
}

/**
 * Whole sentences that fit in `limit` graphemes; when the first does not fit, whole words and an ellipsis.
 * @param {string} text @param {number} [limit]
 */
export function cutPreview(text, limit = PREVIEW_LIMIT) {
  if (typeof text !== 'string') return fail('preview text must be a string');
  if (!SAFE_INTEGER(limit) || limit < 1) return fail('preview limit must be a count');
  if (length(text) <= limit) return text;
  let kept = '';
  eachSegment(SENTENCES, text, (segment) => {
    if (length(APPLY(TRIM_END, kept + segment, [])) > limit) return false;
    kept += segment;
  });
  if (APPLY(TRIM, kept, [])) return APPLY(TRIM, kept, []);
  let words = '';
  eachSegment(WORDS, text, (segment, index) => {
    const next = APPLY(SLICE, text, [0, index + segment.length]);
    if (length(APPLY(TRIM_END, next, [])) >= limit) return false;
    words = next;
  });
  const tail = APPLY(EXEC, TAIL, [words]);
  let cut = tail ? APPLY(SLICE, words, [0, tail.index]) : words;
  let count = 0;
  if (!cut) eachSegment(GRAPHEMES, text, (segment) => ++count < limit && void (cut += segment));
  return `${cut}…`;
}

/** @param {unknown} node @param {string} path */
function asBlock(node, path) {
  const content = field(node, 'content', path);
  /** @type {object} */ const block = CREATE(null);
  if (isObject(content)) {
    const keys = attempt(() => OWN_KEYS(content), `${path}.content`);
    for (let at = 0; at < keys.length; at++) {
      const entry = attempt(() => DESCRIBE(content, keys[at]), `${path}.content`);
      if (entry?.enumerable) put(block, keys[at], data(entry, `${path}.content`));
    }
  } else if (content != null) return fail(`${path}.content must be a record`);
  put(block, 'id', field(node, 'id', path));
  put(block, 'type', field(node, 'sourceType', path));
  return block;
}

/** @param {BindingContext | undefined} context */
function contextOf(context) {
  if (context == null) return { doc: undefined, titles: undefined };
  const schema = field(context, 'schema', 'context');
  const titles = schema == null ? undefined : field(schema, 'fields', 'context.schema');
  return { doc: field(context, 'doc', 'context'), titles };
}

/** Whether the node's words are still its template's starter words, which no reader should get as a preview.
 * @param {MailNode} node @param {BindingContext} [context] */
export function startsAsTemplate(node, context) {
  const block = asBlock(node, 'node');
  const { doc, titles } = contextOf(context);
  const notes = list(starterNotes([block], doc, titles), 'notes');
  for (let at = 0; at < notes.length; at++) if (field(notes[at], 'words', 'note')) return true;
  return false;
}

/** @param {unknown} copy @param {string} path */
function copyOf(copy, path) {
  const text = field(copy, 'text', path);
  if (typeof text !== 'string') return fail(`${path}.text must be a string`);
  return field(copy, 'source', path) === 'explicit' ? text : { text };
}

/**
 * The email's envelope as it would be sent (mail-envelope.js): the subject and preheader, the hidden preheader
 * element that opens the HTML, warnings for a subject a phone cuts short, and the text/plain part, which leads with
 * the preheader and leaves out what the HTML leaves out (a link to the page top). Authored copy is a template; copy
 * read from the page is taken as words. The sender adds From.
 * @param {{ mail: { id: string, chunks: { nodes: MailNode[] }[], sectionData?: { pageUrl?: unknown } },
 *   subject: Copy, preheader: Copy }} inbox
 * @param {BindingContext} [context]
 */
export function planInbox(inbox, context) {
  const mail = field(inbox, 'mail', 'inbox');
  const subject = copyOf(field(inbox, 'subject', 'inbox'), 'inbox.subject');
  const preheader = copyOf(field(inbox, 'preheader', 'inbox'), 'inbox.preheader');
  const chunks = list(field(mail, 'chunks', 'mail'), 'mail.chunks');
  /** @type {unknown[]} */ const nodes = [];
  for (let at = 0; at < chunks.length; at++) {
    const own = list(field(chunks[at], 'nodes', `mail.chunks[${at}]`), `mail.chunks[${at}].nodes`);
    for (let index = 0; index < own.length; index++) put(nodes, nodes.length, own[index]);
  }
  const id = field(mail, 'id', 'mail');
  if (id !== undefined && typeof id !== 'string') return fail('mail.id must be a string');
  const top = mailPageTopSectionId(/** @type {MailNode[]} */ (nodes), id);
  /** @type {unknown[]} */ const blocks = [];
  for (let at = 0; at < nodes.length; at++) {
    const path = `mail.nodes[${at}]`, type = field(nodes[at], 'sourceType', path);
    const link = typeof type === 'string' && HAS_OWN(LINKS, type);
    if (link && isPageTopLink(field(field(nodes[at], 'content', path), 'href', `${path}.content`), top)) continue;
    put(blocks, blocks.length, asBlock(nodes[at], path));
  }
  const { doc, titles } = contextOf(context);
  const sectionData = field(mail, 'sectionData', 'mail');
  const pageUrl = sectionData == null ? undefined : field(sectionData, 'pageUrl', 'mail.sectionData');
  return planMailEnvelope({ blocks, fields: doc ?? {}, ...(typeof pageUrl === 'string' && { pageUrl }) },
    { subject, preheader, ...(titles && { fieldTitles: titles }) });
}
