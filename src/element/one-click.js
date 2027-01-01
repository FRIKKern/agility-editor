// One click with the mouse in a heading, a paragraph, a quote or the words of a picture's caption opens it, with the
// caret where the button went down. On the picture itself it chooses the block.
// The place is noted then, by block and letter, for things move: the text that was open is finished,
// the page is drawn again, and then the new text opens, all before the next key. An app that approves each step
// (`accept`) takes longer. What is typed in the meantime is kept, and goes into the text when it opens; if it can't,
// the author is told which words. If they have left the page, or are in another open text, they keep the focus, and the
// letters are stored all the same (clicks-left.js). A text opened with Enter, F2 or a double click meanwhile waits its
// turn too. Fingers and pens choose the block, as other blocks do.
import { letterInBox, placeKept } from '../canvas/caret-at.js';
import { dragAcross } from '../canvas/drag-across.js';
import { canFocusCanvas, deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { textField } from '../canvas/text-host.js';
import { boundNote, FILLED_SHORT } from '../canvas/bound-note.js';
import { afterPress, isAway, moveOn, mustWait, putLeft, settle, textGone, textOf, toTell } from './clicks-left.js';
import { afterBack } from './back-to-text.js';
import { keepLetters, letGo } from './kept-letters.js';
import { sayKey } from './key-note.js';
import { whyShut } from './others-words.js';
import { CLOSED, notWritten, WRITE_AGAIN, writtenLast } from './one-click-said.js';
import {
  aim, drawnWords, hasLines, inside, notForWords, pressedPart, showWrites, takesWords, TEXT,
} from './one-click-words.js';

/** @typedef {import('./one-click-words.js').Press} Press */

/** A press that moves this far, in px, is a drag, as in ../canvas/pointer.js. */
const STILL = 4;
/** How often an app that hasn't answered is asked again, in ms. */
const AGAIN = 30;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {import('./clicks-left.js').Open} open opens a block's text @param {() => void} release ends what the press
 * held back: the text that was open is put in the page
 * @returns {(node: HTMLElement, key?: string) => boolean} lets the text of a chosen block wait while an app decides,
 *   and says whether it does */
export function oneClick(canvas, ctrl, open, release) {
  const doc = canvas.ownerDocument;
  /** @type {Press | null} */ let pressed = null;
  /** What the button went down on. @type {Element} */ let on;
  /** Whether it is down still. It can come up outside the canvas, which doesn't hear of it. */ let down = false;
  /** Clicks whose text isn't open yet. Only the last can be without letters. @type {Press[]} */ let waiting = [];
  const tell = toTell(canvas);
  /** The block the page chose by itself, on its way from one that waits to the next. */ let passing = '';
  const blockOf = (/** @type {string | undefined} */ id) => ctrl.rawSection?.blocks.find((block) => block.id === id);
  const nodeOf = (/** @type {string} */ id) => selectionFocusTarget(canvas, id, null);
  /** A new number only when the page is replaced. */
  const pageOf = () => ctrl.history().page;

  /** Chooses block `id` where it stands, in sight already, so the page doesn't scroll.
   * @param {string} id */
  function choose(id) {
    if (ctrl.selected.join() !== id) ctrl.setSelection([id]);
    nodeOf(id)?.focus({ preventScroll: true });
  }

  /** An Undo or Redo was answered. The page chose the block it changed, or put the caret back in the text before
   * (back-to-text.js), and the author is where they clicked last, or hold the button down now. So that block is chosen
   * again before their next key, and its text opens as soon as it can (`next`), or once the button is up. */
  function toClicked() {
    const press = [...waiting, ...pressed && down ? [pressed] : []].findLast(({ id }) => ctrl.hasBlock(id));
    if (!press) {
      if (waiting.length) letGo(canvas, ctrl);
    } else if (press.page === pageOf() && !isAway(canvas, [press])) choose(passing = press.id);
  }
  afterBack(canvas, toClicked);
  let listens = false;
  /** Only now is the canvas in the editor. */
  function listen() {
    const editor = canvas.parentElement;
    if (listens || !editor) return;
    listens = true;
    // After everything that hears of it at once, as what puts the caret back does.
    editor.addEventListener('bp-agility:ops', (ev) => {
      if (/** @type {CustomEvent} */ (ev).detail.history) queueMicrotask(toClicked);
    });
    // One that was refused puts it back too, and an error doesn't say of what.
    editor.addEventListener('bp-agility:error', () => queueMicrotask(toClicked));
  }

  canvas.addEventListener('pointerdown', (ev) => {
    listen();
    pressed = null;
    waiting = waiting.filter(({ letters }) => letters);
    if (ev.pointerType !== 'mouse' || ev.isPrimary === false || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const target = /** @type {Element} */ (ev.target), node = liveBlock(canvas, target);
    const id = node?.dataset.blockId ?? '', at = node && pressedPart(node, target, ev);
    if (!node || !at || node.dataset.sample) return;
    if (notForWords(blockOf(id), node, at)) return;
    // A text that waits for the app's answer takes the caret and the letters itself. If letters wait for another text
    // already, this click waits behind them.
    const box = /** @type {HTMLTextAreaElement | null} */ (at.closest(TEXT));
    if (isTextInput(ev) && !(waiting.length && box?.dataset.asks === '' && ctrl.busy())) return;
    const { clientX: x, clientY: y } = ev, open = box ?? inside(node, y);
    on = target;
    down = true;
    doc.addEventListener('pointerup', () => { down = false; }, { once: true, capture: true });
    pressed = { id, x, y, page: pageOf(), box: open, own: !!box, draft: !!open && 'draft' in open.dataset,
      slow: !!canvas.querySelector('[data-composing]'), letters: '' };
    if (open && !box) Object.assign(pressed, { at: letterInBox(open, x, y), words: open.value });
    else if (!open && takesWords(blockOf(id))) aim(pressed, node);
  }, true);
  const far = (/** @type {PointerEvent | MouseEvent} */ ev) =>
    !!pressed && Math.hypot(ev.clientX - pressed.x, ev.clientY - pressed.y) >= STILL;
  canvas.addEventListener('pointermove', (ev) => { if (far(ev)) pressed = null; });
  canvas.addEventListener('pointercancel', () => { pressed = null; });

  const clicked = (/** @type {PointerEvent | MouseEvent} */ ev) => {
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
    release();
    queue(press);
  };
  canvas.addEventListener('click', clicked);
  // An answer drew the page anew under the button. What was pressed is gone, and then a browser sends no click.
  canvas.addEventListener('pointerup', (ev) => {
    if (pressed && !on.isConnected && ev.pointerType === 'mouse' && !ev.button) clicked(ev);
  });

  /** @param {Press} press */
  function queue(press) {
    listen();
    passing = '';
    waiting.push(press);
    // A text that was refused before is sent again when the page is drawn, in a turn of its own.
    if (press.slow) setTimeout(next); else queueMicrotask(() => queueMicrotask(() => queueMicrotask(next)));
  }

  /** Opens the text of the first click that waits, once the app has answered. */
  function next() {
    if (!canvas.isConnected) waiting = [];
    if (!waiting.length) { tell.done(); return; }
    // The button is down, maybe on another text. In a turn of its own after it, so that its click waits here too.
    if (afterPress(canvas, () => setTimeout(next))) return;
    if (mustWait(canvas, ctrl, waiting)) {
      tell.waits(waiting);
      setTimeout(next, AGAIN);
      return;
    }
    settle(waiting);
    // Asked before a text opens: then the caret is there.
    const away = isAway(canvas, waiting);
    write(/** @type {Press} */ (waiting.shift()), away);
    if (!waiting.length) { tell.done(); return; }
    // The author has gone on to another text meanwhile. This one is finished as any other that is left, also when the
    // next click was for a block that is gone.
    const to = !away && canFocusCanvas(canvas) && waiting.find(({ id }) => ctrl.hasBlock(id));
    if (to) choose(passing = to.id);
    setTimeout(next);
  }

  /** @param {Press} press @param {boolean} away */
  function write(press, away) {
    const { letters } = press;
    const there = press.page === pageOf() && ctrl.hasBlock(press.id);
    const kept = there && textOf(canvas, press);
    if (there && away && (!kept || kept !== deepActiveElement(canvas))) {
      const said = letters ? putLeft(canvas, ctrl, open, press, waiting) : null;
      if (said) tell.add(said);
      if (press.gone) tell.add(WRITE_AGAIN);
      return;
    }
    // Refused, a text is still open with its words, and the author is back in it.
    if (kept) kept.focus({ preventScroll: true });
    else if (there) {
      choose(press.id);
      const node = nodeOf(press.id);
      if (node && deepActiveElement(canvas) === node) open(node);
    }
    const box = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    if (!box?.matches(TEXT) || !nodeOf(press.id)?.contains(box)) {
      if (letters) tell.add(there ? notWritten(letters, whyShut(ctrl, press.id, CLOSED)) : textGone(ctrl, press));
      return;
    }
    // A template's words are marked, for the next letter to replace.
    const { value } = box, lines = hasLines(blockOf(press.id));
    if (kept || box.selectionStart === box.selectionEnd) {
      const place = press.last ? value.length : placeKept(press.words, press.at, value, lines);
      if (letters && place === undefined && value.trim()) tell.add(writtenLast(letters));
      if (place !== undefined || letters) box.setSelectionRange(place ?? value.length, place ?? value.length);
    }
    // Said again: how the text ends was said as it opened.
    if (press.gone) tell.add(WRITE_AGAIN);
    if (!letters) return;
    const { selectionStart: from, selectionEnd: to } = box;
    press.box = kept || undefined;
    box.setRangeText(letters, from, to, 'end');
    moveOn(waiting, press, value, from, to, lines);
    const { InputEvent } = /** @type {Window & typeof globalThis} */ (doc.defaultView);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, data: letters, inputType: 'insertText' }));
  }

  keepLetters(canvas, ctrl, () => ({ waiting, passing }));
  showWrites(canvas, ctrl, blockOf);
  dragAcross(canvas);

  return (node, key = '') => {
    const id = node.dataset.blockId ?? '', block = blockOf(id), before = waiting.at(-1);
    if (!ctrl.busy() || ctrl.isReadOnly() || !takesWords(block) || block?.binding != null) return false;
    // F2 on a picture opens its form in the panel.
    if (ctrl.selected.join() !== id || (key === 'F2' && textField(block) === 'caption')) return false;
    // The clicks of a double click wait there already, at their place.
    if (before?.id === id && !before.letters) return true;
    waiting = waiting.filter(({ letters }) => letters);
    choose(id);
    const box = inside(node, -Infinity), words = box?.value ?? drawnWords(node);
    queue({ id, x: 0, y: 0, page: pageOf(), at: words.length, words, box, own: false, draft: false, last: true,
      slow: !!canvas.querySelector('[data-composing]'), letters: '' });
    return true;
  };
}
