// An app decides on a new text block (`accept`). Until it has answered, the text is open already, on a line of its own
// below the block it goes after, as after Enter: the browser keeps what is written there. The line is finished from the
// start, and only waits (../canvas/late-letters.js). On a yes the new block's text opens with it, on a no it is named.
import { canFocusCanvas, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { editText, textField } from '../canvas/text-edit.js';
import { writesOn } from '../model/article.js';
import { typeName } from '../model/block-type-name.js';
import { apple } from './edit-hint.js';
import { keySaid, sayKey } from './key-note.js';
import { GONE, WRITE_AGAIN } from './one-click-said.js';
import { meetOthers, wordsIn } from './others-words.js';

export { backToText } from './back-to-text.js';

/** Whether the key writes a letter. Ctrl and a letter is a command, and so is Alt but on a Mac. AltGr writes.
 * @param {KeyboardEvent} ev */
function writes(ev) {
  const { platform = '' } = ev.view?.navigator ?? {}, command = ev.ctrlKey || (ev.altKey && !apple(platform));
  if (ev.metaKey || (command && !ev.getModifierState('AltGraph'))) return false;
  return ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key) || [...ev.key].length === 1;
}

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {ReturnType<typeof import('./canvas-writing.js').canvasWriter>} open @param {any[]} ops what the app is asked
 * @param {string} id the new text block among them @param {Promise<string>} answer why not, or ''
 * @param {{ said: string, say: (text: string) => string, wait: (run: () => void) => boolean, back: () => void }} how
 * @returns takes Undo and Redo while the line is open; null when there is nowhere to open it */
export function addingLine(canvas, ctrl, open, ops, id, answer, { said, say, wait, back }) {
  const doc = canvas.ownerDocument, { page } = ctrl.history(), after = ops[0].afterId;
  const block = ops.find((op) => op.block?.id === id).block, heading = block.type === 'heading';
  // Another page can have a block with the same name.
  const at = (/** @type {string} */ to) =>
    page === ctrl.history().page ? selectionFocusTarget(canvas, to, null) : null;
  let no = '', here = true, opened = false, missed = false, undos = 0;

  const edit = meetOthers(canvas, ctrl, after, null, {
    type: block.type, multiline: !heading, paragraph: block.type === 'paragraph', title: heading, continuation: true,
    label: typeName(block.type), words: '', sample: wordsIn(block, textField(block)), say, wait, hint() {},
    current: () => at(after), step: () => false,
    commit: () => answer.then((why) => { no = why; return ''; }),
    goOn(late) {
      const target = no ? null : at(id), { text, cuts: [cut] } = late;
      edit.shutOut = no ? 'The block was not added.' : target ? undefined : GONE;
      if (!target) return false;
      late.left ||= !canFocusCanvas(canvas);
      // Where no paragraph can follow a heading, Enter only saves it, and what was written after that is named.
      const only = heading && cut !== undefined && !writesOn(ctrl.rawSection, id);
      opened = open(target, '', 'quote', true, said,
        only ? { ...late, text: text.slice(0, cut), cuts: [], done: true } : late);
      if (only) edit.lost({ ...late, was: text.slice(0, cut) });
      return opened;
    },
  }, () => {});
  const box = at(after) && editText(at(after), edit);
  if (!box) return null;

  // Focus that lands on nothing comes back at once: after a press on the blank page, or when the page is drawn anew.
  const stay = () => {
    const nowhere = [null, doc.body, doc.documentElement, canvas].includes(deepActiveElement(canvas));
    if (nowhere && box.isConnected && 'asks' in box.dataset) box.focus({ preventScroll: true });
  };
  box.addEventListener('blur', ({ relatedTarget: to }) => {
    if (to && to !== canvas) here = false; else queueMicrotask(stay);
  });
  box.addEventListener('focus', () => { here = true; });
  canvas.addEventListener('focus', stay);
  edit.redrawn = stay;

  // While the editor is out of the page the line hears no keys.
  const tell = () => { if (missed) sayKey(canvas, ...WRITE_AGAIN); };
  const unheard = (/** @type {KeyboardEvent} */ ev) => {
    if (box.isConnected || ev.target !== doc.body || !writes(ev)) return;
    setTimeout(() => { missed ||= !ev.defaultPrevented; tell(); }); // not when the app took it
  };
  const deaf = () => doc.removeEventListener('keydown', unheard, true);
  doc.addEventListener('keydown', unheard, true);

  // An Undo is about the new block: it waits with it. Writing on cancels it, and so does a no.
  const cancel = (first = '') => {
    const what = `${undos} queued Undo request${undos > 1 ? 's' : ''}`;
    if (undos) sayKey(canvas, `${first}Cancelled ${what}.`, { beside: true });
    undos = 0;
  };
  box.addEventListener('input', () => cancel());

  edit.closed = () => queueMicrotask(() => { // after `goOn`
    canvas.removeEventListener('focus', stay);
    if (canvas.isConnected) deaf(); else doc.addEventListener('focusin', deaf, { once: true });
    if (page !== ctrl.history().page) return;
    here &&= canFocusCanvas(canvas);
    if (no) {
      const why = keySaid(canvas);
      if (here) back(); // which takes away what is said there
      if (undos) cancel(/^Could not/.test(why) ? `${why} ` : 'Save failed. ');
      else sayKey(canvas, why, { beside: true, quiet: true });
      return;
    }
    if (!opened) opened = here && ctrl.focusBlock(id) && open(at(id), '', 'quote', true, said);
    if (!opened || !here) say(said);
    tell();
    for (; undos; undos--) /** @type {any} */ (canvas).step('undo');
  });
  void edit.send();
  return (/** @type {'undo' | 'redo'} */ side) => {
    if (!('asks' in box.dataset)) return undefined; // it is answered
    undos = Math.max(0, undos + (side === 'undo' ? 1 : -1));
    sayKey(canvas, undos ? 'Undo after saving.' : '');
    return true;
  };
}
