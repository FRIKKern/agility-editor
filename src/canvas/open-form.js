// Steps that wait for the end of a press on the canvas. Each step draws the page again, and under a press that takes
// the pressed block away: then the browser sends no click, and a drag never starts.

/** @type {WeakMap<Element, (run: () => void) => boolean>} */ const presses = new WeakMap();
/** @param {Element} canvas @param {(run: () => void) => boolean} wait takes what must wait for the end of a press on
 * the canvas, and answers false when there is none */
export const holdPress = (canvas, wait) => { presses.set(canvas, wait); };
/** Whether `run` waits until the press on `canvas` is over. @param {Element} canvas @param {() => void} run */
export const afterPress = (canvas, run) => presses.get(canvas)?.(run) ?? false;
