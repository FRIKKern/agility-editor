// The form under the page stands still from a press in it until its click is through. Gliding, the page took room from
// it between the two, and its fields went down 13 to 21 px: the click met something else, the field got no focus, and
// what was typed was lost without a word. In a field it stands a moment longer, for a double-click's second press.
import { SECOND_TAP } from './press-rest.js';

/** After a release without a click, in ms. A click comes sooner. */
const NO_CLICK = 300;

/** @param {Window & typeof globalThis} win @param {Element} aside
 * @param {(later: boolean) => void} over runs when the form may move again. `later`: a while after the click, when the
 * field that was pressed has been fitted already
 * @returns {{ on: () => boolean, drop: () => void }} `drop` lets go, and runs nothing */
export function holdWhilePressed(win, aside, over) {
  /** `own`: the last press began in the form. One beside it has no part in the wait. */
  let held = false, inField = false, own = false;
  /** Set once the button or finger is up. @type {number | undefined} */ let timer;
  const drop = () => {
    win.clearTimeout(timer);
    timer = undefined;
    held = false;
  };
  const end = (later = false) => {
    if (!held) return;
    drop();
    over(later);
  };
  const wait = (/** @type {number} */ ms) => {
    win.clearTimeout(timer);
    timer = win.setTimeout(() => end(true), ms);
  };
  // In the window: what was pressed can be gone by the release.
  const on = (/** @type {string} */ type, /** @type {(event: any) => void} */ run) =>
    win.addEventListener(type, run, { capture: true, passive: true });
  on('pointerdown', ({ target, isPrimary, button }) => {
    if (isPrimary === false) return;
    own = !button && aside.contains(target);
    if (!own) return;
    drop();
    held = true;
    inField = Boolean(target.closest('[data-slot=field]')) && !target.closest('button');
  });
  on('pointerup', ({ isPrimary }) => { if (held && own && isPrimary !== false) wait(NO_CLICK); });
  on('click', () => {
    if (!own) return;
    if (held && inField) wait(SECOND_TAP);
    else end();
  });
  on('pointercancel', ({ isPrimary }) => { if (isPrimary !== false) end(); });
  // The right button's menu can take the release.
  on('pointermove', ({ pointerType, buttons }) => { if (!timer && pointerType === 'mouse' && !buttons) end(); });
  on('blur', ({ target }) => { if (target === win) end(Boolean(timer)); });
  return { on: () => held, drop };
}
