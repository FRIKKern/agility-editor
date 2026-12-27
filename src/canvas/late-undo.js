// The browser's own Undo and Redo while an app is asked (late-letters.js) bring back what stood in the box, and nothing
// that is new.

/** How the lines stood: the letters in the one that was sent (take-up.js), where Enter split it, and where the last
 * begins. @typedef {{ now: number[], stood: number[], cuts: number[], limit: number }} Stood */

/** @param {HTMLTextAreaElement} box */
export function saidBefore(box) {
  /** `next`: what was marked as the author wrote on from there. After an Undo it is marked again.
   * @type {{ text: string, how: Stood, next: string }[]} */ const all = [];
  let at = -1;
  return {
    /** @param {Stood} how */
    note(how) {
      all.length = at + 1; // Writing after Undo gives up the steps that Redo could have taken.
      at = all.push({ text: box.value, how, next: '' }) - 1;
    },
    /** How it stood when the box said what it says now, after an Undo or a Redo. None if the author wrote it.
     * @param {string | undefined} type of the input @param {number[]} chosen what was marked before it */
    again(type, chosen) {
      if (!type?.startsWith('history')) {
        all[at].next = `${chosen}`;
        return undefined;
      }
      const same = all.flatMap(({ text }, i) => text === box.value ? [i] : []), older = same.filter((i) => i < at);
      const place = `${box.selectionStart},${box.selectionEnd}`;
      const to = (type === 'historyUndo' ? older.findLast((i) => all[i].next === place) ?? older.at(-1)
        : same.find((i) => i > at)) ?? same.at(-1);
      return to === undefined ? undefined : all[at = to].how;
    },
  };
}
