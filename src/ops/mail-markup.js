/// <reference lib="esnext.string" />
import { fieldPath, isRecord } from '../model/binding.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ id: string, boundFieldRefs: string[] }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

export const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
export const CLOSE = '</tbody></table>';
export const END_ROW = '</td></tr>';
export const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const CHAR = new Map(Object.entries(ENTITY).map(([char, entity]) => [entity, char]));
const ENTITIES = '&(?:lt|gt|amp|quot|#39|#13);';
const ESCAPED = String.raw`(?:[^<>&"'\r\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|${ENTITIES})*`;
// Recognize URL and anchor attributes so validation can report invalid values alongside other findings.
const ATTRIBUTE_VALUE = `(?:[^<>&"']|${ENTITIES})*`;
// Match complete tokens in the allowlisted table grammar.
const ID = `(?: id="${ATTRIBUTE_VALUE}")`;
const NAME = `(?: name="${ATTRIBUTE_VALUE}")`;
const ANCHOR_TARGET = `(?:${ID}${NAME}?|${NAME}${ID}?)`;
// Recognize stray names during parsing so a link to one can receive a broken-anchor finding.
const STRAY_NAME = `(?: name="${ESCAPED}")`;
const ELEMENT_ATTRS = `(?:${ID}|${ID}?${STRAY_NAME}|${STRAY_NAME}${ID})?`;
const ROW = new RegExp(`<tr${ELEMENT_ATTRS}><td data-block-id="(${ESCAPED})"${ELEMENT_ATTRS}>`, 'y');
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
const decode = (value) => value.replace(/&(?:lt|gt|amp|quot|#39|#13);/g, (entity) => CHAR.get(entity));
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
    entries.set(id, refs);
  }
  return entries;
}

/** Validate the renderer's allowed markup and, when supplied, the transform ledger's block order and field markers.
 * @param {unknown} input @param {MailSpec} [expectedSpec] @returns {{ ok: boolean, findings: Finding[] }}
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
    const id = decode(row[1]);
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
    const wanted = expected?.get(id);
    if (wanted && (wanted.size !== refs.size || [...wanted].some((ref) => !refs.has(ref))))
      return invalid('mail-field-ref', path, 'the block field markers differ from the expected Document Fields');

    const contentStart = at;
    for (let token; (token = match(CONTENT, html, at)); at += token[0].length) {
      const { tag, text, href, src, alt } = token.groups;
      const opening = token[0].slice(0, token[0].indexOf('>'));
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag?.startsWith('h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      if (src !== undefined && !visible(decode(alt)))
        return invalid('mail-alt', path, 'a figure needs nonempty alt text');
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
    // HTML tries the URL-serialized fragment before its percent-decoded spelling.
    const count = targets.get(fragment) ?? targets.get(decodeFragment(fragment)) ?? 0;
    if (count === 0)
      findings.push({ code: 'broken-anchor', path, message: 'This link has no anchor target' });
    else if (count > 1)
      findings.push({ code: 'ambiguous-anchor', path, message: 'This link matches multiple anchors' });
  }
  if (strayName && !findings.length) return malformed();
  return { ok: findings.length === 0, findings };
}
