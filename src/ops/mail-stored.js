// A paragraph as PortableDoc stores it keeps its words in runs' `value` and `children`. Both email parts clean it here
// before they read anything: it becomes the runs an ordinary paragraph has, `text` with marks, and a link as a node
// around its runs. Only the types in KNOWN say anything, each its own words, marks and address; every other run, with
// all it holds, is dropped. A paragraph of ordinary runs is left as it is. The values are the caller's own copies.
import { resolveBlockValue } from '../model/binding.js';
import { safeActionUrl } from '../model/page-url.js';
import { field } from './mail-context.js';
import { ABSOLUTE, escape, safeUrl, visible } from './mail-markup.js';
import { apply, append, isList, isRecord, matches, put } from './mail-render-read.js';
import { escapeText, plain, refuse } from './mail-text.js';

/** @typedef {{ type: 'text', text: string, marks: { type: string }[] }} Run */
/** @typedef {{ type: 'link', href: string, content: Run[] }} Link */

const drop = Reflect.deleteProperty, keysOf = Object.keys, MAX_DEPTH = 256, MAX_TEXT = 1_000_000;
/** The runs with words, and the mark each adds ('' for one email has no tag for). @type {Record<string, string>} */
const KNOWN = Object.freeze({ __proto__: null, text: '', paragraph: '', link: '', bold: 'strong', strong: 'strong',
  italic: 'em', em: 'em', code: 'code', underline: '', strike: '', s: '', strikethrough: '' });
const NONE = Object.freeze({ __proto__: null }), TAGS = Object.freeze(['strong', 'em', 'code']);
const BREAKS = Object.freeze({ __proto__: null, hardBreak: true, hard_break: true, break: true });
/** What a cleaned paragraph keeps beside its words. */
const KEPT = Object.freeze({ __proto__: null, id: true, type: true, content: true, tone: true, binding: true,
  intent: true, anchor: true });

/** An address a reader can open from the message, else ''. @param {any} from */
function address(from) {
  const href = safeActionUrl(field(from, 'href') ?? field(field(from, 'attrs'), 'href'));
  return href && matches(ABSOLUTE, href) && safeUrl(href, true) ? href : '';
}

/** Whether a part of the content has words in neither `text` nor `content`, which stops an ordinary email.
 * @param {any} node @param {number} depth @returns {boolean} */
function stored(node, depth) {
  if (node === null || typeof node !== 'object' || depth > MAX_DEPTH) return false;
  if (isList(node)) {
    for (let i = 0; i < node.length; i++) if (stored(node[i], depth + 1)) return true;
    return false;
  }
  const blocks = field(node, 'blocks'), text = field(node, 'text'), content = field(node, 'content');
  if (isList(blocks)) return stored(blocks, depth + 1);
  return text === undefined && content === undefined ? typeof field(node, 'type') === 'string'
    : stored(text ?? content, depth + 1);
}

/** The runs of stored content. @param {unknown} content @returns {(Run | Link)[]} */
function runsOf(content) {
  /** @type {(Run | Link)[]} */ const out = [];
  /** @param {any} node @param {Record<string, unknown>} marks @param {string} href @param {number} depth */
  const walk = (node, marks, href, depth) => {
    if (depth > MAX_DEPTH) return;
    if (typeof node === 'string' || typeof node === 'number') return say(`${node}`, marks, href);
    if (isList(node)) for (let i = 0; i < node.length; i++) walk(node[i], marks, href, depth + 1);
    const type = isRecord(node) ? field(node, 'type') : undefined;
    if (typeof type !== 'string') return;
    if (BREAKS[type]) return say('\n', NONE, href);
    if (KNOWN[type] === undefined) return;
    const list = field(node, 'marks'), own = { __proto__: null, ...marks };
    let to = href || (type === 'link' ? address(node) : '');
    if (KNOWN[type]) own[KNOWN[type]] = true;
    for (let i = 0; isList(list) && i < list.length; i++) {
      const kind = isRecord(list[i]) ? field(list[i], 'type') : list[i];
      if (kind === 'link') to ||= address(list[i]);
      else if (typeof kind === 'string' && KNOWN[kind]) own[KNOWN[kind]] = true;
    }
    walk(field(node, 'value') ?? field(node, 'text') ?? field(node, 'children') ?? field(node, 'content'),
      own, to, depth + 1);
  };
  /** Neighbours with one address are one link. @param {string} text @param {Record<string, unknown>} marks
   * @param {string} href */
  const say = (text, marks, href) => {
    if (!text) return;
    /** @type {Run} */ const run = { type: 'text', text, marks: [] };
    for (let i = 0; i < TAGS.length; i++) if (marks[TAGS[i]]) append(run.marks, { type: TAGS[i] });
    const last = out[out.length - 1];
    if (href && last?.type === 'link' && last.href === href) append(last.content, run);
    // A link with no words of its own would be a link to nothing.
    else append(out, href && visible(text) ? { type: 'link', href, content: [run] } : run);
  };
  walk(content, NONE, '', 0);
  return out;
}

function storedIn(node, depth) {
  if (field(node, 'type') !== 'paragraph' || isList(field(node, 'blocks'))) return;
  const content = field(node, 'text') ?? field(node, 'content');
  return isList(content) && stored(content, depth) ? content : undefined;
}

/** Cleans every stored paragraph in `value`, in place, and gives it back: a section, a document or its field values,
 * as a copy the caller made. @template T @param {T} value @param {number} [depth] @returns {T} */
export function cleanStored(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return value;
  const node = /** @type {any} */ (value), keys = apply(keysOf, undefined, [node]);
  const content = storedIn(node, depth);
  if (content !== undefined) {
    const runs = runsOf(content);
    for (let i = 0; i < keys.length; i++) if (!KEPT[keys[i]]) apply(drop, undefined, [node, keys[i]]);
    put(node, 'content', runs);
    return value;
  }
  for (let i = 0; i < keys.length; i++) cleanStored(node[keys[i]], depth + 1);
  return value;
}

/** @param {any[]} runs @returns {string} */
function draw(runs) {
  let out = '';
  for (let i = 0; i < runs.length; i++) {
    const { type, href, content, marks } = runs[i];
    let words = type === 'link' ? draw(content) : escapeText(plain(runs[i]), true);
    if (type === 'link') words = `<a href="${escape(href)}">${words}</a>`;
    else for (let j = marks.length - 1; j >= 0; j--) words = `<${marks[j].type}>${words}</${marks[j].type}>`;
    if (out.length + words.length > MAX_TEXT) refuse('mail-text', `text longer than ${MAX_TEXT} characters`);
    out += words;
  }
  return out;
}

/** A block's stored paragraphs as runs, or undefined: a list per block of its field value, null for an ordinary one.
 * They stand beside the mail node's content, where nothing stored can reach. @param {any} block @param {any} doc */
export function storedRuns(block, doc) {
  const binding = field(block, 'binding'), name = field(binding, 'field');
  const value = name === undefined ? null : resolveBlockValue({ id: '', type: '', binding: { field: name } }, doc);
  const blocks = value != null ? field(value, 'blocks') : field(binding, 'fallback') === undefined ? [block] : [];
  let lists = [], found = false;
  for (let i = 0; isList(blocks) && i < blocks.length; i++) {
    const content = storedIn(blocks[i], 0);
    append(lists, content ? runsOf(content) : null);
    found ||= !!content;
  }
  return found ? lists : undefined;
}

/** A mail node's runs as markup, cleaned again. @param {any} node @param {any} value its bound value */
export function storedMarkup({ runs: lists }, value) {
  if (!isList(lists)) return;
  let out = '';
  for (let i = 0; i < lists.length; i++) {
    out += (i ? '<br>' : '') + (lists[i] ? draw(runsOf(lists[i])) : escapeText(plain(value?.blocks?.[i]), true));
    if (out.length > MAX_TEXT) refuse('mail-text', `text longer than ${MAX_TEXT} characters`);
  }
  return out;
}
