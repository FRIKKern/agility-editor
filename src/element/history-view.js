// What the bar shows of the history and the page's status: Undo and Redo with their titles, the frames, and what
// holds Publish request back. After an Undo or Redo, the canvas says what it did and shows the block with focus.
import { hasCanvasFocus } from '../canvas/grid.js';
import { isStepVerb } from '../history/step-said.js';
import { sayKey } from './key-note.js';

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {{ readOnly: boolean, hasAttribute(name: string): boolean, canRedo(): boolean, redoTitle(): string }}
 *  Host */

/** Why Publish request waits: a draft that didn't save (the button then is Retry save), or the proof.
 * @param {Host} host @param {Controller} ctrl */
export function publishBlock(host, ctrl) {
  return host.hasAttribute('draft-unsaved') ? 'Retry save first' : ctrl.proofBlock();
}

/** The bar's state. @param {Host} host @param {Controller} ctrl */
export function chromeState(host, ctrl) {
  return {
    frame: ctrl.activeFrame(),
    frames: ctrl.availableFrames(),
    canUndo: ctrl.canUndo(),
    undoTitle: ctrl.undoTitle(), canRedo: host.canRedo(), redoTitle: host.redoTitle(),
    proofBlock: publishBlock(host, ctrl),
    readOnly: host.readOnly,
  };
}

const LONGEST = 80;

/** What Undo or Redo just did, in the step's own label and one short line: "Undid: moved Heading “Welcome”.",
 * "Redid: deleted Image 1.", or "Undone." for a step with no label. `title` is the other button's title once the step
 * ran: after Undo, Redo would take the same step again. @param {'undo' | 'redo'} side @param {string} title */
export function stepSaid(side, title) {
  const label = title.replace(/^(?:Undo|Redo)\s*/, '').trim();
  if (!label) return side === 'redo' ? 'Redone.' : 'Undone.';
  const [word = ''] = label.split(/\s/, 1);
  let said = isStepVerb(word) ? word.toLowerCase() + label.slice(word.length) : label;
  if (said.length > LONGEST) said = `${said.slice(0, LONGEST - 1).trimEnd()}…`;
  return `${side === 'redo' ? 'Redid' : 'Undid'}: ${said}${/[.!?]$/.test(said) ? '' : '.'}`;
}

/** After an Undo or Redo went through: brings the block with focus whole into view (on a phone it can be far above
 * the window, or under the header or sheet), then says what was done in the canvas's polite note.
 * @param {HTMLElement | null} canvas @param {Controller} ctrl @param {'undo' | 'redo'} side
 * @param {() => void} reveal */
export function afterStep(canvas, ctrl, side, reveal) {
  if (!canvas) return;
  if (hasCanvasFocus(canvas)) reveal();
  sayKey(canvas, stepSaid(side, side === 'undo' ? ctrl.redoTitle() : ctrl.undoTitle()));
}
