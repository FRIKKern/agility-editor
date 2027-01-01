import { safeActionUrl } from '../model/page-url.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
// A character as the reader sees it: an emoji with its skin tone, a flag or a letter with its accent is one.
const CHARACTERS = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** A textarea counts CRLF as one LF, even across runs. The break keeps the marks on the CR.
 * @param {string} text @param {string} [previous] */
export function boxText(text, previous = '') {
  if (previous.endsWith('\r')) text = text.replace(/^\n/, '');
  return text.replace(/\r\n?/g, '\n');
}

/** Where the character that `at` falls inside begins, or `at` itself between two. @param {string} text
 * @param {number} at */
export const startAt = (text, at) => CHARACTERS.segment(text).containing(at)?.index ?? at;
/** And where it ends. @param {string} text @param {number} at */
export function endAt(text, at) {
  const found = CHARACTERS.segment(text).containing(at);
  return !found || found.index === at ? at : found.index + found.segment.length;
}

/** The runs between two places in their text. @param {Run[]} runs @param {number} start @param {number} end */
export function slice(runs, start, end) {
  let offset = 0;
  return runs.flatMap(run => {
    const at = offset;
    offset += run.text.length;
    const text = run.text.slice(Math.max(0, start - at), Math.max(0, end - at));
    return text ? [{ ...run, text }] : [];
  });
}

/** Preserve marks on either side of an input edit and inherit marks from the insertion point.
 * @param {Run[]} runs @param {string} before @param {string} after
 * @param {{ head: number, tail: number }} [same] unchanged lengths found with the caret
 * @param {(start: number, end: number) => Omit<Run, 'text'>} [give] the marks of what is written in place of that
 * @returns {Run[]} */
export function revise(runs, before, after, same, give) {
  let first = same?.head ?? 0, back = same?.tail ?? 0;
  if (!same) {
    while (first < before.length && before[first] === after[first]) first++;
  }
  // Two emoji can begin or end alike, and half of one is no character.
  for (let was = -1; was !== first;) {
    was = first;
    first = Math.min(startAt(before, first), startAt(after, first));
  }
  // Moving the start back can leave room for more of the shared end.
  while (back < Math.min(before.length, after.length) - first && before.at(-back - 1) === after.at(-back - 1)) back++;
  for (let was = -1; was !== back;) {
    was = back;
    back = Math.min(...[before, after].map(text => text.length - endAt(text, text.length - back)));
  }
  const left = slice(runs, 0, first), right = slice(runs, before.length - back, before.length);
  const text = after.slice(first, after.length - back);
  const style = give ? give(first, before.length - back) : slice(runs, first, first + 1)[0] ?? left.at(-1);
  return [...left, ...(text ? [{ ...style, text }] : []), ...right];
}

/** @param {Run[]} runs @param {number} start @param {number} end
 * @param {'bold' | 'italic' | 'link'} kind @param {string} [href]
 * @param {(on: boolean | null) => void} [say] Whether the mark goes on or off. Null when no link changes. */
export function formatRuns(runs, start, end, kind, href = '', say = undefined) {
  const text = runs.map(run => run.text).join(''), { length } = text;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > length)
    throw new RangeError('Select words to format first.');
  const url = safeActionUrl(href);
  if (kind === 'link' && href !== '' && !url) throw new Error('Enter a valid link.');
  start = startAt(text, start);
  end = endAt(text, end);
  const part = slice(runs, start, end);
  const on = kind !== 'link' && !part.every(run => run[kind]);
  say?.(kind !== 'link' ? on : part.some(run => (run.href ?? '') !== url) ? !!url : null);
  for (const run of part) {
    if (kind === 'italic') run.italic = on;
    else if (kind === 'bold') run.bold = on ? run.bold ?? 'bold' : undefined;
    else if (url) run.href = url;
    else delete run.href;
  }
  return [...slice(runs, 0, start), ...part, ...slice(runs, end, length)];
}

/** What is written at `start` in place of what stands up to `end` gets: the marks of the words that go, or of the
 * letter before. First in the paragraph it is that of the letter after. A link goes on only inside itself.
 * @param {Run[]} runs @param {number} start @param {number} end @returns {Omit<Run, 'text'>} */
export function marksAt(runs, start, end) {
  const after = slice(runs, start, start + 1)[0], before = slice(runs, start - 1, start)[0];
  const { text: _, ...marks } = (start < end ? after : before ?? after) ?? { text: '' };
  if (start === end && (before?.href !== after?.href)) {
    delete marks.href;
    delete marks.link;
  }
  return marks;
}

/** @param {Run[]} runs @param {number} start @param {number} end @param {Run[]} put in place of what is between */
export function putRuns(runs, start, end, put) {
  return [...slice(runs, 0, start), ...put.filter(run => run.text), ...slice(runs, end, Infinity)];
}

/** From the first letter to the last of the link that the caret at `at` stands in, or at the edge of; or null.
 * @param {Run[]} runs @param {number} at @returns {[number, number] | null} */
export function linkAt(runs, at) {
  let from = 0, to = 0, href;
  for (const run of [...runs, { text: '', href: undefined }]) {
    if (run.href !== href) {
      if (href && at >= from && at <= to) return [from, to];
      [from, href] = [to, run.href];
    }
    to += run.text.length;
  }
  return null;
}
