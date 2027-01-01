// The blanks where Enter split a paragraph. Neither half is stored with them, as no text begins or ends in blanks, so
// Backspace in the same place would otherwise run the last word of one into the first of the other.

/** By the block of the lower half: `upper`, the block of the other, the `gap`, and the words on either side of it.
 * @typedef {{ upper: string, gap: string, last: string, first: string }} Split */
/** @type {WeakMap<HTMLElement, Map<string, Split>>} */ const splits = new WeakMap();

/** After a text was sent. @param {HTMLElement} canvas
 * @param {string[]} pieces the paragraphs it became, as they were written @param {(string | undefined)[]} ids the block
 * of each @param {boolean} [made] whether the first one is new too: then no split made it */
export function keepGaps(canvas, pieces, ids, made = false) {
  const kept = splits.get(canvas) ?? new Map();
  splits.set(canvas, kept);
  ids.forEach((id, i) => {
    if (!id || (!i && !made)) return;
    // A block that Undo took away leaves its name to the next one.
    kept.delete(id);
    const upper = ids[i - 1], above = pieces[i - 1], below = pieces[i];
    if (!upper || !above?.trim() || !below?.trim()) return;
    const gap = above.slice(above.trimEnd().length) + below.slice(0, below.length - below.trimStart().length);
    if (gap) kept.set(id, { upper, gap, last: /\S+$/.exec(above.trimEnd())?.[0] ?? '',
      first: /^\S+/.exec(below.trimStart())?.[0] ?? '' });
  });
}

/** What goes between two texts that are joined: the blanks they were split at, if one of the words there still stands,
 * or ''. Blanks that are there already are the author's. @param {HTMLElement} canvas
 * @param {string} upper the block of the upper text @param {string} top its words @param {string} lower
 * @param {string} low */
export function gapBetween(canvas, upper, top, lower, low) {
  const split = splits.get(canvas)?.get(lower);
  if (!split || split.upper !== upper || !top || !low || /\s$/.test(top) || /^\s/.test(low)) return '';
  return top.endsWith(split.last) || low.startsWith(split.first) ? split.gap : '';
}
