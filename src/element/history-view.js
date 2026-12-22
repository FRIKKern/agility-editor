// What the bar shows of the history and the page's status: Undo and Redo with their titles, the frames, and what
// holds Publish request back. After an Undo or Redo, the canvas says what it did and shows the block with focus.
import { compactOrder, followArticle } from '../canvas/article-order.js';
import { deepActiveElement, hasCanvasFocus, liveBlock } from '../canvas/grid.js';
import { starterBlocks, starterStop } from '../core/starter-blocks.js';
import { isStepVerb } from '../history/step-said.js';
export { settleFieldSteps } from './field-step.js';
import { sayKey } from './key-note.js';

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ readOnly: boolean, fields?: FieldTitles, values?: any, getAttribute(name: string): string | null,
 *  canRedo(): boolean, redoTitle(): string }} Host */

/** Why Publish request waits: a draft that didn't save (the button then is Retry save), starter words, or the proof.
 * `note`: the same for the small room under the button. @param {Host} host @param {Controller} ctrl
 * @returns {{ why: string, note?: string }} */
function publishWaits(host, ctrl) {
  const unsaved = host.getAttribute('draft-unsaved');
  // A page that changed elsewhere can't be saved: its way forward is Load (standalone-conflict.js).
  if (unsaved !== null) return { why: unsaved === 'conflict' ? 'Load the newer version first' : 'Retry save first' };
  // Before the check, as writing over them asks for a new one.
  const { fields, values } = host, stop = starterStop(starterBlocks({ section: ctrl.rawSection, fields, values }));
  return stop ? { why: stop.what, note: stop.note } : { why: ctrl.proofBlock() };
}
/** @param {Host} host @param {Controller} ctrl */
export const publishBlock = (host, ctrl) => publishWaits(host, ctrl).why;

/** @param {Controller} ctrl */
function orderNotice(ctrl) {
  const section = ctrl.rawSection;
  if (!section || !compactOrder(section)?.different) return;
  return {
    disabled: ctrl.isReadOnly() || ctrl.busy() || !!ctrl.lifted(),
    follow() {
      if (ctrl.rawSection !== section || ctrl.busy() || ctrl.isReadOnly()) return;
      const ops = followArticle(section);
      if (ops[0]?.op !== 'place') return;
      const ids = ctrl.selected;
      ctrl.apply(ops, 'Followed article order', {
        after: ids.length ? ids : [ops[0].id], focus: true, report() {},
      });
    },
  };
}

/** The bar's state. @param {Host} host @param {Controller} ctrl */
export function chromeState(host, ctrl) {
  const undoTitle = ctrl.undoTitle(), redoTitle = host.redoTitle();
  const moveUndo = ctrl.moveUndo(undoTitle), moveRedo = ctrl.moveRedo(redoTitle);
  const waits = host.readOnly ? { why: 'The editor is read-only' } : publishWaits(host, ctrl);
  return {
    frame: ctrl.activeFrame(), orderNotice: orderNotice(ctrl),
    frames: ctrl.availableFrames(),
    canUndo: !!moveUndo || ctrl.canUndo(), moveUndo,
    undoTitle: moveUndo || undoTitle,
    canRedo: !!moveRedo || host.canRedo(), moveRedo, redoTitle: moveRedo || redoTitle,
    proofBlock: waits.why, proofNote: waits.note,
    readOnly: ctrl.isReadOnly(),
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
  if (said.length > LONGEST) said = `${said.slice(0, LONGEST - 1).replace(/\s+\S*$/, '')}…`;
  return `${side === 'redo' ? 'Redid' : 'Undid'}: ${said}${/[.!?]$/.test(said) ? '' : '.'}`;
}

/** After a step went through that was an Undo or Redo: brings the block with focus whole into view (on a phone it can
 * be far above the window, or under the header or sheet), then says what was done in the canvas's polite note. A press
 * from outside the canvas (the bar's Undo or Redo) keeps the page still, so it doesn't scroll the button away.
 * @param {HTMLElement | null} canvas @param {Controller} ctrl @param {{ history?: 'undo' | 'redo' }} step
 * @param {() => void} reveal */
export function afterStep(canvas, ctrl, { history: side }, reveal) {
  if (!canvas || !side) return;
  if (hasCanvasFocus(canvas)) reveal();
  sayKey(canvas, stepSaid(side, side === 'undo' ? ctrl.redoTitle() : ctrl.undoTitle()));
}

/** Whether the canvas must repaint for a new list of field titles: a Redo can bring a field's title back after the
 * canvas painted. A save hands back an equal copy of the list, which repaints nothing: a repaint then would end a
 * press in progress and bring the page back to the selected block.
 * @param {FieldTitles | undefined} list @param {FieldTitles | undefined} was */
export const titlesChanged = (list, was) => list !== was && (!list || !was || list.length !== was.length
  || list.some(({ name, title }, i) => name !== was[i].name || title !== was[i].title));

/** @param {HTMLElement | null} canvas */
export function revealBlock(canvas) {
  if (!canvas) return;
  liveBlock(canvas, deepActiveElement(canvas))
    ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}
