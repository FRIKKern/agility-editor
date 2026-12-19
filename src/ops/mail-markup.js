/// <reference lib="esnext.string" />
// Built-ins are taken at load (mail-markup-text.js) and the ledger is read as own data (mail-markup-read.js): page
// code that replaces a String, RegExp, Map, Set or Array member, or plants an Object.prototype key, changes no check.
import { fieldPath } from '../model/binding.js';
import { isContactUrl, safeContactUrl } from '../model/page-url.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, CALLOUT_CELL, chip, QUOTE_CELL } from './mail-cells.js';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { columnState, readColumns } from './mail-columns.js';
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';
import { anchorCount, linkFragment } from './mail-fragments.js';
import { LEAD_ACTION, LEAD_INTRO, LEAD_STYLE, LEAD_TITLE } from './mail-lead.js';
import { readList } from './mail-list-style.js';
import { calloutFits, METRIC_CELL, TITLE } from './mail-metric.js';
import { AUTO_DIR, ESCAPED, ESCAPED_CHAR, LEADING_PREHEADER } from './mail-preheader.js';
import { collectTargets, isAnchorSlug } from './mail-markup-anchors.js';
import { readMailLedger } from './mail-markup-read.js';
import { add, apply, cut, ends, escape, find, holds, mapAt, matches, newMap, newSet, put, run, sizeOf, starts,
  wellFormed } from './mail-markup-text.js';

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

const canParse = URL.canParse;
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}]/u;
const UNSAFE_URL = /[\s\\\x00-\x1f\x7f-\x9f]/u, WEB = /^https?:\/\//i, SCHEME = /^[^/?#]*:/;
const TAG = /<[^>]+>/g;
export { escape, isAnchorSlug };
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && matches(VISIBLE, value);

// An inbox button needs a destination outside the message; an in-message link is a chip.
export const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {string} url @param {boolean} link */
export function safeUrl(url, link) {
  if (typeof url !== 'string' || !url || matches(UNSAFE_URL, url) || starts(url, '//')) return false;
  if (matches(WEB, url)) return apply(canParse, undefined, [url]);
  if (isContactUrl(url)) return link && !!safeContactUrl(url);
  return !matches(SCHEME, url);
}

// Root-relative paths and legacy bare paths both need a website to open them.
/** @param {unknown} href */
export function relativeMailUrl(href) {
  if (typeof href === 'string' && !starts(href, '#') && !matches(ABSOLUTE, href) && safeUrl(href, true)) return href;
}

/** @param {unknown} input @param {MailSpec} [expectedSpec] */
export function validateMailHtml(input, expectedSpec) {
  /** @type {Finding[]} */ const findings = [];
  /** @param {string} code @param {string} path @param {string} message */
  const invalid = (code, path, message) => {
    put(findings, { code, path, message });
    return { ok: false, findings };
  };
  const malformed = () => invalid('mail-markup', 'html', 'expected a Tier-1 mail table');
  // A message may open with its hidden preheader (mail-preheader.js); the table follows it.
  if (typeof input !== 'string') return malformed();
  const lead = run(LEADING_PREHEADER, input), table = lead === null ? input : cut(input, lead[0].length);
  if (!starts(table, OPEN) || !ends(table, CLOSE)) return malformed();
  const html = wellFormed(table);
  const expected = expectedSpec === undefined ? undefined : readMailLedger(expectedSpec);
  if (expectedSpec !== undefined && !expected) return invalid('mail-spec', 'entries', 'expected a mail ledger');
  const order = expected?.order;
  /** @type {Set<string>} */ const seen = newSet();
  /** @type {Map<string, number>} */ const targets = newMap();
  /** @type {{ __proto__: null, fragment: string, path: string }[]} */ const links = [];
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
    const gap = starts(html, CALLOUT_GAP, at);
    if (gap) at += CALLOUT_GAP.length;
    const row = run(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]), callout = row[2] !== undefined, quote = ends(row[0], `${QUOTE_CELL}>`);
    if (gap && !(previousRuled && (callout || quote))) return malformed();
    previousRuled = callout || quote;
    const want = expected && mapAt(expected.byId, id), wanted = want?.refs, sourceType = want?.sourceType;
    // Only a callout's row and a quote's row have a cell of their own, and each has its own.
    const cell = callout ? 'callout' : quote ? 'quote' : undefined;
    const ruled = sourceType === 'callout' || sourceType === 'quote' ? sourceType : undefined;
    if (sourceType !== undefined && cell !== ruled)
      return malformed();
    const index = sizeOf(seen), path = `rows[${index}]`;
    // An extra row is refused at the ledger's end: no index past it is read, so no prototype supplies an id.
    if (!visible(id) || holds(seen, id) || (order && (index >= order.length || order[index] !== id)))
      return invalid('mail-block-id', path, 'expected a unique block id in ledger order');
    add(seen, id);
    for (let tag = run(TAG, row[0], 0); tag !== null; tag = run(TAG, row[0])) {
      if (collectTargets(tag[0], targets, path, findings)) strayName = true;
    }
    at += row[0].length;
    /** @type {Set<string>} */ const refs = newSet();
    /** @type {string[]} */ const found = [];
    for (let ref; (ref = run(REF, html, at)); at += ref[0].length) {
      if (!fieldPath(ref[1]) || holds(refs, ref[1]))
        return invalid('mail-field-ref', path, 'expected unique Document Field paths for the block');
      add(refs, ref[1]);
      put(found, ref[1]);
    }
    // No marker repeats, so as many markers as wanted, each one wanted, are the same references.
    if (wanted && (sizeOf(wanted) !== found.length || !every(found, wanted)))
      return invalid('mail-field-ref', path, 'the block field markers differ from the expected Document Fields');

    if (callout) {
      const note = run(CALLOUT, html, at);
      if (!note || !calloutFits(note, row[2])) return malformed();
      at += note[0].length;
      columns.rows++;
      continue;
    }

    while (!starts(html, END_ROW, at)) {
      const listEnd = readList(html, at);
      if (listEnd >= 0) {
        at = listEnd;
        continue;
      }
      const token = run(CONTENT, html, at);
      if (!token) return malformed();
      at += token[0].length;
      const { tag, text, src, alt, button, chip, word } = token.groups, label = token.groups.label ?? word;
      const href = token.groups.href ?? chip;
      const opening = cut(token[0], 0, find(token[0], '>'));
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag !== undefined && starts(tag, 'h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      // An empty alt marks a decorative image; alt of only spaces describes nothing.
      if (src !== undefined && alt !== '' && !visible(decode(alt)))
        return invalid('mail-alt', path, MISSING_ALT);
      if ((button ?? chip) !== undefined && !visible(decode(label)))
        return invalid('mail-link-label', path, 'a button needs nonempty text');
      const url = decode(button ?? href ?? src ?? '');
      if ((button !== undefined || href !== undefined || src !== undefined) && !safeUrl(url, src === undefined)) {
        // A link with no URL at all (an Action not given one yet) says so, rather than calling its URL disallowed.
        put(findings, { code: 'mail-url', path, message: url ? 'the URL is outside the allowed mail URL schemes'
          : 'the link has no URL yet; add one to send it in Email' });
      } else if (button !== undefined && !matches(ABSOLUTE, url)) {
        put(findings, { code: 'mail-url', path, message: 'a button needs an absolute link' });
      } else if (href !== undefined && starts(url, '#')) {
        put(links, { __proto__: null, fragment: linkFragment(url), path });
      }
    }
    // A page-top link keeps its row and markers even when it has no content.
    at += END_ROW.length;
    columns.rows++;
  }
  if (!sizeOf(seen) || columns.count || at !== html.length - CLOSE.length) return malformed();
  if (expected && expected.order.length !== sizeOf(seen))
    return invalid('mail-block-id', 'entries', 'expected every block in the mail ledger');
  for (let i = 0; i < links.length; i++) {
    const { fragment, path } = links[i], count = anchorCount(targets, fragment);
    if (count === 0)
      put(findings, { code: 'broken-anchor', path, message: 'This link has no anchor target' });
    else if (count > 1)
      put(findings, { code: 'ambiguous-anchor', path, message: 'This link matches multiple anchors' });
  }
  if (strayName && !findings.length) return malformed();
  return { ok: findings.length === 0, findings };
}

/** Whether `wanted` holds every item. @param {string[]} items @param {Set<string>} wanted */
function every(items, wanted) {
  for (let i = 0; i < items.length; i++) if (!holds(wanted, items[i])) return false;
  return true;
}
