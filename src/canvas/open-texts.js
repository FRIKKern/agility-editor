// The texts that are open on each canvas, from when a box opens until its words are saved, given up or in Recovered
// text. A redraw takes a box off the page before the words have come to the next place, and a press can hold them for
// longer still. They count as unsaved all that time (../element/open-words.js).
// What draws anew inside a block that stands, where a box may be, does it with `replaceWords`: the box gives its words
// to Recovered text first. A redraw of the whole canvas puts each box back instead (grid.js, text-edit.js).

/** Sent on the canvas when a text has come to its end, or has another box. */
export const TEXTS = 'agility-texts';
/** @typedef {(why: string) => boolean} Give ends the text for the author, and says whether it had words of its own */
/** @type {WeakMap<Element, Map<HTMLTextAreaElement, Give>>} */ const open = new WeakMap();
const canvasOf = (/** @type {Element} */ node) => node.closest('[data-slot="agility-canvas"]');

/** @param {Element | null} canvas @returns {HTMLTextAreaElement[]} also those that are off the page just now */
export const textsOn = (canvas) => [...(canvas && open.get(canvas))?.keys() ?? []];

/** @param {Element} block where the box opens @param {HTMLTextAreaElement} box @param {Give} give
 * @returns {() => void} called once its words are in another place */
export function textOpens(block, box, give) {
  const canvas = canvasOf(block);
  if (!canvas) return () => {};
  const all = open.get(canvas) ?? new Map();
  open.set(canvas, all.set(box, give));
  return () => {
    const EventCtor = canvas.ownerDocument.defaultView?.Event ?? Event;
    if (all.delete(box)) canvas.dispatchEvent(new EventCtor(TEXTS));
  };
}

/** Whether another text than `box` stands in `place`. @param {Element} place @param {Element} box */
export const otherText = (place, box) =>
  textsOn(canvasOf(place)).some((each) => each !== box && place.contains(each));

/** Ends each text that stands in `place`, before something else takes it.
 * @param {Element} place @param {string} why
 * @returns {boolean} whether one had words, which are in Recovered text now */
export function endTexts(place, why) {
  const canvas = canvasOf(place);
  return textsOn(canvas).filter((box) => place.contains(box)).map((box) => open.get(canvas)?.get(box)?.(why))
    .some(Boolean);
}

/** Puts `nodes` in `place`, instead of all that stands there. @param {Element} place @param {string} why
 * @param {Node[]} nodes @returns {boolean} as `endTexts` */
export function replaceWords(place, why, ...nodes) {
  const ended = endTexts(place, why);
  place.replaceChildren(...nodes);
  return ended;
}
