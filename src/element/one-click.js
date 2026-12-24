// One click with the mouse in a heading, a paragraph, a quote or the words of a picture's caption opens it, with the
// caret where the button went down. On the picture itself it chooses the block.
// The place is noted then, by block and letter, since what follows moves things: the text that was open is finished,
// the page is drawn again, and then the new text opens, all before the next key. An app that approves each step
// (`accept`) takes longer. What is typed in the meantime is kept, and goes into the text when it opens; if it can't,
// the author is told which words. If they have left the page, they keep the focus, and the letters are stored all the
// same (clicks-left.js). A text opened with Enter, F2 or a double click meanwhile waits its turn too. Fingers and pens
// choose the block, as other blocks do.
import { letterInBox } from '../canvas/caret-at.js';
import { canFocusCanvas, isTextInput, liveBlock } from '../canvas/grid.js';
import { textField, textHost } from '../canvas/text-host.js';
import { boundNote, FILLED_SHORT } from '../canvas/bound-note.js';
import { mustWait, settle, toTell } from './clicks-left.js';
import { sayKey } from './key-note.js';
import { KEY_WAITS, WRITE_AGAIN } from './one-click-said.js';
import { aim, besideCaption, inside, pressedPart, showWrites, takesWords, TEXT } from './one-click-words.js';
import { clickedText } from './one-click-write.js';

/** @typedef {import('./one-click-words.js').Press} Press */

/** A press that moves this far, in px, is a drag, as in ../canvas/pointer.js. */
const STILL = 4;
/** How often an app that hasn't answered is asked again, in ms. */
const AGAIN = 30;
/** The panel's form for formatted words stands in the block, right after them (../chrome/paragraph-editor.js). */
const FORM = '[aria-label="Edit paragraph"][role=group]';
/** While an app decides there is no text yet for these to work in. */
const IN_A_TEXT = /^(Backspace|Delete|Enter|Home|End|Arrow\w+)$/;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {import('./clicks-left.js').Open} open opens a block's text
 * @param {ReturnType<typeof import('../canvas/press-on.js').pressOn>} hand `release` ends what the press held back: the
 *   text that was open is put in the page
 * @returns {{ hold: (node: HTMLElement, key?: string) => boolean, take: (ev: KeyboardEvent | ClipboardEvent) => void }}
 *   `hold` lets the text of a chosen block wait while an app decides, and says whether it does. `take`: what the author
 *   types or pastes goes to the text that waits */
export function oneClick(canvas, ctrl, open, hand) {
  /** @type {Press | null} */ let pressed = null;
  /** Clicks whose text isn't open yet. Only the last can be without letters. @type {Press[]} */ let waiting = [];
  const tell = toTell(canvas), { blockOf, nodeOf, pageOf, choose, write } = clickedText(canvas, ctrl, open, tell);
  const { choice } = ctrl;
  /** Where the author was (`choice.place`) as the last text was put in line. The page moves the focus too, and a block
   * gets another id, so where the focus stands doesn't say what the author chose. */ let mine = choice.place;

  canvas.addEventListener('pointerdown', (ev) => {
    pressed = null;
    waiting = waiting.filter(({ letters }) => letters);
    if (isTextInput(ev)) goesOn();
    if (ev.pointerType !== 'mouse' || ev.isPrimary === false || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const target = /** @type {Element} */ (ev.target), node = liveBlock(canvas, target);
    const id = node?.dataset.blockId ?? '', at = node && pressedPart(node, target, ev);
    // "Title" and "Start writing" open in open-samples.js, but a text that is open there is as any other.
    if (!node || !at || (node.dataset.sample && !at.closest(TEXT))) return;
    // Beside the words is the words' too, but who said a quote isn't, nor a button. While the form is open the words
    // are written there, and a text of the block's own would take the form away.
    if (at.closest('footer, button, ui-button') || node.querySelector(FORM) || besideCaption(blockOf(id), at)) return;
    // A text that waits for the app's answer takes the caret and the letters itself. If letters wait for another text
    // already, this click waits behind them: the author ends up here.
    const box = /** @type {HTMLTextAreaElement | null} */ (at.closest(TEXT));
    if (isTextInput(ev) && !(waiting.length && box?.dataset.asks === '' && ctrl.busy())) return;
    const { clientX: x, clientY: y } = ev, open = box ?? inside(node, y);
    pressed = { id, x, y, page: pageOf(), box: open, own: !!box, draft: !!open && 'draft' in open.dataset,
      slow: !!canvas.querySelector('[data-composing]'), letters: '' };
    if (open && !box) Object.assign(pressed, { at: letterInBox(open, x, y), words: open.value });
    else if (!open && takesWords(blockOf(id))) aim(pressed, node);
  }, true);
  const far = (/** @type {PointerEvent | MouseEvent} */ ev) =>
    !!pressed && Math.hypot(ev.clientX - pressed.x, ev.clientY - pressed.y) >= STILL;
  canvas.addEventListener('pointermove', (ev) => { if (far(ev)) pressed = null; });
  canvas.addEventListener('pointercancel', () => { pressed = null; });

  canvas.addEventListener('click', (ev) => {
    const press = far(ev) ? null : pressed, block = blockOf(press?.id);
    pressed = null;
    if (!press || !block || press.page !== pageOf()) return;
    const { fields } = /** @type {import('./bp-agility.js').BpAgility} */ (canvas.parentElement);
    const filled = /^(heading|paragraph|quote)$/.test(block.type) && boundNote(block, fields);
    if (!filled && !takesWords(block)) return;
    if (filled || ctrl.isReadOnly()) {
      sayKey(canvas, filled || 'This page can’t be edited now.', filled ? { short: FILLED_SHORT } : {});
      return;
    }
    if (press.own && press.box) Object.assign(press, { at: press.box.selectionStart, words: press.box.value });
    if (nodeOf(press.id)?.querySelector(TEXT) && ctrl.busy()) choose(press.id);
    // The app may have chosen another block as this one was pressed.
    if (ctrl.selected.length !== 1 || ctrl.selected[0] !== press.id) return;
    hand.release();
    queue(press);
  });

  /** The author is where the last text waits, also when the page is at one before it, and when an Undo or the app had
   * put the focus there before they opened it. */
  function isMine() {
    const { id } = /** @type {Press} */ (waiting.at(-1));
    if (choice.picked.join() !== id) choice.pick([id]);
    mine = choice.place;
  }

  /** @param {Press} press */
  function queue(press) {
    waiting.push(press);
    isMine();
    // A text that was refused before is sent again when the page is drawn, in a turn of its own.
    if (press.slow) setTimeout(next); else queueMicrotask(() => queueMicrotask(() => queueMicrotask(next)));
  }

  /** Whether the author has gone on since the last text was put in line: to another block, also if they came back, to
   * nothing at all, or into a text that is open. Then the keys are theirs there, and no text opens over it. */
  const chosen = () => choice.place !== mine;
  const goesOn = () => { mine = []; };
  /** The author writes on where they are, though the app went to another block: Enter there is this text's again. */
  const writesOn = () => { choice.pick(choice.picked); };

  /** Opens the text of the first click that waits, once the app has answered. */
  function next() {
    if (!canvas.isConnected) waiting = [];
    if (!waiting.length) { tell.done(); return; }
    const away = chosen(), left = away || !canFocusCanvas(canvas);
    // While a button is down, words from the text the author left can be out of the page, and are put in first.
    if (mustWait(canvas, ctrl, waiting[0]) || (left && hand.on)) {
      tell.waits(waiting);
      setTimeout(next, AGAIN);
      return;
    }
    settle(waiting);
    write(/** @type {Press} */ (waiting.shift()), left, waiting);
    if (!waiting.length) { tell.done(); return; }
    // The author has gone on to another text meanwhile. This one is finished as any other that is left.
    if (!left && canFocusCanvas(canvas) && ctrl.hasBlock(waiting[0].id)) choose(waiting[0].id);
    if (!away) isMine();
    setTimeout(next);
  }

  /** @param {KeyboardEvent} ev */
  function takeKey(ev) {
    const press = waiting.at(-1);
    if (!press || isTextInput(ev) || chosen()) return;
    if (ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph'))) return;
    if (ev.isComposing || ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key)) {
      press.gone = true;
      sayKey(canvas, ...WRITE_AGAIN);
      return;
    }
    // The app went to a block by itself, and the author opens that one, as with F2: what they type next is for it.
    const at = ev.key === 'Enter' && liveBlock(canvas, ev.target);
    if (at && at === ev.target && at.dataset.blockId === choice.led && choice.led !== press.id) return;
    const letter = [...ev.key].length === 1, out = ev.key === 'Escape' || ev.key === 'Tab';
    // The author doesn't want the text after all.
    if (out && !press.letters) {
      waiting.pop();
      // The page can be at one that waited before it.
      if (ctrl.hasBlock(press.id)) choose(press.id);
      goesOn();
      return;
    }
    if (!letter && !out && !IN_A_TEXT.test(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    writesOn();
    if (letter) press.letters += ev.key;
    else if (ev.key === 'Backspace' && press.letters) press.letters = [...press.letters].slice(0, -1).join('');
    else sayKey(canvas, ...KEY_WAITS);
  }
  canvas.addEventListener('keydown', takeKey, true);

  /** @param {ClipboardEvent} ev */
  function takePaste(ev) {
    const press = waiting.at(-1), words = ev.clipboardData?.getData('text/plain');
    if (!press || !words || isTextInput(ev) || chosen()) return;
    ev.preventDefault();
    ev.stopPropagation();
    writesOn();
    press.letters += words;
  }
  canvas.addEventListener('paste', takePaste, true);

  showWrites(canvas, ctrl, blockOf);

  /** @param {HTMLElement} node */
  function hold(node, key = '') {
    const id = node.dataset.blockId ?? '', block = blockOf(id), before = waiting.at(-1);
    if (!ctrl.busy() || ctrl.isReadOnly() || !takesWords(block) || block?.binding != null) return false;
    // F2 on a picture opens its form in the panel.
    if (ctrl.selected.join() !== id || (key === 'F2' && textField(block) === 'caption')) return false;
    // The clicks of a double click wait there already, at their place.
    if (before?.id === id && !before.letters) {
      isMine();
      return true;
    }
    waiting = waiting.filter(({ letters }) => letters);
    choose(id);
    const box = inside(node, -Infinity), words = box?.value ?? textHost(node)?.textContent ?? '';
    queue({ id, x: 0, y: 0, page: pageOf(), at: words.length, words, box, own: false, draft: false, last: true,
      slow: !!canvas.querySelector('[data-composing]'), letters: '' });
    return true;
  }
  return { hold, take: (ev) => 'clipboardData' in ev ? takePaste(ev) : takeKey(ev) };
}
