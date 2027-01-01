// The two Tier 1 mail sheets and the inbox copy, planned from a Web section. It runs beside page code that may
// replace a built-in, so it leans on none it looks up live: what it calls is taken at load (here and in
// mail-preview-text.js), loops are indexed, nothing is spread from a list or iterated, and every key of the mail is
// read as own data, so a key planted on Object.prototype supplies nothing. The caller's section and context are read
// once (mail-preview-read.js). The helpers it calls (the mail transform, block words, list items, the inbox plan) read
// that copy, each with its own reads.
import { blockWords, headingWords, isMetric } from '../model/block-words.js';
import { isDataRecord } from '../model/intent.js';
import { listLines, listOf } from '../model/list-items.js';
import { isInteger, plain } from '../ops/mail-render-read.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { cutPreview, planInbox, startsAsTemplate } from './mail-inbox.js';
import { readPreview } from './mail-preview-read.js';
import { fail, firstText, isList, own, padded, push, readableText, snippet } from './mail-preview-text.js';

/** @typedef {ReturnType<typeof transformWebToMail>} Mail */
/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ text: string, source: 'explicit' | 'body' | 'none', hiddenPadding: boolean, blockId?: string }} Lead */
/** @typedef {{ text: string, source: 'explicit' | 'heading' | 'none', blockId?: string }} Subject */

const DESKTOP_WIDTH = 600;
const MOBILE_WIDTH = 375;

/** The value when it is a plain record, else an empty one. @param {unknown} value @returns {object} */
const record = (value) => isDataRecord(value) ? value : {};

/** The list's items, or none when it is not a list. @param {unknown} value @returns {unknown[]} */
const items = (value) => isList(value) ? value : [];

/** The node's bound value for its text, if a bound field supplies one. @param {MailNode} node */
function boundTextValue(node) {
  const binding = record(own(record(own(node, 'content')), 'binding')), name = own(binding, 'field');
  const fields = items(own(node, 'boundFields'));
  /** @type {unknown} */ let bound;
  if (name === undefined && own(node, 'sourceType') === 'field-bound') bound = fields.length ? fields[0] : undefined;
  else {
    for (let i = 0; i < fields.length && bound === undefined; i += 1) {
      if (own(own(fields[i], 'field'), 'name') === name) bound = fields[i];
    }
  }
  const type = own(own(bound, 'field'), 'type');
  if (type === 'url' || type === 'image') return;
  return (own(bound, 'placeholder') ? undefined : own(bound, 'value')) ?? own(binding, 'fallback');
}

/** A hero's or card's body words, never its title, caption or action. @param {object} content */
function cardBody(content) {
  return readableText(own(content, 'text') ?? own(content, 'body') ?? own(content, 'content')
    ?? own(record(own(content, 'slots')), 'body'));
}

/** A block's prose as a reader sees it, or '' for a heading, a link, an image, a metric or no words.
 * @param {MailNode} node @param {BindingContext} [context] */
function proseText(node, context) {
  const content = record(own(node, 'content')), sourceType = own(node, 'sourceType');
  const value = boundTextValue(node), text = own(content, 'text'), words = text ?? own(content, 'content');
  switch (sourceType) {
    case 'heading': case 'figure': case 'image': case 'action': case 'link': case 'button': return '';
    case 'hero': return cardBody(content);
    case 'cards': {
      const cards = own(content, 'items');
      if (!isList(cards)) return cardBody(content);
      for (let i = 0; i < cards.length; i += 1) {
        const body = cardBody(record(cards[i]));
        if (body) return body;
      }
      return '';
    }
    case 'list': {
      const list = listOf({ ...content, type: 'list' }, own(context, 'doc'));
      if (!list) return readableText(value ?? text);
      const lines = listLines(list), texts = [];
      for (let i = 0; i < lines.length; i += 1) push(texts, own(lines[i], 'text'));
      return firstText(texts);
    }
    case 'callout':
      return isMetric({ ...content, type: sourceType }) ? ''
        : readableText(value ?? own(blockWords({ ...content, type: sourceType }), 'text'));
    case 'quote': case 'field-bound': return readableText(value ?? words);
    default: return readableText(value ?? words ?? own(record(own(content, 'slots')), 'body'));
  }
}

/** @param {unknown} value @param {string} name */
function authored(value, name) {
  const text = value ?? '';
  if (typeof text !== 'string') return fail(`mail ${name} must be a string`);
  return text;
}

/** The author's subject, else the page's main heading: its first level-1 heading, else its first heading.
 * @param {Mail} mail @param {MailNode[]} nodes @returns {Subject} */
function pickSubject(mail, nodes) {
  const explicit = readableText(authored(own(own(mail, 'sectionData'), 'subject'), 'subject'));
  if (explicit) return { text: explicit, source: 'explicit' };
  /** @type {{ text: string, blockId: unknown } | undefined} */ let first, main;
  for (let i = 0; i < nodes.length && main === undefined; i += 1) {
    const node = nodes[i], content = own(node, 'content');
    if (own(node, 'sourceType') !== 'heading') continue;
    let words = boundTextValue(node) ?? headingWords(content);
    const level = own(content, 'level') ?? 2;
    // Email draws a label last. Never substitute it for a field or promote a refused heading.
    if (words == null && own(content, 'binding') === undefined && own(own(content, 'child'), 'binding') === undefined
      && typeof level === 'number' && isInteger(level) && level >= 1 && level <= 6) {
      try { words = plain(own(content, 'label')); } catch { continue; }
    }
    const text = readableText(words);
    if (!text) continue;
    const heading = { text, blockId: own(node, 'id') };
    first ??= heading;
    if (level === 1) main = heading;
  }
  const found = main ?? first;
  return found ? { text: found.text, source: 'heading', blockId: /** @type {string} */ (found.blockId) }
    : { text: '', source: 'none' };
}

/** The author's preheader, else the first prose a reader gets that is not a template's starter words, cut short.
 * @param {Mail} mail @param {MailNode[]} nodes @param {BindingContext} [context] @returns {Lead} */
function extractPreheader(mail, nodes, context) {
  const raw = authored(own(own(mail, 'sectionData'), 'preheader'), 'preheader');
  const hiddenPadding = padded(raw);
  const explicit = readableText(raw);
  if (explicit) return { text: explicit, source: 'explicit', hiddenPadding };
  for (let i = 0; i < nodes.length; i += 1) {
    const text = proseText(nodes[i], context);
    if (text && !startsAsTemplate(nodes[i], context)) {
      return { text: cutPreview(text), source: 'body', blockId: own(nodes[i], 'id'), hiddenPadding };
    }
  }
  return { text: '', source: 'none', hiddenPadding };
}

/** @param {Mail} mail @param {Lead} lead @param {number} width @param {number} limit */
function sheet(mail, lead, width, limit) {
  const chunks = items(own(mail, 'chunks')), groups = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const { nodes, ...group } = /** @type {{ nodes: unknown }} */ (chunks[i]), list = items(nodes), blockIds = [];
    for (let j = 0; j < list.length; j += 1) push(blockIds, own(list[j], 'id'));
    push(groups, { ...group, blockIds });
  }
  return {
    kind: /** @type {const} */ ('sheet'), width, columns: own(mail, 'columns'), collapsed: width === MOBILE_WIDTH,
    chunks: groups, snippet: snippet(lead.text, limit),
  };
}

/**
 * Plan both Tier-1 mail sheets from a Web section, with the inbox copy (mail-inbox.js). The subject is the section's
 * authored `subject`, else its main heading; the preheader its authored `preheader`, else the first prose in the mail,
 * cut short. `envelope` is the message as sent, its HTML opening with `envelope.preheader.html`. The per-sheet inbox
 * limits are estimates in graphemes.
 * `hiddenPadding` records a padding suffix on the authored value, including when the snippet falls back to body copy.
 * Stage 2 references the matching Web frames and carries visual intent for a side-by-side comparison.
 * The section and the context are read once, as own data (mail-preview-read.js); every step after reads the copy.
 * @param {unknown} section @param {BindingContext} [given]
 */
export function planMailPreview(section, given) {
  const read = readPreview(section, given);
  const context = /** @type {BindingContext | undefined} */ (read.context);
  return plan(read.section, context);
}

/** @param {unknown} section @param {BindingContext} [context] */
function plan(section, context) {
  const mail = transformWebToMail(section, context);
  const chunks = items(own(mail, 'chunks'));
  /** @type {MailNode[]} */ const nodes = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const list = items(own(chunks[i], 'nodes'));
    for (let j = 0; j < list.length; j += 1) push(nodes, /** @type {MailNode} */ (list[j]));
  }
  const subject = pickSubject(mail, nodes);
  const preheader = extractPreheader(mail, nodes, context);
  const envelope = planInbox({ mail, subject, preheader }, context);
  const sheets = {
    desktop: sheet(mail, preheader, DESKTOP_WIDTH, 120),
    mobile: sheet(mail, preheader, MOBILE_WIDTH, 75),
  };
  const entries = items(own(own(mail, 'ledger'), 'entries')), hints = [];
  for (let i = 0; i < entries.length; i += 1) {
    const intent = own(entries[i], 'intent'), emphasis = own(intent, 'emphasis'), priority = own(intent, 'priority');
    const role = own(intent, 'role');
    if (emphasis === undefined && priority === undefined && role === undefined) continue;
    push(hints, { id: own(entries[i], 'id'), ...(emphasis !== undefined && { emphasis }),
      ...(priority !== undefined && { priority }), ...(role !== undefined && { role }) });
  }
  return {
    surface: 'mail',
    checkpoint: { stage: 1, mail, subject, preheader, envelope, sheets },
    taste: { stage: 2, comparison: 'side-by-side', sectionId: own(mail, 'id'),
      webFrames: { desktop: 'wide', mobile: 'compact' }, hints },
  };
}
