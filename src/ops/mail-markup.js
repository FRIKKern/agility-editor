/// <reference lib="esnext.string" />
import { fieldPath, isRecord } from '../model/binding.js';
import { hasText } from '../model/block-words.js';
import { isContactUrl, safeContactUrl } from '../model/page-url.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, CALLOUT_CELL, chip, QUOTE_CELL } from './mail-cells.js';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { columnState, readColumns } from './mail-columns.js';
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';
import { anchorCount, linkFragment } from './mail-fragments.js';
import { LEAD_ACTION, LEAD_INTRO, LEAD_STYLE, LEAD_TITLE } from './mail-lead.js';
import { readList } from './mail-list-style.js';
import { METRIC_CELL, TITLE } from './mail-metric.js';
import { AUTO_DIR, ESCAPED, ESCAPED_CHAR, LEADING_PREHEADER } from './mail-preheader.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ id: string, boundFieldRefs: string[], sourceType: string }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

export const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
export const CLOSE = '</tbody></table>';
export const END_ROW = '</td></tr>';
export const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
export const DESCRIPTION_STYLE = ' style="font-style: italic;"';
export { CALLOUT_GAP, LEAD_ACTION, LEAD_INTRO, LEAD_TITLE };
export const MISSING_ALT = 'A figure needs nonempty alt text.';
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const ATTRIBUTE_VALUE = String.raw`(?:[^<>&\x22\x27]|${ATTRIBUTE_REFERENCE})*`;
const ID = `(?: id="${ATTRIBUTE_VALUE}")`;
const NAME = `(?: name="${ATTRIBUTE_VALUE}")`;
const ANCHOR_TARGET = `(?:${ID}${NAME}?|${NAME}${ID}?)`;
// Parse stray names so links to them can receive a broken-anchor finding.
const STRAY_NAME = `(?: name="(?:${ESCAPED_CHAR}|${ATTRIBUTE_REFERENCE})*")`;
const ELEMENT_ATTRS = `(?:${ID}|${ID}?${STRAY_NAME}|${STRAY_NAME}${ID})?`;
const ROW = new RegExp(`<tr${ELEMENT_ATTRS}><td data-block-id="(${ESCAPED})"${ELEMENT_ATTRS}`
  + `(?:(${CALLOUT_CELL}|${METRIC_CELL})|${QUOTE_CELL})?>`, 'y');
const CALLOUT = new RegExp(`(?:${TITLE}(${ESCAPED})</strong></p>)?<p${AUTO_DIR}>${ESCAPED}</p>${END_ROW}`, 'y');
const P_STYLE = [DESCRIPTION_STYLE, LEAD_STYLE].join('|');
const REF = /<span data-field-ref="([a-zA-Z0-9_.-]+)"><\/span>/y;
const CONTENT = new RegExp([
  String.raw`<(?<tag>h[1-6]|p)(?:${P_STYLE})?${ELEMENT_ATTRS}${AUTO_DIR}>(?<text>${ESCAPED})</\k<tag>>`,
  `<a(?: href="(?<href>${ATTRIBUTE_VALUE})"${ANCHOR_TARGET}?|${ANCHOR_TARGET})${AUTO_DIR}>${ESCAPED}</a>`,
  `<img src="(?<src>${ATTRIBUTE_VALUE})" alt="(?<alt>${ESCAPED})"${IMAGE_STYLE}${ELEMENT_ATTRS}>`,
  `${BUTTON_OPEN}<a href="(?<button>${ATTRIBUTE_VALUE})"${BUTTON_LINK}${AUTO_DIR}>(?<label>${ESCAPED})${BUTTON_CLOSE}`,
  chip(`(?<chip>${ATTRIBUTE_VALUE})`, `(?<word>${ESCAPED})`, AUTO_DIR),
].join('|'), 'y');

/** @param {string} value */
export const escape = (value) => value.toWellFormed().replace(/[<>&\x22\x27\r]/g, (char) => ENTITY[char]);
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}]/u.test(value);
/** @param {unknown} value @returns {value is string} */
export const isAnchorSlug = (value) =>
  typeof value === 'string' && value !== '' && !/[\s\x00-\x1f\x7f-\x9f]/u.test(value);

// An inbox button needs a destination outside the message; an in-message link is a chip.
export const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {string} url @param {boolean} link */
export function safeUrl(url, link) {
  if (!url || /[\s\\\x00-\x1f\x7f-\x9f]/u.test(url) || url.startsWith('//')) return false;
  if (/^https?:\/\//i.test(url)) return URL.canParse(url);
  if (isContactUrl(url)) return link && !!safeContactUrl(url);
  return !/^[^/?#]*:/.test(url);
}

// Root-relative paths and legacy bare paths both need a website to open them.
/** @param {unknown} href */
export function relativeMailUrl(href) {
  if (typeof href === 'string' && !href.startsWith('#') && !ABSOLUTE.test(href) && safeUrl(href, true)) return href;
}

function match(pattern, html, at) {
  pattern.lastIndex = at;
  return pattern.exec(html);
}

/** @param {string} tag @param {Map<string, number>} targets @param {string} path @param {Finding[]} findings */
function collectTargets(tag, targets, path, findings) {
  const anchor = tag.startsWith('<a ');
  const elementTargets = new Set();
  let strayName = false;
  for (const [, name, value] of tag.matchAll(/ ([a-z-]+)=\x22([^\x22]*)\x22/g)) {
    if (name === 'name' && !anchor) strayName = true;
    else if (name === 'id' || name === 'name') {
      const slug = decode(value);
      if (isAnchorSlug(slug)) elementTargets.add(slug);
      else findings.push({
        code: 'mail-anchor', path, message: `${name} needs a nonempty anchor value without whitespace or controls`,
      });
    }
  }
  for (const name of elementTargets) {
    const count = targets.get(name) ?? 0;
    targets.set(name, count + 1);
    if (count) findings.push({ code: 'duplicate-anchor', path, message: `Anchor "${name}" has multiple targets` });
  }
  return strayName;
}

/** @param {unknown} spec */
function expectedEntries(spec) {
  if (!isRecord(spec) || !Array.isArray(spec.entries) || !spec.entries.length) return;
  const entries = new Map();
  for (const entry of spec.entries) {
    const { id: key, boundFieldRefs, sourceType } = isRecord(entry) ? entry : {};
    if (!visible(key) || !Array.isArray(boundFieldRefs) || !visible(sourceType)) return;
    const id = key.toWellFormed();
    if (entries.has(id)) return;
    const refs = new Set(boundFieldRefs);
    if ([...refs].some((ref) => !fieldPath(ref)) || refs.size !== boundFieldRefs.length) return;
    entries.set(id, { refs, sourceType });
  }
  return entries;
}

/** @param {unknown} input @param {MailSpec} [expectedSpec] */
export function validateMailHtml(input, expectedSpec) {
  /** @type {Finding[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message */
  const invalid = (code, path, message) => {
    findings.push({ code, path, message });
    return { ok: false, findings };
  };
  const malformed = () => invalid('mail-markup', 'html', 'expected a Tier-1 mail table');
  // A message may open with its hidden preheader (mail-preheader.js); the table follows it.
  if (typeof input === 'string') input = input.replace(LEADING_PREHEADER, '');
  if (typeof input !== 'string' || !input.startsWith(OPEN) || !input.endsWith(CLOSE)) return malformed();
  const html = input.toWellFormed();
  const expected = expectedSpec === undefined ? undefined : expectedEntries(expectedSpec);
  if (expectedSpec !== undefined && !expected) return invalid('mail-spec', 'entries', 'expected a mail ledger');
  const order = expected && [...expected.keys()];
  const seen = new Set();
  /** @type {Map<string, number>} */ const targets = new Map();
  /** @type {{ fragment: string, path: string }[]} */ const links = [];
  let strayName = false;
  let at = OPEN.length;
  const columns = columnState();
  let previousRuled = false;
  while (at < html.length - CLOSE.length) {
    const from = at;
    at = readColumns(html, at, columns);
    if (at < 0) return malformed();
    // A callout gap spaces two ruled cells (callouts, quotes) in one stack, never across a column or band edge.
    if (at !== from) previousRuled = false;
    if (at >= html.length - CLOSE.length) break;
    const gap = html.startsWith(CALLOUT_GAP, at);
    if (gap) at += CALLOUT_GAP.length;
    const row = match(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]), callout = row[2] !== undefined, quote = row[0].endsWith(`${QUOTE_CELL}>`);
    if (gap && !(previousRuled && (callout || quote))) return malformed();
    previousRuled = callout || quote;
    const { refs: wanted, sourceType } = expected?.get(id) ?? {};
    // Only a callout's row and a quote's row have a cell of their own, and each has its own.
    const cell = callout ? 'callout' : quote ? 'quote' : undefined;
    if (sourceType !== undefined && cell !== ['callout', 'quote'].find((type) => type === sourceType))
      return malformed();
    const path = `rows[${seen.size}]`;
    if (!visible(id) || seen.has(id) || (order && order[seen.size] !== id))
      return invalid('mail-block-id', path, 'expected a unique block id in ledger order');
    seen.add(id);
    for (const tag of row[0].match(/<[^>]+>/g)) {
      if (collectTargets(tag, targets, path, findings)) strayName = true;
    }
    at += row[0].length;
    const refs = new Set();
    for (let ref; (ref = match(REF, html, at)); at += ref[0].length) {
      if (!fieldPath(ref[1]) || refs.has(ref[1]))
        return invalid('mail-field-ref', path, 'expected unique Document Field paths for the block');
      refs.add(ref[1]);
    }
    if (wanted && (wanted.size !== refs.size || [...wanted].some((ref) => !refs.has(ref))))
      return invalid('mail-field-ref', path, 'the block field markers differ from the expected Document Fields');

    if (callout) {
      const note = match(CALLOUT, html, at);
      // A title is drawn only when it has visible words, on every surface (block-words.js).
      if (!note || (note[1] !== undefined && !hasText(decode(note[1])))) return malformed();
      at += note[0].length;
      columns.rows++;
      continue;
    }

    while (!html.startsWith(END_ROW, at)) {
      const listEnd = readList(html, at);
      if (listEnd >= 0) {
        at = listEnd;
        continue;
      }
      const token = match(CONTENT, html, at);
      if (!token) return malformed();
      at += token[0].length;
      const { tag, text, src, alt, button, chip, word } = token.groups, label = token.groups.label ?? word;
      const href = token.groups.href ?? chip;
      const opening = token[0].slice(0, token[0].indexOf('>'));
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag?.startsWith('h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      // An empty alt marks a decorative image; alt of only spaces describes nothing.
      if (src !== undefined && alt !== '' && !visible(decode(alt)))
        return invalid('mail-alt', path, MISSING_ALT);
      if ((button ?? chip) !== undefined && !visible(decode(label)))
        return invalid('mail-link-label', path, 'a button needs nonempty text');
      const url = decode(button ?? href ?? src ?? '');
      if ((button !== undefined || href !== undefined || src !== undefined) && !safeUrl(url, src === undefined)) {
        // A link with no URL at all (an Action not given one yet) says so, rather than calling its URL disallowed.
        findings.push({ code: 'mail-url', path, message: url ? 'the URL is outside the allowed mail URL schemes'
          : 'the link has no URL yet; add one to send it in Email' });
      } else if (button !== undefined && !ABSOLUTE.test(url)) {
        findings.push({ code: 'mail-url', path, message: 'a button needs an absolute link' });
      } else if (href !== undefined && url.startsWith('#')) {
        const fragment = linkFragment(url);
        links.push({ fragment, path });
      }
    }
    // A page-top link keeps its row and markers even when it has no content.
    at += END_ROW.length;
    columns.rows++;
  }
  if (!seen.size || columns.count || at !== html.length - CLOSE.length) return malformed();
  if (expected && expected.size !== seen.size)
    return invalid('mail-block-id', 'entries', 'expected every block in the mail ledger');
  for (const { fragment, path } of links) {
    const count = anchorCount(targets, fragment);
    if (count === 0)
      findings.push({ code: 'broken-anchor', path, message: 'This link has no anchor target' });
    else if (count > 1)
      findings.push({ code: 'ambiguous-anchor', path, message: 'This link matches multiple anchors' });
  }
  if (strayName && !findings.length) return malformed();
  return { ok: findings.length === 0, findings };
}
