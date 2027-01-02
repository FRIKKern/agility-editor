// What the bar shows of the history and the page's status: Undo and Redo with their titles, the frames, and what
// holds Publish request back. After an Undo or Redo, the canvas says what it did and shows the block with focus.
import { compactOrder, followArticle } from '../canvas/article-order.js';
import { deepActiveElement, hasCanvasFocus, liveBlock } from '../canvas/grid.js';
import { letForm } from '../canvas/open-form.js';
import { WAITS } from '../chrome/bar.js';
import { isStepVerb } from '../history/step-said.js';
export { settleFieldSteps } from './field-step.js';
import { keepRoom as keepText, keptText as textKept, stepOver as textOver } from '../canvas/kept-text.js';
import { endFlight, rememberPage, showMoved } from '../canvas/soft-undo.js';
import { titleFirst } from '../model/new-page.js';
import { clearPageNote, endReplaced, keySaid, sayKey, sayNo, sayStale } from './key-note.js';
import { pageLetters } from './say-letters.js';
import { saysRefused } from './move-said.js';
export { moveStep } from './alt-move.js';

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ readOnly: boolean, getAttribute(name: string): string | null, canRedo(): boolean,
 *  redoTitle(): string, querySelector: HTMLElement['querySelector'] }} Host */

/** Only a text the author was in can leave them typing on the bare canvas.
 * @param {HTMLElement | null} canvas @param {Controller} ctrl @param {object | null} section */
export function replacePage(canvas, ctrl, section) {
  const was = ctrl.epoch, keep = canvas && letForm(canvas);
  const at = canvas && deepActiveElement(canvas);
  const writing = at?.matches('[data-slot="agility-text"]') && canvas.contains(at);
  ctrl.setSection(section);
  if (ctrl.epoch === was) keep?.();
  else if (canvas) {
    clearPageNote(canvas);
    pageLetters(canvas, writing && deepActiveElement(canvas) === canvas);
  }
}

/** Why Publish request waits: a draft that didn't save, with the button that is offered then, or the proof.
 * @param {Host} host @param {Controller} ctrl */
export function publishBlock(host, ctrl) {
  const unsaved = host.getAttribute('draft-unsaved');
  if (unsaved === null) return titleFirst(ctrl.rawSection) || ctrl.proofBlock();
  // A page that changed elsewhere can't be saved: its way forward is Load (standalone-conflict.js).
  if (unsaved === 'conflict') return 'Load the newer version first';
  // A lost answer to Undo reset is asked for again there, and Retry save isn't offered (standalone-save-state.js).
  return unsaved === 'reset' ? 'Press Undo reset first' : 'Retry save first';
}

const NO_ORDER = 'Could not follow article order.';
/** @param {Host} host @param {Controller} ctrl */
function orderNotice(host, ctrl) {
  const section = ctrl.rawSection;
  if (!section || !compactOrder(section)?.different) return;
  return {
    disabled: ctrl.isReadOnly() || ctrl.busy() || !!ctrl.lifted(),
    follow() {
      if (ctrl.rawSection !== section || ctrl.busy() || ctrl.isReadOnly()) return;
      const ops = followArticle(section);
      if (ops[0]?.op !== 'place') return;
      const ids = ctrl.selected;
      const canvas = /** @type {HTMLElement} */ (host.querySelector('[data-slot="agility-canvas"]'));
      ctrl.apply(ops, 'Followed article order', {
        after: ids.length ? ids : [ops[0].id], focus: true,
        report(error) {
          if (error) sayNo(canvas, `${NO_ORDER} ${error.message}`, NO_ORDER);
          // The same block can still be chosen, and then nothing else ends what was said of a no.
          else if (keySaid(canvas).startsWith(NO_ORDER)) sayKey(canvas, '');
        },
      });
    },
  };
}

/** What the page itself waits for. A page that is there and that its host holds read-only is just that.
 * @param {Host} host */
function waitsFor(host) {
  const kind = host.getAttribute('draft-saving');
  if (kind === 'load') return WAITS.load;
  return kind === 'save' && host.getAttribute('readonly') === null ? WAITS.save : undefined;
}

/** The bar's state. @param {Host} host @param {Controller} ctrl */
export function chromeState(host, ctrl) {
  const undoTitle = ctrl.undoTitle(), redoTitle = host.redoTitle();
  const moveUndo = ctrl.moveUndo(undoTitle), moveRedo = ctrl.moveRedo(redoTitle);
  return {
    frame: ctrl.activeFrame(), orderNotice: orderNotice(host, ctrl),
    frames: ctrl.availableFrames(),
    canUndo: !!moveUndo || ctrl.canUndo(), moveUndo,
    undoTitle: moveUndo || undoTitle,
    canRedo: !!moveRedo || host.canRedo(), moveRedo, redoTitle: moveRedo || redoTitle,
    proofBlock: publishBlock(host, ctrl), waits: waitsFor(host),
    readOnly: ctrl.isReadOnly(),
  };
}

/** A step is about to be drawn, or isn't coming (../canvas/kept-text.js). @param {HTMLElement | null} canvas
 * @param {boolean} done */
export function stepOver(canvas, done) {
  if (done) rememberPage(canvas);
  textOver(canvas, done);
}

/** The page is about to be drawn. Nothing glides any more, so an open text is measured where it stands.
 * @param {HTMLElement} canvas @param {string} frame */
export function keptText(canvas, frame) {
  endFlight(canvas);
  return textKept(canvas, frame);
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
 * @param {HTMLElement | null} canvas @param {Controller} ctrl
 * @param {{ history?: 'undo' | 'redo', ops?: { op: string }[] }} step
 * @param {() => void} reveal */
export function afterStep(canvas, ctrl, { history: side, ops }, reveal) {
  if (canvas && !side) endReplaced(canvas);
  // A step has gone in. The same block can still be chosen, and then nothing else ends what was said of a no.
  if (canvas && !side && saysRefused(keySaid(canvas))) sayKey(canvas, '');
  if (!canvas || !side) return;
  if (hasCanvasFocus(canvas)) reveal();
  showMoved(canvas, ctrl.selected, ops);
  sayKey(canvas, stepSaid(side, side === 'undo' ? ctrl.redoTitle() : ctrl.undoTitle()));
}

/** Whether the canvas must repaint for a new list of field titles: a Redo can bring a field's title back after the
 * canvas painted. A save hands back an equal copy of the list, which repaints nothing: a repaint then would end a
 * press in progress and bring the page back to the selected block.
 * @param {FieldTitles | undefined} list @param {FieldTitles | undefined} was */
export const titlesChanged = (list, was) => list !== was && (!list || !was || list.length !== was.length
  || list.some(({ name, title }, i) => name !== was[i].name || title !== was[i].title));

/** The page has just been drawn: what is seen is true again, and what the author looks at stays where it was.
 * @param {HTMLElement} canvas @param {HTMLElement | null} text */
export function keepRoom(canvas, text) {
  sayStale(canvas, '');
  keepText(canvas, text);
}

/** @param {HTMLElement | null} canvas */
export function revealBlock(canvas) {
  if (!canvas) return;
  liveBlock(canvas, deepActiveElement(canvas))
    ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}
