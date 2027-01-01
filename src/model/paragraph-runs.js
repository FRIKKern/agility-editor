import { safeActionUrl } from './page-url.js';
import { isList, ownList, ownRecord } from './own-data.js';

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const apply = Reflect.apply, segment = graphemes.segment, containing = graphemes.segment('').containing;

/** `link`: what else a link says, such as its `title`, as JSON, and the address it says it about. It goes with that
 * address alone, so it is back when the address is.
 * @typedef {{ text: string, italic?: boolean, href?: string, link?: { href: string, says: string } }} Run */

/** What a saved link can hold of `link`: a function, or a value without an end, is left out.
 * @param {Record<string, unknown>} link */
const saysOf = (link) => JSON.stringify(Object.fromEntries(Object.entries(link).filter(([, value]) => {
  try { return JSON.stringify(value) !== undefined; } catch { return false; }
})));
/** What the run's link says about the address it has now. @param {Run} run */
const says = ({ href, link }) => link && link.href === href ? link.says : '{}';

/** @typedef {{ readOnly: true, checkPlain?: () => void }} Reading */

/** Only readers may skip unknown marks and bad addresses. Never flatten an unsupported document on edit.
 * @param {unknown} value @param {Reading} [reading] @returns {Run[] | undefined} */
export function paragraphRuns(value, reading) {
  const blocks = ownList(ownRecord(value).blocks);
  if (blocks.length !== 1) return;
  const block = ownRecord(blocks.items[0]);
  const single = block.type === 'text';
  if (!single && block.type !== 'paragraph') return;
  const content = single ? blocks : ownList(block.content);
  if (content.length !== content.items.length) return;
  // If the plain reader takes other words first, keep that fallback when a mark is skipped.
  let other = block.heading != null || block.text != null || isList(block.blocks), skipped = false;
  /** @type {Run[]} */ const runs = [];
  for (let i = 0; i < content.length; i++) {
    const item = single ? block : ownRecord(content.items[i]);
    const { text } = item, marks = ownList(item.marks ?? []);
    if (item.type !== 'text' || typeof text !== 'string') return;
    if (marks.length !== marks.items.length) return single && reading?.readOnly ? [{ text }] : undefined;
    // The editor writes just these three keys on a text run.
    if (!reading && !only(item, ['type', 'text', 'marks'])) return;
    other ||= item.heading != null || isList(item.blocks);
    /** @type {Run} */ const run = { text };
    for (let j = 0; j < marks.length; j++) {
      const { type, href, ...link } = ownRecord(marks.items[j]);
      if (type === 'italic') run.italic = true;
      else if (type === 'link' && safeActionUrl(href)) {
        run.href = safeActionUrl(href);
        if (!reading) run.link = { href: run.href, says: saysOf(link) };
      } else if (reading?.readOnly === true) skipped = true;
      else return;
    }
    runs.push(run);
  }
  // A text block already read as its own words, with no boundary between runs to check.
  if (skipped && !single) {
    if (other || !runs.some(run => run.italic || run.href)) return;
    // Before the join below: words over a reader's limit are refused, not joined.
    reading.checkPlain?.();
    // Only recover formatting if every run starts between whole characters, even across empty runs.
    let joined = '';
    for (let i = 0; i < runs.length; i++) joined += runs[i].text;
    const parts = apply(segment, graphemes, [joined]);
    for (let i = 0, at = 0; i < runs.length; i++) {
      const text = runs[i].text;
      if (at && text && apply(containing, parts, [at]).index !== at) return;
      at += text.length;
    }
  }
  return runs;
}

const only = (/** @type {Record<string, unknown>} */ item, /** @type {string[]} */ keys) =>
  Object.keys(item).every(key => keys.includes(key));

/** One paragraph the editor can write back. Only the form writes links, including their saved attributes.
 * @param {unknown} value @returns {Run[] | undefined} */
export function boxRuns(value, links = false) {
  const doc = ownRecord(value), blocks = ownList(doc.blocks), block = ownRecord(blocks.items[0]);
  if (!only(doc, ['blocks'])) return;
  if (block.type !== 'text' && !only(block, ['type', 'content'])) return;
  // paragraphRuns checks the keys on each text run, including a text block on its own.
  const runs = paragraphRuns(value);
  if (!runs) return;
  const content = block.type === 'text' ? blocks : ownList(block.content);
  for (let i = 0; i < runs.length; i++) {
    const item = ownRecord(content.items[i]), marks = ownList(item.marks ?? []);
    const { text, italic, href } = runs[i];
    if (!links && href) return;
    if (marks.length !== Number(!!italic) + Number(!!href) || (!text && marks.length)) return;
    for (const raw of marks.items) {
      const mark = ownRecord(raw);
      if (mark.type !== 'link' && !only(mark, ['type'])) return;
    }
  }
  return runs;
}

/** @param {Run} a @param {Run} b */
const sameMarks = (a, b) => !!a.italic === !!b.italic && a.href === b.href && says(a) === says(b);

/** @param {Run[]} runs */
export function portableParagraph(runs) {
  /** @type {Run[]} */ const merged = [];
  for (const run of runs) {
    const last = merged.at(-1);
    if (last && sameMarks(run, last)) last.text += run.text;
    else merged.push({ ...run });
  }
  return { blocks: [{ type: 'paragraph', content: merged.map((run) => ({ type: 'text', text: run.text,
    marks: [...(run.italic ? [{ type: 'italic' }] : []),
      ...(run.href ? [{ ...JSON.parse(says(run)), type: 'link', href: run.href }] : [])],
  })) }] };
}

/** @param {unknown} value @param {(words: string) => string} escape
 * @param {(href: string, label: string) => boolean} [keepLink]
 * @param {(words: string, href: string) => string} [paper] What a link's last run with words prints, or ''
 * @param {Reading} [reading] */
export function paragraphMarkup(value, escape, keepLink, paper, reading) {
  let keep = true, said = '', at;
  return paragraphRuns(value, reading)?.map(({ text, italic, href }, i, runs) => {
    if (href && keepLink && (!i || runs[i - 1].href !== href)) {
      let label = text;
      for (let j = i + 1; j < runs.length && runs[j].href === href; j++) label += runs[j].text;
      keep = keepLink(href, label);
    }
    const words = escape(text);
    const body = italic ? `<em>${words}</em>` : words;
    said = text && at !== href ? text : said + text;
    if (text) at = href;
    let next = text ? i + 1 : runs.length;
    while (next < runs.length && !runs[next].text) next++;
    const print = text && href && paper && runs[next]?.href !== href ? paper(said, href) : '';
    return href && keep ? `<a href="${escape(href)}"${print && ` data-print="${escape(print)}"`}>${body}</a>` : body;
  }).join('');
}
