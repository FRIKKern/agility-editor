/// <reference lib="esnext.string" />
import { fieldPath, isRecord } from '../model/binding.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ id: string, boundFieldRefs: string[], sourceType?: string }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

export const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
export const CLOSE = '</tbody></table>';
export const END_ROW = '</td></tr>';
export const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
export const MISSING_ALT = 'A figure needs nonempty alt text.';
// Uncolored borders follow the text in dark mode.
export const BLOCK_MARGIN = 'margin-block: 1em;';
export const CALLOUT_STYLE = `${BLOCK_MARGIN} padding: 12px 16px; border: 1px solid; border-left: 4px solid;`;
export const CALLOUT_CELL = ` data-block-type="callout" style="${CALLOUT_STYLE}"`;
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const NAMED_REFERENCES = {
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'",
  Tab: '\t', NewLine: '\n', nbsp: '\u00a0', NonBreakingSpace: '\u00a0',
  ensp: '\u2002', emsp: '\u2003', emsp13: '\u2004', emsp14: '\u2005', numsp: '\u2007', puncsp: '\u2008',
  thinsp: '\u2009', ThinSpace: '\u2009', hairsp: '\u200a', VeryThinSpace: '\u200a',
  MediumSpace: '\u205f', ThickSpace: '\u205f\u200a', ZeroWidthSpace: '\u200b', zwnj: '\u200c', zwj: '\u200d',
  colon: ':', sol: '/', bsol: '\\', num: '#', percnt: '%', period: '.', quest: '?', equals: '=', semi: ';',
  commat: '@', plus: '+', comma: ',', lpar: '(', rpar: ')', excl: '!', dollar: '$', lowbar: '_',
  copy: '©', COPY: '©', reg: '®', REG: '®', trade: '™', TRADE: '™', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  cent: '¢', pound: '£', euro: '€', yen: '¥', middot: '·', bull: '•', deg: '°', times: '×', divide: '÷',
};
// Legacy Windows-1252 remapping for numeric character references.
const C1_REPLACEMENTS = new Map([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020],
  [0x87, 0x2021], [0x88, 0x02c6], [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152],
  [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022],
  [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a],
  [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);
const ESCAPED_CHAR = String.raw`[^<>&"'\r\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]`;
const ESCAPED = `(?:${ESCAPED_CHAR}|&(?:lt|gt|amp|quot|#39|#13);)*`;
const ATTRIBUTE_REFERENCE = `&(?:#[0-9]+|#[xX][0-9a-fA-F]+|${Object.keys(NAMED_REFERENCES).join('|')});`;
const REFERENCES = new RegExp(ATTRIBUTE_REFERENCE, 'g');
const ATTRIBUTE_VALUE = `(?:[^<>&"']|${ATTRIBUTE_REFERENCE})*`;
const ID = `(?: id="${ATTRIBUTE_VALUE}")`;
const NAME = `(?: name="${ATTRIBUTE_VALUE}")`;
const ANCHOR_TARGET = `(?:${ID}${NAME}?|${NAME}${ID}?)`;
// Parse stray names so links to them can receive a broken-anchor finding.
const STRAY_NAME = `(?: name="(?:${ESCAPED_CHAR}|${ATTRIBUTE_REFERENCE})*")`;
const ELEMENT_ATTRS = `(?:${ID}|${ID}?${STRAY_NAME}|${STRAY_NAME}${ID})?`;
const ROW = new RegExp(`<tr${ELEMENT_ATTRS}><td data-block-id="(${ESCAPED})"${ELEMENT_ATTRS}(${CALLOUT_CELL})?>`,
  'y');
const CALLOUT = new RegExp(`(?:<p><strong>(?=[^<])${ESCAPED}</strong></p>)?<p>${ESCAPED}</p>${END_ROW}`, 'y');
const REF = /<span data-field-ref="([a-zA-Z0-9_.-]+)"><\/span>/y;
const CONTENT = new RegExp([
  String.raw`<(?<tag>h[1-6]|p)${ELEMENT_ATTRS}>(?<text>${ESCAPED})</\k<tag>>`,
  `<a(?: href="(?<href>${ATTRIBUTE_VALUE})"${ANCHOR_TARGET}?|${ANCHOR_TARGET})>${ESCAPED}</a>`,
  `<img src="(?<src>${ATTRIBUTE_VALUE})" alt="(?<alt>${ESCAPED})"${IMAGE_STYLE}${ELEMENT_ATTRS}>`,
].join('|'), 'y');
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

/** @param {string} value */
export const escape = (value) => value.toWellFormed().replace(/[<>&"'\r]/g, (char) => ENTITY[char]);
/** @param {string} value */
const decode = (value) => value.replace(REFERENCES, (reference) => {
  if (reference[1] !== '#') return NAMED_REFERENCES[reference.slice(1, -1)];
  const hex = reference[2] === 'x' || reference[2] === 'X';
  const point = Number.parseInt(reference.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
  if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '\ufffd';
  return String.fromCodePoint(C1_REPLACEMENTS.get(point) ?? point);
});
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}]/u.test(value);
/** @param {unknown} value @returns {value is string} */
export const isAnchorSlug = (value) =>
  typeof value === 'string' && value !== '' && !/[\s\x00-\x1f\x7f-\x9f]/u.test(value);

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

/** Validate targets, count each element once per target and flag stray names.
 * @param {string} tag @param {Map<string, number>} targets @param {string} path @param {Finding[]} findings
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

/** Percent-decode the UTF-8 bytes once, keeping malformed escapes literal. @param {string} fragment */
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
    if (!isRecord(entry) || !visible(entry.id) || !Array.isArray(entry.boundFieldRefs)) return;
    const id = entry.id.toWellFormed();
    if (entries.has(id)) return;
    const refs = new Set(entry.boundFieldRefs);
    if ([...refs].some((ref) => !fieldPath(ref)) || refs.size !== entry.boundFieldRefs.length) return;
    entries.set(id, { refs, sourceType: entry.sourceType });
  }
  return entries;
}

/** Validate mail markup and the optional transform ledger.
 * @param {unknown} input @param {MailSpec} [expectedSpec]
 */
export function validateMailHtml(input, expectedSpec) {
  /** @type {Finding[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message */
  const invalid = (code, path, message) => {
    findings.push({ code, path, message });
    return { ok: false, findings };
  };
  const malformed = () => invalid('mail-markup', 'html', 'expected a single-column Tier-1 mail table');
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
  while (at < html.length - CLOSE.length) {
    const row = match(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]), callout = row[2] !== undefined;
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
      if (!note) return malformed();
      at += note[0].length;
      continue;
    }

    const contentStart = at;
    for (let token; (token = match(CONTENT, html, at)); at += token[0].length) {
      const { tag, text, href, src, alt } = token.groups;
      const opening = token[0].slice(0, token[0].indexOf('>'));
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag?.startsWith('h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      if (src !== undefined && !visible(decode(alt)))
        return invalid('mail-alt', path, MISSING_ALT);
      const url = decode(href ?? src ?? '');
      if ((href !== undefined || src !== undefined) && !safeUrl(url, href !== undefined)) {
        findings.push({ code: 'mail-url', path, message: 'the URL is outside the allowed mail URL schemes' });
      } else if (href !== undefined && url.startsWith('#')) {
        const fragment = new URL(url, 'about:blank').hash.slice(1);
        links.push({ fragment, path });
      }
    }
    if (at === contentStart || !html.startsWith(END_ROW, at)) return malformed();
    at += END_ROW.length;
  }
  if (!seen.size || at !== html.length - CLOSE.length) return malformed();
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
