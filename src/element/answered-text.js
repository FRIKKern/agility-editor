// Where a text goes on once the host has answered its step: what the author wrote meanwhile moves to the box of the block
// that the step has led to, or stays in its own (../canvas/text-wait.js).

/** @typedef {import('../canvas/text-wait.js').Kept} Kept */
/** @typedef {'edit' | 'draft' | 'start' | 'quote' | 'end'} Mode */
/** Where a step led: `ids` are the blocks its paragraphs are in, `waiting` an empty paragraph that stands below already,
 * and `enter` opens the next box when nothing was written meanwhile.
 * @typedef {{ ids: string[], undo?: boolean, waiting?: string, enter?: () => void }} Led */

/** @param {{ id: string, mode: Mode, undoable: boolean, label: string, led: () => Led, say: (text: string) => string,
 *   current: (id?: string) => HTMLElement | null,
 *   open: (node: HTMLElement, mode: Mode, undoable: boolean, kept: Kept) => boolean }} box */
export function goesOn({ id, mode, undoable, label, led, say, current, open }) {
  const at = (/** @type {string} */ block, /** @type {Mode} */ how, /** @type {boolean} */ undo, /** @type {Kept} */ kept) => {
    const node = current(block);
    return node !== null && open(node, how, undo, kept);
  };
  return {
    /** The same box, after a drawing has taken it away. @param {Kept} kept */
    again: (kept) => at(id, mode, undoable, kept),
    /** @param {Kept | null} own @param {Kept | null} rest @param {number} count @param {boolean} blank */
    go(own, rest, count, blank) {
      const { ids, undo = false, waiting, enter } = led();
      if (own && !at(ids[0], 'edit', undoable, own)) say(`${label} not saved. Dropped: ${own.value}`);
      if (!rest) return;
      const written = Boolean(rest.value.trim()), below = ids[Math.min(count, ids.length) - 1];
      if (!blank) return void (at(ids[count], 'start', undo, rest) && rest.wish?.how !== 'leave' && say('Paragraph split.'));
      if (!written && rest.wish?.how === 'leave') return;
      if (!written && ids.length === 1 && enter) return enter();
      if (waiting && at(waiting, 'start', undo, rest)) return;
      if (!at(below, 'draft', undo, rest)) say(`Not saved. Dropped: ${rest.value}`);
    },
  };
}
