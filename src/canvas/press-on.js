// A press on the canvas, from the button's way down until it is up again, or is known to be: what waits for its end,
// and in which order it goes in (open-form.js).
import { holdPress } from './open-form.js';

/** @param {Document} doc @param {HTMLElement} canvas */
export function pressOn(doc, canvas) {
  // A press on the canvas holds back a blur commit, somebody else's step and words in the panel, until the press and
  // its drag have ended.
  /** @type {Record<import('./open-form.js').Kind, Set<() => void>>} */
  const held = { text: new Set(), step: new Set(), words: new Set() };
  // `down` is only while the pointer is down, so an arrow right after a click already moves focus.
  let pressing = false, down = false, menu = false;
  const take = (/** @type {(keyof typeof held)[]} */ ...kinds) => {
    for (const kind of kinds) {
      const runs = [...held[kind]];
      held[kind].clear();
      for (const run of runs) run();
    }
  };
  const carries = () => Boolean(canvas.querySelector('[data-held], [data-slot="agility-ghost"]'));
  const release = () => {
    pressing = false;
    for (const [at, type] of LOST) at()?.removeEventListener?.(type, lost, true);
    take('text', 'step', 'words');
  };
  const end = () => {
    down = false;
    // A drop on the page as it was would be refused, and the step kept out: it ends the drag, after the words of an
    // open text or form. The press is over by then, so these go in now and don't wait again.
    if (held.step.size && carries()) {
      pressing = false;
      take('text', 'step');
    }
    setTimeout(release);
  };
  // A press whose end never came is over when the mouse moves without a button, or when the window is left. Where a
  // menu can have taken it, by the right button or Ctrl and a click, also at a key. Else a key can be the author's next
  // letter.
  const LOST = /** @type {[() => any, string][]} */ ([[() => doc, 'pointermove'], [() => doc, 'keydown'],
    [() => doc.defaultView, 'blur']]);
  const lost = (/** @type {any} */ { type, target, pointerType, buttons }) => {
    if (!pressing) return;
    if (type === 'pointermove' ? pointerType === 'mouse' && !buttons
      : type === 'blur' ? target === doc.defaultView : menu) end();
  };
  // Heard on its way down: the “Edit paragraph” form keeps its presses from the canvas (../chrome/paragraph-editor.js).
  canvas.addEventListener('pointerdown', ({ button, ctrlKey }) => {
    pressing = down = true;
    menu = button === 2 || ctrlKey;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener?.(type, end, { once: true, capture: true });
    for (const [at, type] of LOST) at()?.addEventListener?.(type, lost, true);
  }, true);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  /** @type {import('./open-form.js').Wait} */
  const wait = (run, kind = 'text') => pressing && Boolean(held[kind].add(run));
  holdPress(canvas, wait);
  // `on`: until what waits for its end has gone in.
  const state = { get down() { return down; }, get on() { return pressing; } };
  return Object.assign(state, { wait, release });
}
