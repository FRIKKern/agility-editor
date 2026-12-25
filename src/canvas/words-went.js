// Where the words of an open text are once it is finished. One text can become several paragraphs, a new paragraph gets
// a block of its own, and what was written late goes on in a text that opens for it. A click in the text before that
// has its place among its words, and is followed from there, never by where it was on the screen.

/** @typedef {HTMLTextAreaElement} Box */
/** `pieces`: the paragraphs it became, as they were written, and the block of each in `ids`, and of an empty line below
 * them, if it has one. From letter `base` the words went on in the text `next`.
 * @typedef {{ pieces: string[], ids: (string | undefined)[], base: number, next?: Box }} Went */
/** @type {WeakMap<Box, Went>} */ const went = new WeakMap();

/** @param {Box} box @param {string[]} pieces @param {(string | undefined)[]} ids */
export const sentAs = (box, pieces, ids) => { went.set(box, { pieces, ids, base: Infinity }); };

/** The words from letter `base` stand in `next` now. @param {Box} box @param {number} base @param {Box} next */
export function goesOnIn(box, base, next) {
  went.set(box, { pieces: [], ids: [], ...went.get(box), base, next });
}

/** Where letter `at` of `words`, as they stood in `box`, is now: in a text that is open still, or in a block, which is
 * undefined if there is none for it. Without `at` it is in one of them, and nobody knows where.
 * @param {Box} box @param {number} at @param {string} words
 * @returns {{ box?: Box, id?: string, at?: number, words: string }} */
export function placeNow(box, at, words) {
  for (let to = went.get(box); to; to = went.get(box)) {
    const { pieces, ids, base, next } = to;
    if (next && at >= base) {
      [box, at, words] = [next, at - base, words.slice(base)];
      continue;
    }
    const all = pieces.join('\n');
    // The empty line below them, where nothing was written.
    if (at > all.length && words.startsWith(`${all}\n`)) return { id: ids[pieces.length], words };
    if (words !== all && !words.startsWith(`${all}\n`)) return { id: ids[pieces.length - 1], words };
    let from = 0, i = 0;
    while (at > from + pieces[i].length) from += pieces[i++].length + 1;
    return { id: ids[i], at: at - from, words: pieces[i] };
  }
  return { box: box.isConnected ? box : undefined, at, words };
}
