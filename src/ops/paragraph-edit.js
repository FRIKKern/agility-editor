import { safeActionUrl } from '../model/page-url.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** Preserve marks on either side of an input edit and inherit marks from the insertion point.
 * @param {Run[]} runs @param {number} start @param {number} end */
function slice(runs, start, end) {
  let offset = 0;
  return runs.flatMap(run => {
    const at = offset;
    offset += run.text.length;
    const text = run.text.slice(Math.max(0, start - at), Math.max(0, end - at));
    return text ? [{ ...run, text }] : [];
  });
}

export function revise(runs, before, after) {
  let first = 0, back = 0;
  while (first < before.length && before[first] === after[first]) first++;
  while (back < Math.min(before.length, after.length) - first && before.at(-back - 1) === after.at(-back - 1)) back++;
  const left = slice(runs, 0, first), right = slice(runs, before.length - back, before.length);
  const text = after.slice(first, after.length - back);
  const style = slice(runs, first, first + 1)[0] ?? left.at(-1);
  return [...left, ...(text ? [{ ...style, text }] : []), ...right];
}

/** @param {Run[]} runs @param {number} start @param {number} end
 * @param {'italic' | 'link'} kind @param {string} [href] */
export function formatRuns(runs, start, end, kind, href = '') {
  const length = runs.reduce((n, run) => n + run.text.length, 0);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > length)
    throw new RangeError('Select words to format first.');
  const url = safeActionUrl(href);
  if (kind === 'link' && href !== '' && !url) throw new Error('Enter a valid link.');
  const part = slice(runs, start, end);
  const italic = !part.every(run => run.italic);
  for (const run of part) {
    if (kind === 'italic') run.italic = italic;
    else if (url) run.href = url;
    else delete run.href;
  }
  return [...slice(runs, 0, start), ...part, ...slice(runs, end, length)];
}
