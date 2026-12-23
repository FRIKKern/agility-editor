// One click or tap on "Title" or "Start writing" opens the text: there is nothing there to lose. So does the first
// letter when the block itself has focus, and the letter goes into the text.
export { drawSamples } from '../canvas/sample-words.js';
import { deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';

/** A press that has moved further than this, in px, was a drag. */
const STILL = 5;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {(node: HTMLElement) => boolean} open opens a block's text @param {() => void} release ends what the press
 * held back: the text that was open is put in the page first, which draws the canvas anew
 * @returns {(id: string) => boolean} puts the cursor in block `id` */
export function openSamples(canvas, ctrl, open, release) {
  /** @param {string | undefined} id */
  const write = (id = '') => {
    const node = ctrl.focusBlock(id) ? selectionFocusTarget(canvas, id, null) : null;
    return Boolean(node) && deepActiveElement(canvas) === node && open(/** @type {HTMLElement} */ (node));
  };
  let x = 0, y = 0;
  canvas.addEventListener('pointerdown', (ev) => { x = ev.clientX; y = ev.clientY; });
  canvas.addEventListener('click', (ev) => {
    if (isTextInput(ev) || ev.shiftKey) return;
    // A screen reader's own press has no place, and `detail` is 0.
    if (ev.detail && Math.hypot(ev.clientX - x, ev.clientY - y) > STILL) return;
    // A press captures the pointer, so the click lands on the canvas itself.
    const at = ev.target === canvas ? canvas.ownerDocument.elementFromPoint?.(ev.clientX, ev.clientY) ?? null
      : /** @type {Element} */ (ev.target);
    const node = liveBlock(canvas, at);
    if (!node?.dataset.sample || at?.closest('[data-resize]')) return;
    const id = node.dataset.blockId;
    release();
    write(id);
  });
  canvas.addEventListener('keydown', (ev) => {
    const node = liveBlock(canvas, ev.target);
    if (ev.target !== node || !node?.dataset.sample || ev.defaultPrevented || ctrl.lifted()) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.key === ' ' || [...ev.key].length !== 1) return;
    // The browser puts the letter where focus is once this is over.
    open(node);
  });
  return write;
}
