/// <reference lib="esnext.string" />
// Built-ins are taken at load (mail-markup-text.js) and the ledger is read as own data (mail-markup-read.js): page
// code that replaces a String, RegExp, Map, Set or Array member, or plants an Object.prototype key, changes no check.
import { pictureId } from './mail-attachments.js';
import { LEAD_ACTION, LEAD_INTRO, LEAD_TITLE } from './mail-lead.js';
import { calloutFits } from './mail-metric.js';
import { ARTICLE, CALLOUT, CHECKPOINT, CLOSE, END_ROW, OPEN, REF } from './mail-patterns.js';
import { LEADING_PREHEADER } from './mail-preheader.js';
import { CALLOUT_GAP, COLUMN_GAP, NUMBERS_GAP, PICTURE_ROW } from './mail-callout-gap.js';
import { columnState, readColumns } from './mail-columns-check.js';
import { decode } from './mail-entities.js';
import { readList } from './mail-list-style.js';
import { ABSOLUTE, collectTargets, isAnchorSlug, linkFindings, noteLink, relativeMailUrl, safeUrl }
  from './mail-markup-anchors.js';
import { fieldPath, readMailLedger } from './mail-markup-read.js';
import { add, cut, ends, escape, find, holds, mapAt, matches, newMap, newSet, put, run, sizeOf, starts, wellFormed }
  from './mail-markup-text.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ id: string, boundFieldRefs: string[], sourceType: string }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

export { CLOSE, END_ROW, OPEN, CODE_STYLE, DESCRIPTION_STYLE, IMAGE_STYLE } from './mail-patterns.js';
export { CALLOUT_GAP, LEAD_ACTION, LEAD_INTRO, LEAD_TITLE };
export const MISSING_ALT = 'A figure needs nonempty alt text.';
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}]/u;
const INLINE = /<a href="([^"]*)">/g;
const TAG = /<[^>]+>/g;
// The URL checks live with the anchor checks (mail-markup-anchors.js); these names stay exported here.
export { ABSOLUTE, escape, isAnchorSlug, relativeMailUrl, safeUrl };
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && matches(VISIBLE, value);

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
  if (!ends(table, CLOSE)) return malformed();
  const article = starts(table, ARTICLE.open);
  if (!article && !starts(table, OPEN)) return malformed();
  const { ROW, CONTENT, quoteCell } = article ? ARTICLE : CHECKPOINT;
  const html = wellFormed(table);
  const expected = expectedSpec === undefined ? undefined : readMailLedger(expectedSpec);
  if (expectedSpec !== undefined && !expected) return invalid('mail-spec', 'entries', 'expected a mail ledger');
  const order = expected?.order;
  /** @type {Set<string>} */ const seen = newSet();
  /** @type {Map<string, number>} */ const targets = newMap();
  /** @type {{ __proto__: null, fragment: string, path: string }[]} */ const links = [];
  let strayName = false;
  let at = article ? ARTICLE.open.length : OPEN.length, pictures = 0;
  const columns = columnState();
  let previousRuled = false, previousPicture = false;
  while (at < html.length - CLOSE.length) {
    const from = at;
    at = readColumns(html, at, columns);
    if (at < 0) return malformed();
    // A gap spaces two ruled cells (callouts, quotes), or a picture and what is under it, in one stack: never across a
    // column's or a band's edge.
    if (at !== from) previousRuled = previousPicture = false;
    if (at >= html.length - CLOSE.length) break;
    // A column's own space stands between two rows of the mail itself: beside each other, columns carry theirs.
    let wide = starts(html, COLUMN_GAP, at) || starts(html, NUMBERS_GAP, at);
    if (wide && (columns.count || !sizeOf(seen))) return malformed();
    if (wide) at += COLUMN_GAP.length;
    // The space over a row of columns comes before it.
    const over = !wide && !columns.count && sizeOf(seen) > 0 && starts(html, CALLOUT_GAP, at) ? CALLOUT_GAP.length : 0;
    if (wide || over) {
      const open = readColumns(html, at + over, columns);
      if (open < 0) return malformed();
      if (open !== at + over) [at, wide, previousRuled, previousPicture] = [open, true, false, false];
    }
    const gap = !wide && starts(html, CALLOUT_GAP, at);
    if (gap) at += CALLOUT_GAP.length;
    const row = run(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]), callout = row[2] !== undefined, quote = ends(row[0], `${quoteCell}>`);
    if (gap && !(previousRuled && (callout || quote)) && !(previousPicture && run(PICTURE_ROW, html, at)))
      return malformed();
    previousRuled = callout || quote;
    previousPicture = false;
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
      previousPicture = false;
      if (listEnd >= 0) {
        at = listEnd;
        continue;
      }
      const token = run(CONTENT, html, at);
      if (!token) return malformed();
      at += token[0].length;
      const { tag, text, src, alt, button, chip, word } = token.groups, label = token.groups.label ?? word;
      previousPicture = src !== undefined;
      const href = token.groups.href ?? chip;
      if (starts(token[0], '<p')) for (let a = run(INLINE, token[0], 0); a; a = run(INLINE, token[0])) {
        const address = decode(a[1]);
        if (!safeUrl(address, true)) return invalid('mail-url', path, 'Invalid inline URL');
        if (starts(address, '#')) noteLink(links, address, path);
      }
      const opening = cut(token[0], 0, find(token[0], '>'));
      if (ends(opening, ' data-rich="true" dir="auto"') && find(token[0], '\n') >= 0) return malformed();
      if (collectTargets(opening, targets, path, findings)) strayName = true;
      if (tag !== undefined && starts(tag, 'h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      // An empty alt marks a decorative image; alt of only spaces describes nothing.
      if (src !== undefined && alt !== '' && !visible(decode(alt)))
        return invalid('mail-alt', path, MISSING_ALT);
      if ((button ?? chip) !== undefined && !visible(decode(label)))
        return invalid('mail-link-label', path, 'a button needs nonempty text');
      const url = decode(button ?? href ?? src ?? '');
      if (article && src === 'cid:' + pictureId(pictures)) {
        pictures++;
      } else if ((button ?? href ?? src) !== undefined && !safeUrl(url, src === undefined)) {
        // A link with no URL at all (an Action not given one yet) says so, rather than calling its URL disallowed.
        put(findings, { code: 'mail-url', path, message: url ? 'the URL is outside the allowed mail URL schemes'
          : 'the link has no URL yet; add one to send it in Email' });
      } else if (button !== undefined && !matches(ABSOLUTE, url)) {
        put(findings, { code: 'mail-url', path, message: 'a button needs an absolute link' });
      } else if (href !== undefined && starts(url, '#') && !(article && chip && url === '#')) {
        noteLink(links, url, path);
      }
    }
    // A page-top link keeps its row and markers even when it has no content.
    at += END_ROW.length;
    columns.rows++;
  }
  if (!sizeOf(seen) || columns.count || at !== html.length - CLOSE.length) return malformed();
  if (expected && expected.order.length !== sizeOf(seen))
    return invalid('mail-block-id', 'entries', 'expected every block in the mail ledger');
  linkFindings(links, targets, findings);
  if (strayName && !findings.length) return malformed();
  return { ok: findings.length === 0, findings };
}

/** Whether `wanted` holds every item. @param {string[]} items @param {Set<string>} wanted */
function every(items, wanted) {
  for (let i = 0; i < items.length; i++) if (!holds(wanted, items[i])) return false;
  return true;
}
