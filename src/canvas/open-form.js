// What waits for the end of a press on the canvas. Each step draws the page again, and under a press that takes the
// pressed block away: then the browser sends no click, and a drag never starts.

/** What waits, in the order it goes in: the words of an open text, somebody else's step, words in the panel's fields.
 * @typedef {'text' | 'step' | 'words'} Kind */
/** @typedef {(run: () => void, kind?: Kind) => boolean} Wait */
/** @type {WeakMap<Element, Wait>} */ const presses = new WeakMap();
/** @param {Element} canvas @param {Wait} wait takes what must wait for the end of a press on the canvas, and answers
 * false when there is none */
export const holdPress = (canvas, wait) => { presses.set(canvas, wait); };
/** Whether `run` waits until the press on `canvas` is over.
 * @param {Element} canvas @param {() => void} run @param {Kind} [kind] */
export const afterPress = (canvas, run, kind = undefined) => presses.get(canvas)?.(run, kind) ?? false;
