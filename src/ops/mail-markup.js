/// <reference lib="esnext.string" />
import { fieldPath, isRecord } from '../model/binding.js';
import { hasText } from '../model/block-words.js';
import { columnState, readColumns } from './mail-columns.js';
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ id: string, boundFieldRefs: string[], sourceType: string }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

export const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
export const CLOSE = '</tbody></table>';
export const END_ROW = '</td></tr>';
export const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
export const DESCRIPTION_STYLE = ' style="font-style: italic;"';
export const MISSING_ALT = 'A figure needs nonempty alt text.';
// Borders inherit the text color in dark mode.
export const CALLOUT_STYLE = 'padding: 12px 16px; border: 1px solid; border-left: 4px solid;';
export const CALLOUT_CELL = ` data-block-type="callout" style="${CALLOUT_STYLE}"`;
export const CALLOUT_GAP = '<tr><td height="12" style="font-size: 12px; line-height: 12px; '
  + 'mso-line-height-rule: exactly;">&nbsp;</td></tr>';
// Buttons are square as Web draws them and inherit text color in dark mode.
// The cell supplies padding for Outlook via mso-padding-alt.
export const BUTTON_FRAME = 'border: 2px solid;';
export const BUTTON_TEXT = 'display: inline-block; padding: 12px 24px; font-weight: bold;';
export const BUTTON_OPEN = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"' +
  ` style="margin: 16px 0;"><tr><td style="${BUTTON_FRAME} mso-padding-alt: 12px 24px;">`;
export const BUTTON_LINK = ` style="${BUTTON_TEXT} color: inherit; text-decoration: none;"`;
export const BUTTON_CLOSE = '</a></td></tr></table>';
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const ESCAPED_CHAR = String.raw`[^<>&"'\r\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]`;
const ESCAPED = `(?:${ESCAPED_CHAR}|&(?:lt|gt|amp|quot|#39|#13);)*`;
const ATTRIBUTE_VALUE = `(?:[^<>&"']|${ATTRIBUTE_REFERENCE})*`;
const ID = `(?: id="${ATTRIBUTE_VALUE}")`;
const NAME = `(?: name="${ATTRIBUTE_VALUE}")`;
const ANCHOR_TARGET = `(?:${ID}${NAME}?|${NAME}${ID}?)`;
// Parse stray names so links to them can receive a broken-anchor finding.
const STRAY_NAME = `(?: name="(?:${ESCAPED_CHAR}|${ATTRIBUTE_REFERENCE})*")`;
const ELEMENT_ATTRS = `(?:${ID}|${ID}?${STRAY_NAME}|${STRAY_NAME}${ID})?`;
const ROW = new RegExp(`<tr${ELEMENT_ATTRS}><td data-block-id="(${ESCAPED})"${ELEMENT_ATTRS}(${CALLOUT_CELL})?>`,
  'y');
const CALLOUT = new RegExp(`(?:<p><strong>(${ESCAPED})</strong></p>)?<p>${ESCAPED}</p>${END_ROW}`, 'y');
const REF = /<span data-field-ref="([a-zA-Z0-9_.-]+)"><\/span>/y;
// Both link forms allow only their listed attributes. The preview controls link targets.
const CONTENT = new RegExp([
  String.raw`<(?<tag>h[1-6]|p)(?:${DESCRIPTION_STYLE})?${ELEMENT_ATTRS}>(?<text>${ESCAPED})</\k<tag>>`,
  `<a(?: href="(?<href>${ATTRIBUTE_VALUE})"${ANCHOR_TARGET}?|${ANCHOR_TARGET})>${ESCAPED}</a>`,
  `<img src="(?<src>${ATTRIBUTE_VALUE})" alt="(?<alt>${ESCAPED})"${IMAGE_STYLE}${ELEMENT_ATTRS}>`,
  `${BUTTON_OPEN}<a href="(?<button>${ATTRIBUTE_VALUE})"${BUTTON_LINK}>(?<label>${ESCAPED})${BUTTON_CLOSE}`,
].join('|'), 'y');
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

/** @param {string} value */
export const escape = (value) => value.toWellFormed().replace(/[<>&"'\r]/g, (char) => ENTITY[char]);
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}]/u.test(value);
/** @param {unknown} value @returns {value is string} */
export const isAnchorSlug = (value) =>
  typeof value === 'string' && value !== '' && !/[\s\x00-\x1f\x7f-\x9f]/u.test(value);

// The links a button can carry: a reader opens them from an inbox, where a relative or in-page link goes nowhere.
export const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {string} url @param {boolean} link */
function safeUrl(url, link) {
  if (!url || /[\s\\\x00-\x1f\x7f-\x9f]/u.test(url) || url.startsWith('//')) return false;
  if (/^https?:\/\//i.test(url)) return URL.canParse(url);
  if (link && /^(?:mailto|tel):[^:]/i.test(url)) return URL.canParse(url);
  return !/^[^/?#]*:/.test(url);
}

function match(pattern, html, at) {
  pattern.lastIndex = at;
  return pattern.exec(html);
}

/** @param {string} tag @param {Map<string, number>} targets @param {string} path @param {Finding[]} findings
 */
function collectTargets(tag, targets, path, findings) {
  const anchor = tag.startsWith('<a ');
  const elementTargets = new Set();
  let strayName = false;
  for (const [, name, value] of tag.matchAll(/ ([a-z-]+)="([^"]*)"/g)) {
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

/** @param {string} fragment */
function decodeFragment(fragment) {
  const bytes = UTF8_ENCODER.encode(fragment);
  let length = 0;
  for (let index = 0; index < bytes.length; index++) {
    let byte = bytes[index];
    if (byte === 0x25 && index + 2 < bytes.length) {
      const hex = String.fromCharCode(bytes[index + 1], bytes[index + 2]);
      if (/^[0-9a-f]{2}$/i.test(hex)) {
        byte = Number.parseInt(hex, 16);
        index += 2;
      }
    }
    bytes[length++] = byte;
  }
  return UTF8_DECODER.decode(bytes.subarray(0, length));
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
  let previousCallout = false;
  while (at < html.length - CLOSE.length) {
    const from = at;
    at = readColumns(html, at, columns);
    if (at < 0) return malformed();
    // A callout gap spaces two callouts in one stack, never across a column or band edge.
    if (at !== from) previousCallout = false;
    if (at >= html.length - CLOSE.length) break;
    const gap = html.startsWith(CALLOUT_GAP, at);
    if (gap) at += CALLOUT_GAP.length;
    const row = match(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]), callout = row[2] !== undefined;
    if (gap && !(previousCallout && callout)) return malformed();
    previousCallout = callout;
    const { refs: wanted, sourceType } = expected?.get(id) ?? {};
    if (sourceType !== undefined && callout !== (sourceType === 'callout')) return malformed();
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

    for (let token; (token = match(CONTENT, html, at)); at += token[0].length) {
      const { tag, text, href, src, alt, button, label } = token.groups;
      const opening = token[0].slice(0, token[0].indexOf('>'));
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag?.startsWith('h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      if (src !== undefined && !visible(decode(alt)))
        return invalid('mail-alt', path, MISSING_ALT);
      if (button !== undefined && !visible(decode(label)))
        return invalid('mail-link-label', path, 'a button needs nonempty text');
      const url = decode(button ?? href ?? src ?? '');
      if ((button !== undefined || href !== undefined || src !== undefined) && !safeUrl(url, src === undefined)) {
        findings.push({ code: 'mail-url', path, message: 'the URL is outside the allowed mail URL schemes' });
      } else if (button !== undefined && !ABSOLUTE.test(url)) {
        findings.push({ code: 'mail-url', path, message: 'a button needs an absolute link' });
      } else if (href !== undefined && url.startsWith('#')) {
        const fragment = new URL(url, 'about:blank').hash.slice(1);
        links.push({ fragment, path });
      }
    }
    // A row may be empty: a block a message leaves out (a page-top link) keeps its row, anchor and field markers.
    if (!html.startsWith(END_ROW, at)) return malformed();
    at += END_ROW.length;
    columns.rows++;
  }
  if (!seen.size || columns.count || at !== html.length - CLOSE.length) return malformed();
  if (expected && expected.size !== seen.size)
    return invalid('mail-block-id', 'entries', 'expected every block in the mail ledger');
  for (const { fragment, path } of links) {
    // HTML tries the URL spelling before the percent-decoded one.
    const count = targets.get(fragment) ?? targets.get(decodeFragment(fragment)) ?? 0;
    if (count === 0)
      findings.push({ code: 'broken-anchor', path, message: 'This link has no anchor target' });
    else if (count > 1)
      findings.push({ code: 'ambiguous-anchor', path, message: 'This link matches multiple anchors' });
  }
  if (strayName && !findings.length) return malformed();
  return { ok: findings.length === 0, findings };
}
