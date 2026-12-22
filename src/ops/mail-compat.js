// Whether a Tier-1 mail meets the four client rules: Gmail's clip size, Outlook's fixed-width MSO wrapper, Apple
// Mail's paired dark tokens and a fluid single-cell stack. The HTML is a string read past `typeof` only once it is
// one, so a value of another kind is refused before any getter, toString, valueOf or Symbol.toPrimitive runs. Every
// built-in it reads with is taken at load (mail-compat-text.js), every part and rule it builds has no prototype, the
// findings it returns are object literals defined by index, and one call's tokens, attributes, rules, declarations
// and visited parts are charged to one budget: past it the mail is unreadable ('mail-html'), never half-checked.
import { ARTICLE_OPEN, MAIL_BODY } from './mail-article.js';
import { nestedPart } from './mail-columns-check.js';
import { safeDarkMode } from './mail-compat-dark.js';
import { declarations, readHtml, splitMail, stylesheets } from './mail-compat-parse.js';
import {
  append, charge, cut, find, mapAt, mapHolds, mapPut, matches, nameSet, newMap, run, stripOnce, toNumber, utf8Bytes,
  withBudget,
} from './mail-compat-text.js';
import { PREHEADER } from './mail-preheader.js';

export const GMAIL_CLIP_LIMIT_BYTES = 102_400;
export const MAIL_STACK_WIDTH_PX = 600;

const SavedTypeError = TypeError;

/** The message as it is sent: the stack inside one fixed-width cell for Outlook desktop, which reads no max-width.
 * The email preview checks the clients against this too, as the author never writes the wrapper. Both parts are
 * strings; anything else is a TypeError before it is turned into text. @param {string} stack @param {string} [head] */
export function mailMessage(stack, head = '') {
  if (typeof stack !== 'string' || typeof head !== 'string') throw new SavedTypeError('mailMessage takes strings');
  return `<!doctype html><html><head>${head}</head>`
    + (find(stack, ARTICLE_OPEN) !== -1 ? `<body style="${MAIL_BODY}">` : '<body>')
    + `<!--[if mso]><table role="presentation" width="${MAIL_STACK_WIDTH_PX}"><tr><td><![endif]-->${stack}`
    + '<!--[if mso]></td></tr></table><![endif]--></body></html>';
}

/** @typedef {{ tag: string, attrs: Map<string, string>, children: Part[], text?: string }} Part */
/** @typedef {{ selector: string, mode: 'base' | 'dark' | 'other', styles: string[][] }} Rule */
/** @typedef {import('../model/types.js').Finding & { client: string }} Finding */

const STRUCTURE = nameSet('table tbody tr');
const CONTENT = nameSet('a p span div strong em b i code ul ol li blockquote h1 h2 h3 h4 h5 h6 br hr img #text');
const CAP = /^[1-9]\d*px$/i, FLUID = /^(?:\d{1,2}(?:\.\d+)?|100(?:\.0+)?)%$/;
const WRAPPER = /^\[if\s+mso\s*\]>([\s\S]*)<!\[endif\]$/i;
const MIN_WIDTH = /^(?:auto|0(?:px|%)?)$/, WHITE_SPACE = /^(?:normal|pre-wrap|pre-line|break-spaces)$/;
const DISPLAY = /^(?:block|inline|inline-block|table|table-row|table-cell)$/, POSITION = /^(?:static|relative)$/;
const COLUMNS = /^(?:columns?|column-width|(?:min-|max-)?inline-size)$/;

/** @param {Part} node @param {string} name */
const attr = (node, name) => /** @type {string | undefined} */ (mapAt(node.attrs, name));

/** A part's only child, when it has that tag; otherwise null. @param {Part | null | undefined} node @param {string} tag
 * @returns {Part | null} */
const only = (node, tag) => node && node.children.length === 1 && node.children[0].tag === tag ? node.children[0]
  : null;
/** Whether `value` is a pixel width no wider than the stack. @param {unknown} value */
const cap = (value) => typeof value === 'string' && matches(CAP, value) &&
  toNumber(cut(value, 0, value.length - 2)) <= MAIL_STACK_WIDTH_PX;
/** @param {unknown} width */
const fluid = (width) => matches(FLUID, width);

/** @param {Part[]} body */
function safeOutlookWrap(body) {
  if (body.length !== 3) return false;
  const open = body[0], content = body[1], close = body[2];
  if (open.tag !== '#conditional' || content.tag !== 'table' || close.tag !== '#conditional')
    return false;
  const start = typeof open.text === 'string' ? run(WRAPPER, open.text) : null;
  const end = typeof close.text === 'string' ? run(WRAPPER, close.text) : null;
  if (start === null || end === null) return false;
  const table = only(readHtml(start[1] + '<mail-content></mail-content>' + end[1]), 'table');
  const row = only(only(table, 'tbody') ?? table, 'tr');
  const cell = only(row, 'td');
  const width = table ? attr(table, 'width') : undefined;
  if (!width || !cap(width + 'px') || !only(cell, 'mail-content') || !table || !row || !cell) return false;
  const parts = [table, row, cell];
  for (let at = 0; at < parts.length; at++) {
    const attrs = parts[at].attrs;
    if (mapHolds(attrs, 'colspan') || mapHolds(attrs, 'rowspan') || mapHolds(attrs, 'style')) return false;
  }
  return !mapHolds(row.attrs, 'width') && !mapHolds(cell.attrs, 'width');
}

/** @param {string[][]} styles */
function safeDimensions(styles) {
  for (let at = 0; at < styles.length; at++) {
    const name = styles[at][0], value = styles[at][1];
    if (!(name === 'width' ? value === 'auto' || fluid(value)
      : name === 'max-width' ? fluid(value) || cap(value)
        : name === 'min-width' ? matches(MIN_WIDTH, value)
          : name === 'white-space' ? matches(WHITE_SPACE, value)
            : name === 'display' ? matches(DISPLAY, value)
              : name === 'position' ? matches(POSITION, value)
                : name === 'float' ? value === 'none' : !matches(COLUMNS, name))) return false;
  }
  return true;
}

/** @param {Part[]} body @param {Part | undefined} bodyElement @param {Rule[] | undefined} rules */
function safeStack(body, bodyElement, rules) {
  /** @type {Part | undefined} */ let table;
  for (let at = 0; at < body.length; at++) {
    if (body[at].tag === '#conditional') continue;
    if (table !== undefined) return false;
    table = body[at];
  }
  if (table === undefined || table.tag !== 'table' || !rules) return false;
  const style = declarations(attr(table, 'style')), width = attr(table, 'width');
  let widths = width === undefined ? 0 : 1, caps = 0;
  if (width !== undefined && width !== '100%') return false;
  for (let at = 0; at < style.length; at++) {
    const name = style[at][0], value = style[at][1];
    if (name === 'width' && (widths++, value !== '100%')) return false;
    if (name === 'max-width' && (caps++, !cap(value))) return false;
  }
  if (!widths || !caps) return false;
  const rows = (only(table, 'tbody') ?? table).children;
  if (!rows.length) return false;
  const bands = newMap();
  for (let at = 0; at < rows.length; at++) {
    if (rows[at].tag !== 'tr' || !only(rows[at], 'td')) return false;
    mapPut(bands, only(only(rows[at], 'td'), 'div'), true);
  }
  if (!safeDimensions(declarations(bodyElement ? attr(bodyElement, 'style') : undefined))) return false;
  /** @type {Part[]} */ const pending = [table];
  while (pending.length) {
    charge();
    const node = pending[pending.length - 1];
    pending.length -= 1;
    const tag = node.tag, attrs = node.attrs, children = node.children;
    const inline = declarations(attr(node, 'style'));
    if (mapHolds(attrs, 'nowrap') || mapHolds(attrs, 'colspan') || mapHolds(attrs, 'rowspan')) return false;
    if (!safeDimensions(inline)) return false;
    if (tag === 'img' && !hundred(inline)) return false;
    if (node !== table && tag !== 'img' && mapHolds(attrs, 'width') && !fluid(attr(node, 'width'))) return false;
    for (let at = 0; at < children.length; at++) {
      charge();
      const child = children[at];
      if (!STRUCTURE[tag] && !CONTENT[child.tag] && !nestedPart(node, child, mapHolds(bands, node))) return false;
      append(pending, child);
    }
  }
  for (let at = 0; at < rules.length; at++) if (!safeDimensions(rules[at].styles)) return false;
  return true;
}

/** Whether an image's inline style caps it at its cell. @param {string[][]} inline */
function hundred(inline) {
  for (let at = 0; at < inline.length; at++) if (inline[at][0] === 'max-width' && inline[at][1] === '100%') return true;
  return false;
}

/** Inspect balanced Tier-1 mail HTML. Dark overrides use in-message root tokens; the size counts the preheader, the
 * layout checks skip it. @param {unknown} html */
export function analyzeMailCompatibility(html) {
  const bytes = typeof html === 'string' ? utf8Bytes(html) : null;
  const limitBytes = GMAIL_CLIP_LIMIT_BYTES;
  const gmail = bytes === null ? null :
    { bytes, limitBytes, remainingBytes: limitBytes - bytes, clipped: bytes > limitBytes };
  /** @type {Finding[]} */ let findings = [];
  /** @param {string} client @param {string} code @param {string} path @param {string} message */
  const report = (client, code, path, message) => append(findings, { client, code, path, message });
  const unreadable = () => {
    findings = [];
    report('all', 'mail-html', 'html', 'Expected Tier-1 email HTML');
    if (gmail?.clipped) clip();
  };
  const clip = () => report('gmail', 'gmail-clip', 'html',
    `HTML exceeds the Gmail clip budget by ${-(gmail?.remainingBytes ?? 0)} UTF-8 bytes`);
  withBudget(() => {
    const root = typeof html === 'string' ? readHtml(stripOnce(PREHEADER, html)) : undefined;
    const mail = root && splitMail(root);
    if (!mail) return unreadable();
    if (gmail?.clipped) clip();
    const rules = stylesheets(mail.head);
    if (!safeOutlookWrap(mail.body)) report('outlook', 'outlook-mso-wrap', 'html.body',
      'Wrap the mail in a fixed-width MSO table with one cell');
    if (!safeDarkMode(mail.head, /** @type {Rule[]} */ (rules))) report('apple-mail', 'apple-mail-dark-tokens',
      'html.head', 'Declare both schemes and use paired dark-mode tokens');
    if (!safeStack(mail.body, mail.bodyElement, rules)) report('all', 'mail-safe-stack', 'html.body',
      `Use a fluid single-cell stack capped at ${MAIL_STACK_WIDTH_PX}px`);
  }, unreadable);
  return { ok: findings.length === 0, gmail, findings };
}
