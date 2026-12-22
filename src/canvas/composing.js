// A letter being composed (an input method, a dead key) belongs to the text it is typed in until it is finished.
// Taking the text away in the middle would drop it, or keep half of it.

export const COMPOSING = 'data-composing';
/** @type {WeakMap<HTMLElement, number>} the page each canvas shows */ const shown = new WeakMap();
/** @type {WeakSet<Element>} */ const waiting = new WeakSet();

/** Marks `box` while a letter is composed in it. @param {HTMLElement} box */
export function markComposing(box) {
  box.addEventListener('compositionstart', () => box.setAttribute(COMPOSING, ''));
  box.addEventListener('compositionend', () => box.removeAttribute(COMPOSING));
}

/** Whether drawing `canvas` must wait: `again` then runs once the letter is finished. Another page (`epoch`) never
 * waits: the text belongs to the one before.
 * @param {HTMLElement} canvas @param {number} epoch @param {() => void} again */
export function drawingWaits(canvas, epoch, again) {
  const box = shown.get(canvas) === epoch ? canvas.querySelector(`[${COMPOSING}]`) : null;
  shown.set(canvas, epoch);
  if (!box) return false;
  if (!waiting.has(box)) {
    waiting.add(box);
    // After the last `input`, which some browsers send after this.
    box.addEventListener('compositionend', () => { waiting.delete(box); setTimeout(again); }, { once: true });
  }
  return true;
}
