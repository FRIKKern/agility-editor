import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { budget, preheaderHtml, spacer } from './mail-inbox-copy.js';
import { isMailbox } from './mail-address.js';
import { boundValue, CONTROL, join, plainText, record, refuse, scalar } from './mail-plain-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** Copy is a template (`{{ doc.fields.path }}`, with a whole-copy fallback) or `{ text }`, words taken as they are.
 * @typedef {string | { template: string, fallback: string } | { text: string }} Copy */
/** @typedef {{ from?: string, replyTo?: string, listUnsubscribe?: string | readonly string[],
 *   subject?: Copy, preheader?: Copy, fieldTitles?: FieldTitles, surface?: 'mail' | 'email' }} Options */

const SUBJECT_LIMIT = 78;
const MOBILE_LIMIT = 45;
const PREHEADER_LIMIT = 140;
const REFERENCE = /\{\{([^{}]*)\}\}/g;

/** @param {unknown} value @param {string} path @returns {Data} */
function snapshot(value, path) {
  if (!isDataRecord(value)) refuse('mail-data', path, 'expected a plain data record');
  return copyData(value, path, (at, message) => refuse('mail-data', at, message));
}

/** @param {unknown} value @param {string} path */
function singleLine(value, path) {
  if (typeof value !== 'string' || CONTROL.test(value))
    refuse('mail-header-value', path, 'expected single-line text');
  return value;
}

/** @param {unknown} value @param {string} path */
function mailbox(value, path) {
  const address = singleLine(value, path);
  if (!isMailbox(address)) refuse('mail-address', path, 'expected one mailbox address');
  return address;
}

/** @param {unknown} value @param {string} path */
function unsubscribeUrl(value, path) {
  const url = singleLine(value, path);
  const invalid = () => refuse('mail-unsubscribe-url', path, 'expected a safe HTTPS or mailto URL');
  // \x22, not a bare double quote: an unpaired quote throws the no-colour check out of step.
  if (!acceptsFieldValue('url', url) || /[<>\x22]/.test(url)) return invalid();
  let decoded;
  try { decoded = decodeURIComponent(url); } catch { return invalid(); }
  if (CONTROL.test(decoded)) return invalid();
  const parsed = /^https:\/\/[^/?#]|^mailto:[^/?#]/i.test(url) ? new URL(url) : null;
  if (parsed?.protocol === 'https:' && !parsed.username && !parsed.password) return url;
  if (parsed?.protocol === 'mailto:' && !url.includes('#') && isMailbox(decodeURIComponent(parsed.pathname)))
    return url;
  return invalid();
}

/** @param {unknown} copy @param {Data} fields @param {string} path */
function resolveCopy(copy, fields, path) {
  const spec = record(copy);
  if (typeof spec.text === 'string') return singleLine(spec.text, path);
  const template = singleLine(typeof copy === 'string' ? copy : spec.template, path);
  const fallback = typeof copy === 'string' ? undefined : singleLine(spec.fallback, `${path}.fallback`);
  if (/\{\{|\}\}/.test(template.replace(REFERENCE, '')))
    refuse('mail-template', path, 'incomplete field reference');
  let missing = false;
  const text = template.replace(REFERENCE, (_, expression) => {
    const field = /^doc\.fields\.(.+)$/.exec(expression.trim())?.[1];
    if (!fieldPath(field)) refuse('mail-template', path, 'expected a safe doc.fields reference');
    const value = scalar(boundValue(fields, field));
    if (value !== undefined) return singleLine(value, path);
    missing = true;
    return '';
  });
  if (!missing) return text;
  return fallback ?? refuse('mail-template-field', path, 'missing field fallback');
}

/** @param {unknown} doc */
function readDocument(doc) {
  const source = snapshot(doc, 'doc');
  const { fields = {} } = source;
  if (!isDataRecord(fields)) refuse('mail-data', 'doc.fields', 'expected a field record');
  return { source, fields };
}

/** Render Stage 1 `blocks` or `sections` in order. @param {unknown} doc @param {FieldTitles} [titles] */
export function renderMailPlainText(doc, titles) {
  const { source, fields } = readDocument(doc);
  return plainText(source, fields, titles);
}

/** Plan bare-mailbox headers, inbox copy and text/plain, which leads with the preheader. The preheader's `html` is
 * the hidden element that opens the message, before visible HTML. Without `from`, the sender adds From.
 * @param {unknown} doc @param {Options} options
 */
export function planMailEnvelope(doc, options) {
  const { source, fields } = readDocument(doc);
  const { surface = 'mail', from, replyTo, listUnsubscribe = [], subject = '', preheader = '', fieldTitles } =
    /** @type {Options} */ (snapshot(options, 'options'));
  if (surface !== 'mail' && surface !== 'email') refuse('mail-surface', 'surface', 'expected mail or email');
  const sender = from === undefined ? undefined : mailbox(from, 'from');
  const reply = replyTo === undefined ? undefined : mailbox(replyTo, 'replyTo');
  const urls = Array.isArray(listUnsubscribe) ? listUnsubscribe : [listUnsubscribe];
  const unsubscribe = urls.map((url, index) => `<${unsubscribeUrl(url, `listUnsubscribe[${index}]`)}>`).join(', ');
  const subjectCopy = budget(resolveCopy(subject, fields, 'subject'), SUBJECT_LIMIT);
  const preview = budget(resolveCopy(preheader, fields, 'preheader').replace(/\s+/gu, ' ').trim(), PREHEADER_LIMIT);

  const spaces = PREHEADER_LIMIT - preview.graphemes;
  /** @type {Finding[]} */ const warnings = [];
  if (subjectCopy.sourceGraphemes > MOBILE_LIMIT)
    warnings.push({ code: 'mail-subject-mobile', path: 'subject',
      message: `Mobile subject exceeds ${MOBILE_LIMIT} graphemes` });
  for (const [path, copy] of /** @type {const} */ ([['subject', subjectCopy], ['preheader', preview]])) {
    if (copy.sourceGraphemes > copy.limit)
      warnings.push({ code: 'mail-copy-truncated', path, message: `Cut at ${copy.limit} graphemes` });
  }
  return {
    surface: /** @type {const} */ ('mail'),
    headers: { ...(sender && { From: sender }), Subject: subjectCopy.text,
      ...(reply && { 'Reply-To': reply }), ...(unsubscribe && { 'List-Unsubscribe': unsubscribe }) },
    subject: { ...subjectCopy, mobileLimit: MOBILE_LIMIT },
    preheader: { ...preview, spacer: spacer(spaces), html: preheaderHtml(preview.text, spaces) },
    multipart: { contentType: 'multipart/alternative', plainText: { contentType: 'text/plain', charset: 'UTF-8',
      body: join([preview.text, plainText(source, fields, fieldTitles)], '\n\n') } },
    warnings,
  };
}
