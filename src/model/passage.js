import { safeActionUrl } from './page-url.js';

// A narrow, lossless subset of the rich text our other surfaces already read via blocks and runs.
// Never let an unfamiliar paragraph go through the plain text box.
export function isPassage(value) {
  return value?.type === 'passage' && Array.isArray(value.blocks) && value.blocks.length > 0
    && value.blocks.every(row => Array.isArray(row?.runs) && row.runs.length > 0
      && row.runs.every(run => typeof run?.text === 'string'
        && (run.bold === undefined || run.bold === true)
        && (run.italic === undefined || run.italic === true)
        && (run.href === undefined || !!safeActionUrl(run.href))));
}

export const rowWords = row => row.runs.map(run => run.text).join('');

// Map one native input delta onto its runs. At a link boundary, new words belong outside the link.
// Doing this per input keeps marks between two edits in the same writing session.
export function editRow(row, value, caret = value.length) {
  const old = rowWords(row);
  if (old === value) return row;
  let left = 0, right = old.length, end = value.length;
  while (end > caret && right && value[end - 1] === old[right - 1]) { end--; right--; }
  while (left < right && left < end && old[left] === value[left]) left++;
  while (right > left && end > left && old[right - 1] === value[end - 1]) { end--; right--; }
  const added = value.slice(left, end);
  const runs = [];
  // Keep a long typing session in one plain run. Never mutate runs shared by the history stack.
  function append(run) {
    const last = runs.at(-1);
    if (last && Object.keys(last).length === 1 && Object.keys(run).length === 1)
      runs[runs.length - 1] = { text: last.text + run.text };
    else runs.push(run);
  }
  let offset = 0, inserted = false;
  for (const run of row.runs) {
    const last = offset + run.text.length;
    if (last <= left) append(run);
    else if (offset >= right) {
      if (!inserted && added) append({ text: added });
      inserted = true;
      append(run);
    } else {
      const text = run.text.slice(0, Math.max(0, left - offset)) + (inserted ? '' : added)
        + run.text.slice(Math.max(0, right - offset));
      if (text) append({ ...run, text });
      inserted = true;
    }
    offset = last;
  }
  if (!inserted && added) append({ text: added });
  return { ...row, runs: runs.length ? runs : [{ text: '' }] };
}
