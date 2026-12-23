// The texts that are open on each canvas, from when a box opens until its words are saved, given up or in Recovered
// text. A redraw takes a box off the page before the words have come to the next place, and a press can hold them for
// longer still. They count as unsaved all that time (../element/open-words.js).

/** Sent on the canvas when a text has come to its end, or has another box. */
export const TEXTS = 'agility-texts';
/** @type {WeakMap<Element, Set<HTMLTextAreaElement>>} */ const open = new WeakMap();

/** @param {Element} canvas @returns {Iterable<HTMLTextAreaElement>} also those that are off the page just now */
export const textsOn = (canvas) => open.get(canvas) ?? [];

/** @param {Element} block where the box opens @param {HTMLTextAreaElement} box
 * @returns {() => void} called once its words are in another place */
export function textOpens(block, box) {
  const canvas = block.closest('[data-slot="agility-canvas"]');
  if (!canvas) return () => {};
  const all = open.get(canvas) ?? new Set();
  open.set(canvas, all.add(box));
  return () => {
    const EventCtor = canvas.ownerDocument.defaultView?.Event ?? Event;
    if (all.delete(box)) canvas.dispatchEvent(new EventCtor(TEXTS));
  };
}
