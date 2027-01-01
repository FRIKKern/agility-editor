import { safeActionUrl } from './page-url.js';
import { isList, ownList, ownRecord } from './own-data.js';

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const apply = Reflect.apply, segment = graphemes.segment, containing = graphemes.segment('').containing;

/** `bold`: the name the mark has where it is stored: Barkpark says both, and it is written back as it was read.
 * `link`: what else a link says, such as its `title`, as JSON, and the address it says it about. It goes with that
 * address alone, so it is back when the address is.
 * @typedef {{ text: string, bold?: 'bold' | 'strong', italic?: boolean, href?: string,
 *   link?: { href: string, says: string } }} Run */

/** What a saved link can hold of `link`: a function, or a value without an end, is left out.
 * @param {Record<string, unknown>} link */
const saysOf = (link) => JSON.stringify(Object.fromEntries(Object.entries(link).filter(([, value]) => {
  try { return JSON.stringify(value) !== undefined; } catch { return false; }
})));
/** What the run's link says about the address it has now. @param {Run} run */
const says = ({ href, link }) => link && link.href === href ? link.says : '{}';

/** Whether the run is more than plain words. @param {Run} run */
export const isMarked = (run) => !!(run.bold || run.italic || run.href);

/** @typedef {{ readOnly: true, checkPlain?: () => void }} Reading */

/** Only readers may skip unknown marks and bad addresses. Never flatten an unsupported document on edit.
 * @param {unknown} value @param {Reading} [reading] @returns {Run[] | undefined} */
export function paragraphRuns(value, reading) {
  const blocks = ownList(ownRecord(value).blocks);
  if (blocks.length !== 1) return;
  const block = ownRecord(blocks.items[0]);
  if (block.type === 'text' && typeof block.text === 'string') return [{ text: block.text }];
  const content = ownList(block.content);
  if (block.type !== 'paragraph' || content.length !== content.items.length) return;
  // If the plain reader takes other words first, keep that fallback when a mark is skipped.
  let other = block.heading != null || block.text != null || isList(block.blocks), skipped = false, heavy = false;
  /** @type {Run[]} */ const runs = [];
  for (let i = 0; i < content.length; i++) {
    const item = ownRecord(content.items[i]);
    const { text } = item, marks = ownList(item.marks ?? []);
    if (item.type !== 'text' || typeof text !== 'string' || marks.length !== marks.items.length) return;
    other ||= item.heading != null || isList(item.blocks);
    /** @type {Run} */ const run = { text };
    for (let j = 0; j < marks.length; j++) {
      const { type, href, ...link } = ownRecord(marks.items[j]);
      if (type === 'bold' || type === 'strong') {
        run.bold = type;
        heavy = true;
      }
      else if (type === 'italic') run.italic = true;
      else if (type === 'link' && safeActionUrl(href)) {
        run.href = safeActionUrl(href);
        if (!reading) run.link = { href: run.href, says: saysOf(link) };
      } else if (reading?.readOnly === true) skipped = true;
      else return;
    }
    runs.push(run);
  }
  // Nobody took bold before, and all that held for such a paragraph still does. What is read to be written is what the
  // page shows: a character cut in two by a mark makes it plain there, so it isn't opened.
  if (skipped || heavy) {
    if (other || !runs.some(isMarked)) return;
    // Before the join below: words over a reader's limit are refused, not joined.
    reading?.checkPlain?.();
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

/** @param {Run} a @param {Run} b */
export const sameMarks = (a, b) => a.bold === b.bold && !!a.italic === !!b.italic && a.href === b.href
  && says(a) === says(b);

/** The same words in as few runs as their marks need. @param {Run[]} runs */
export function joinRuns(runs) {
  /** @type {Run[]} */ const merged = [];
  for (const run of runs) {
    const last = merged.at(-1);
    if (last && sameMarks(run, last)) last.text += run.text;
    else merged.push({ ...run });
  }
  return merged;
}

/** With bold among the marks, a character is whole in the run it begins in, as `paragraphRuns` asks: an author can
 * write an accent or a vowel sign right after a mark ends. @param {Run[]} runs */
function wholeRuns(runs) {
  if (!runs.some(({ bold }) => bold)) return runs;
  const joined = runs.map(({ text }) => text).join(''), parts = apply(segment, graphemes, [joined]);
  /** Where the character at `at` ends, if it began before. @param {number} at */
  const clear = (at) => {
    const { index, segment: sign } = apply(containing, parts, [at]) ?? { index: at, segment: '' };
    return index === at ? at : index + sign.length;
  };
  let from = 0, at = 0;
  return runs.map((run) => {
    const start = from;
    at += run.text.length;
    from = clear(at);
    return { ...run, text: joined.slice(start, from) };
  }).filter(({ text }, i) => text || !runs[i].text);
}

/** @param {Run[]} runs */
export function portableParagraph(runs) {
  const whole = joinRuns(wholeRuns(runs));
  return { blocks: [{ type: 'paragraph', content: whole.map((run) => ({ type: 'text', text: run.text,
    marks: [...(run.bold ? [{ type: run.bold }] : []), ...(run.italic ? [{ type: 'italic' }] : []),
      ...(run.href ? [{ ...JSON.parse(says(run)), type: 'link', href: run.href }] : [])],
  })) }] };
}

/** @param {unknown} value @param {(words: string) => string} escape
 * @param {(href: string, label: string) => boolean} [keepLink]
 * @param {(words: string, href: string) => string} [paper] What a link's last run with words prints, or ''
 * @param {Reading} [reading] */
export function paragraphMarkup(value, escape, keepLink, paper, reading) {
  let keep = true, said = '', at;
  return paragraphRuns(value, reading)?.map(({ text, bold, italic, href }, i, runs) => {
    if (href && keepLink && (!i || runs[i - 1].href !== href)) {
      let label = text;
      for (let j = i + 1; j < runs.length && runs[j].href === href; j++) label += runs[j].text;
      keep = keepLink(href, label);
    }
    const words = escape(text), slanted = italic ? `<em>${words}</em>` : words;
    const body = bold ? `<strong>${slanted}</strong>` : slanted;
    said = text && at !== href ? text : said + text;
    if (text) at = href;
    let next = text ? i + 1 : runs.length;
    while (next < runs.length && !runs[next].text) next++;
    const print = text && href && paper && runs[next]?.href !== href ? paper(said, href) : '';
    return href && keep ? `<a href="${escape(href)}"${print && ` data-print="${escape(print)}"`}>${body}</a>` : body;
  }).join('');
}
