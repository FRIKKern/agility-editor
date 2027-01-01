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
 * @param {{ head: number, tail: number }} [same] unchanged lengths found with the caret @returns {Run[]} */
export function revise(runs, before, after, same) {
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
  const style = slice(runs, first, first + 1)[0] ?? left.at(-1);
  return [...left, ...(text ? [{ ...style, text }] : []), ...right];
}

/** The mark goes on or off (null for no change). `words`: those that change, or '' when others stand between them.
 * `replaced`: all of them had another address.
 * @typedef {(on: boolean | null, words: string, replaced: boolean) => void} SayMark */

/** @param {Run[]} runs @param {number} start @param {number} end
 * @param {'italic' | 'link'} kind @param {string} [href] @param {SayMark} [say] */
export function formatRuns(runs, start, end, kind, href = '', say = undefined) {
  const text = runs.map(run => run.text).join(''), { length } = text;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > length)
    throw new RangeError('Select words to format first.');
  const url = safeActionUrl(href);
  if (kind === 'link' && href !== '' && !url) throw new Error('Enter a valid link.');
  start = startAt(text, start);
  end = endAt(text, end);
  const part = slice(runs, start, end);
  const italic = !part.every(run => run.italic);
  const changes = (/** @type {Run} */ run) => kind === 'italic' ? !!run.italic !== italic : (run.href ?? '') !== url;
  const changed = part.slice(part.findIndex(changes), part.findLastIndex(changes) + 1);
  say?.(kind === 'italic' ? italic : changed.length ? !!url : null,
    changed.every(changes) ? changed.map(run => run.text).join('') : '',
    kind === 'link' && !!url && changed.filter(changes).every(run => run.href));
  for (const run of part) {
    if (kind === 'italic') run.italic = italic;
    else if (url) run.href = url;
    else delete run.href;
  }
  return [...slice(runs, 0, start), ...part, ...slice(runs, end, length)];
}
