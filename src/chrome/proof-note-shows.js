// The Proof note's lines that name one block, each as the problem its Show leads to, as Email's and Terminal's rows
// do: what readers miss (no URL yet, no value yet, no picture yet), each starter words line, the dead links, the
// refused images and what no reader is shown. A `message` is its line as `proofNoteText` writes it, which is how the
// note puts Show on that line.
import { starterText } from '../core/starter-words.js';

/** @typedef {import('./proof-note.js').WebProblem} WebProblem */
/** @typedef {{ alone: string, blockId: string, kind?: string }} Gap */

/** The field that fixes what readers miss, as the previews' rows say it. */
const GAP_FIX = /** @type {Record<string, string>} */ ({ 'empty-binding': 'binding', 'action-url': 'href' });

/**
 * What readers miss, a line each. Blocks the same sentence would leave nameless ("An image has no picture yet.") take
 * their names, as Show says them.
 * @param {readonly Gap[]} gaps @param {ReadonlyMap<string, string>} [names] @returns {string[]}
 */
export function gapLines(gaps, names) {
  const said = gaps.map(({ alone }) => alone);
  return gaps.map(({ alone, blockId }, i) => {
    const name = said.indexOf(alone) !== said.lastIndexOf(alone) && names?.get(blockId);
    return name ? alone.replace(/^An? [a-z]+/, name) : said[i];
  });
}

/**
 * Every problem the note lists by one block, in the note's order. A gap or starter line whose block has no name
 * gets no Show, so a Show always says which block; past three starters one sentence names them all, so none.
 * @param {{ gaps?: readonly Gap[], starters?: ReturnType<typeof import('../core/starter-words.js').starterNotes>,
 *   deadLinks?: readonly WebProblem[], refusedImages?: readonly WebProblem[], hidden?: readonly WebProblem[]
 * }} parity
 * @param {ReadonlyMap<string, string>} names each block's name, as its Show says it
 * @returns {WebProblem[]}
 */
export function proofNoteShows({ gaps = [], starters = [], deadLinks = [], refusedImages = [], hidden = [] }, names) {
  const missed = gapLines(gaps, names);
  const lines = starterText(starters).split('\n');
  const alone = lines.length === starters.length ? starters : [];
  const named = [
    ...gaps.map(({ blockId, kind }, i) => ({ message: missed[i], blockId, fix: GAP_FIX[kind ?? ''] })),
    ...alone.map(({ blockId, fix }, i) => ({ message: lines[i], blockId, fix })),
  ].filter(({ message, blockId }) => message && names.has(blockId));
  return [...named.map(({ fix, ...problem }) => ({ ...problem, ...(fix && { fix }) })), ...deadLinks, ...refusedImages,
    ...hidden];
}
