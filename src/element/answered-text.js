// Where a text goes on once the host has answered its step: what the author wrote meanwhile moves to the box of the
// block that the step has led to, or stays in its own (../canvas/text-wait.js).

/** @typedef {import('../canvas/text-wait.js').Kept} Kept */
/** @typedef {'edit' | 'draft' | 'start' | 'quote' | 'end'} Mode */
/** Where a step led: `ids` are the blocks its paragraphs are in, `waiting` an empty paragraph that stands below
 * already, and `enter` opens the next box when nothing was written meanwhile.
 * @typedef {{ ids: string[], undo?: boolean, waiting?: string, enter?: () => void }} Led */

/** @param {{ id: string, mode: Mode, undoable: boolean, label: string, led: () => Led, say: (text: string) => string,
 *   current: (id?: string) => HTMLElement | null,
 *   open: (node: HTMLElement, mode: Mode, undoable: boolean, kept: Kept) => boolean }} box */
export function goesOn({ id, mode, undoable, label, led, say, current, open }) {
  /** @param {string} block @param {Mode} how @param {boolean} undo @param {Kept} kept */
  const at = (block, how, undo, kept) => {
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
      const written = Boolean(rest.value.trim()), below = ids[Math.min(count, ids.length) - 1] ?? id;
      if (!written && blank && rest.wish?.how === 'leave') return;
      if (!written && blank && count === 1 && ids.length === 1 && enter) return enter();
      if (waiting && blank && at(waiting, 'start', undo, rest)) return;
      const there = blank ? at(below, 'draft', undo, rest) : at(ids[count], 'start', undo, rest);
      if (!there) say(`Not saved. Dropped: ${rest.value}`);
      else if (!blank && rest.wish?.how !== 'leave') say('Paragraph split.');
    },
  };
}
