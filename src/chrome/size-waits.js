// Another layout for the page, as when a phone is turned, waits while the author writes a number under Layout: it would
// put the number in the page or take it away. It waits for that only. Numbers that are left standing hold nothing once
// the author is somewhere else, and a width the author or the app picks never waits.
import { holdSize } from '../canvas/open-form.js';

/** @param {HTMLElement} editor @param {HTMLElement} region Layout's fields and buttons
 * @param {() => boolean} left whether a number there is typed and not applied
 * @returns {() => void} for when the fields may have changed */
export function sizeWaits(editor, region, left) {
  const doc = region.ownerDocument;
  const here = () => {
    const on = /** @type {Document} */ (region.getRootNode()).activeElement;
    if (!on || !region.contains(on) || on.closest('[hidden]')) return false;
    return (on.localName === 'input' && !(/** @type {HTMLInputElement} */ (on).readOnly)) || left();
  };
  // A press elsewhere takes the focus as it begins. Nothing moves under it till its click has come.
  let pressed = false;
  const free = holdSize(editor, () => pressed || here());
  const soon = () => { setTimeout(free); };
  const press = () => { pressed = here(); };
  const release = () => setTimeout(() => {
    pressed = false;
    if (!here()) hear(false);
    free();
  });
  const hear = (/** @type {boolean} */ on) => {
    const how = on ? 'addEventListener' : 'removeEventListener';
    doc[how]('pointerdown', press, true);
    for (const type of ['pointerup', 'pointercancel']) doc[how](type, release, true);
  };
  region.addEventListener('focusin', () => hear(true));
  for (const type of ['focusout', 'click', 'keydown']) region.addEventListener(type, soon);
  return soon;
}
