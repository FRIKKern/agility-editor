// A letter being composed (an input method, a dead key) belongs to the text it is typed in until it is finished.
// Taking the text away in the middle would drop it, or keep half of it. An open text box is the author's for as long as
// they write in it: another layout for the page waits until it closes.

import { besideOf, hasForm } from './open-form.js';

export const COMPOSING = 'data-composing';
/** @type {WeakMap<HTMLElement, number>} the page each canvas shows */ const shown = new WeakMap();
/** @type {WeakSet<Element>} */ const waiting = new WeakSet();

/** Marks `box` while a letter is composed in it. @param {HTMLElement} box */
export function markComposing(box) {
  box.addEventListener('compositionstart', () => box.setAttribute(COMPOSING, ''));
  box.addEventListener('compositionend', () => box.removeAttribute(COMPOSING));
}

/** Whether drawing `canvas` must wait: `again` then runs once the letter is finished. Another `page` never waits:
 * the text belongs to the one before. Somebody else's step gives the same page.
 * @param {HTMLElement} canvas @param {number} page @param {() => void} again */
export function drawingWaits(canvas, page, again) {
  const box = shown.get(canvas) === page ? canvas.querySelector(`[${COMPOSING}]`) : null;
  shown.set(canvas, page);
  if (!box) return false;
  if (!waiting.has(box)) {
    waiting.add(box);
    // After the last `input`, which some browsers send after this.
    box.addEventListener('compositionend', () => { waiting.delete(box); setTimeout(again); }, { once: true });
  }
  return true;
}

/** @type {WeakMap<HTMLElement, () => void>} */ const later = new WeakMap();
/** Whether the author writes on `canvas`, or in a number under Layout: `run` then runs once no text or form is open and
 * no number is being written, the last one asked for only.
 * @param {HTMLElement | null} canvas @param {() => void} run */
export function whenWritten(canvas, run) {
  const Observer = canvas?.ownerDocument?.defaultView?.MutationObserver;
  const beside = canvas ? besideOf(canvas) : undefined;
  const writing = () => !!canvas && (hasForm(canvas) || !!canvas.querySelector('[data-slot="agility-text"]')
    || !!beside?.writes());
  if (!canvas || !Observer || !writing()) return false;
  if (!later.has(canvas)) {
    const look = () => {
      if (writing()) return;
      observer.disconnect();
      if (beside) beside.over = undefined;
      const last = later.get(canvas);
      later.delete(canvas);
      last?.();
    };
    const observer = new Observer(look);
    if (beside) beside.over = look;
    observer.observe(canvas, { childList: true, subtree: true });
  }
  later.set(canvas, run);
  return true;
}
