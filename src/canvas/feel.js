// A proof of concept, not to be merged as it is: one page with two ways to move and write. "now" is the page as main
// has it, and "soft" is what is tried. `?feel=now` in the address gives the first. All that is new asks here first, so
// in "now" none of it runs.
import { isCalm, MOTION } from './motion.js';

/** Reads the address, before anything is mounted. @param {Document} doc */
export function pickFeel(doc) {
  const asked = new URLSearchParams(doc.defaultView?.location?.search ?? '').get('feel');
  doc.documentElement.dataset.feel = asked === 'now' ? 'now' : 'soft';
}

/** @param {Document} doc */
export const isSoft = (doc) => doc.documentElement?.dataset?.feel === 'soft';
/** Whether things glide in the new way. Asked for less motion, the page is as main has it: a line, and nothing slides.
 * @param {Document} doc */
export const glides = (doc) => isSoft(doc) && !isCalm(doc);

/** In ms. The numbers are Fluid Editor's own, from its app/src:
 * - `lift`: its grid comes in .1s ease-in as a block is taken (editor-frame.css:16, `fe-fade-in`).
 * - `land`, `makeRoom`: what is dragged and let go goes to its place in .2s ease-out (video-mini-drag.js:72).
 * - `sheetWaits`, `sheetGoes`: not from there. The paper goes when the block has landed, and the frame comes with that.
 * - `flash`: an Undo shows what it changed for 600 ms, ease-out (undo-reveal.js:5, editor-frame.css:245). */
export const SOFT = { lift: 100, liftEase: 'ease-in', land: 200, makeRoom: 200, sheetWaits: 200, sheetGoes: 100,
  ease: 'ease-out', flash: 600 };

/** How what was let go flies, and the others slide. @param {Document} doc */
export const paceOf = (doc) => glides(doc) ? SOFT : { ...MOTION, sheetWaits: MOTION.land };
