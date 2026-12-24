// One click with the mouse in a heading, a paragraph, a quote or the words of a picture's caption opens it, with the
// caret where the button went down. On the picture itself it chooses the block.
// The place is noted then, by block and letter, since what follows moves things: the text that was open is finished,
// the page is drawn again, and then the new text opens, all before the next key. An app that approves each step
// (`accept`) takes longer. What is typed in the meantime is kept, and goes into the text when it opens; if it can't,
// the author is told which words. If they have left the page, they keep the focus, and the letters are stored all the
// same (clicks-left.js). A text opened with Enter, F2 or a double click meanwhile waits its turn too. Fingers and pens
// choose the block, as other blocks do.
import { letterAt, letterInBox, placeKept } from '../canvas/caret-at.js';
import { canFocusCanvas, deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { textField, textHost } from '../canvas/text-host.js';
import { boundNote, FILLED_SHORT } from '../canvas/bound-note.js';
import { moveOn, mustWait, putLeft, settle, TEXT, toTell } from './clicks-left.js';
import { sayKey } from './key-note.js';
import { CLOSED, GONE, KEY_WAITS, NOT_NOW, notWritten, WRITE_AGAIN, writtenLast } from './one-click-said.js';
import { besideCaption, hasLines, pressedPart, takesWords } from './one-click-words.js';

/** `at`: the letter in `words`, as they were drawn. `box`: the text that was open there, whose words they are; `own`:
 * it was pressed itself, and the browser put the caret in it; `draft`: it was a new paragraph's, without a block yet.
 * `slow`: a letter was being composed in the open text, which ends in a turn of its own. `gone`: a letter was composed
 * while the text waited, and can't be kept: only a text can compose one. `last`: it wasn't clicked at a place, so the
 * letters go last, whatever the words are by then.
 * @typedef {{ id: string, x: number, y: number, page: number, at?: number, words?: string, box?: HTMLTextAreaElement,
 *   own: boolean, draft: boolean, slow: boolean, letters: string, gone?: boolean, last?: boolean }} Press */

/** A press that moves this far, in px, is a drag, as in ../canvas/pointer.js. */
const STILL = 4;
/** How often an app that hasn't answered is asked again, in ms. */
const AGAIN = 30;
/** The panel's form for formatted words stands in the block, right after them (../chrome/paragraph-editor.js). */
const FORM = '[aria-label="Edit paragraph"][role=group]';
/** While an app decides there is no text yet for these to work in. */
const IN_A_TEXT = /^(Backspace|Delete|Enter|Home|End|Arrow\w+)$/;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {import('./clicks-left.js').Open} open opens a block's text @param {() => void} release ends what the press
 * held back: the text that was open is put in the page
 * @returns {{ hold: (node: HTMLElement, key?: string) => boolean, take: (ev: KeyboardEvent | ClipboardEvent) => void }}
 *   `hold` lets the text of a chosen block wait while an app decides, and says whether it does. `take`: what the author
 *   types or pastes goes to the text that waits */
export function oneClick(canvas, ctrl, open, release) {
  const doc = canvas.ownerDocument;
  /** @type {Press | null} */ let pressed = null;
  /** Clicks whose text isn't open yet. Only the last can be without letters. @type {Press[]} */ let waiting = [];
  const tell = toTell(canvas);
  /** The block the page chose by itself, on its way from one that waits to the next. */ let passing = '';
  const blockOf = (/** @type {string | undefined} */ id) => ctrl.rawSection?.blocks.find((block) => block.id === id);
  const nodeOf = (/** @type {string} */ id) => selectionFocusTarget(canvas, id, null);
  /** A new number only when the page is replaced. */
  const pageOf = () => ctrl.history().page;

  /** Chooses block `id` where it stands. What was pressed is in sight already, so the page doesn't scroll.
   * @param {string} id */
  function choose(id) {
    if (ctrl.selected.join() !== id) ctrl.setSelection([id]);
    nodeOf(id)?.focus({ preventScroll: true });
  }

  /** @param {Press} press @param {HTMLElement} node */
  function aim(press, node) {
    const host = textHost(node);
    press.at = host ? letterAt(host, press.x, press.y) : undefined;
    press.words = host?.textContent ?? undefined;
  }

  /** The open text in `node` that a press at height `y` is for. A new paragraph's is below the words of the block.
   * @param {HTMLElement} node @param {number} y */
  function inside(node, y) {
    const all = /** @type {NodeListOf<HTMLTextAreaElement>} */ (node.querySelectorAll(TEXT));
    const box = [...all].find((each) => !('draft' in each.dataset)) ?? all[0];
    return box && 'draft' in box.dataset && y < box.getBoundingClientRect().top ? undefined : box;
  }

  canvas.addEventListener('pointerdown', (ev) => {
    pressed = null;
    waiting = waiting.filter(({ letters }) => letters);
    if (ev.pointerType !== 'mouse' || ev.isPrimary === false || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const target = /** @type {Element} */ (ev.target), node = liveBlock(canvas, target);
    const id = node?.dataset.blockId ?? '', at = node && pressedPart(node, target, ev);
    if (!node || !at || node.dataset.sample) return;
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
    release();
    queue(press);
  });

  /** @param {Press} press */
  function queue(press) {
    passing = '';
    waiting.push(press);
    // A text that was refused before is sent again when the page is drawn, in a turn of its own.
    if (press.slow) setTimeout(next); else queueMicrotask(() => queueMicrotask(() => queueMicrotask(next)));
  }

  /** Whether the author has chosen another block since, and writes in none: then no text opens over it. */
  const chosen = () => {
    const at = deepActiveElement(canvas), node = at && liveBlock(canvas, at), id = node?.dataset.blockId;
    return !!node && at === node && id !== passing && id !== waiting.at(-1)?.id;
  };

  /** Opens the text of the first click that waits, once the app has answered. */
  function next() {
    if (!canvas.isConnected) waiting = [];
    if (!waiting.length) { tell.done(); return; }
    if (mustWait(canvas, ctrl, waiting[0])) {
      tell.waits(waiting);
      setTimeout(next, AGAIN);
      return;
    }
    settle(waiting);
    const left = !canFocusCanvas(canvas) || chosen();
    write(/** @type {Press} */ (waiting.shift()), left);
    if (!waiting.length) { tell.done(); return; }
    // The author has gone on to another text meanwhile. This one is finished as any other that is left.
    if (!left && canFocusCanvas(canvas) && ctrl.hasBlock(waiting[0].id)) choose(passing = waiting[0].id);
    setTimeout(next);
  }

  /** @param {Press} press @param {boolean} left the author is somewhere else, and keeps the focus */
  function write(press, left) {
    const { letters } = press;
    const there = press.page === pageOf() && ctrl.hasBlock(press.id);
    if (there && left) {
      const said = letters ? putLeft(canvas, ctrl, open, press, waiting) : null;
      if (said) tell.add(said);
      if (press.gone) tell.add(WRITE_AGAIN);
      return;
    }
    // Refused, a text is still open with its words, and the author is back in it.
    const kept = there && (press.box ?? /** @type {HTMLTextAreaElement | null} */ (nodeOf(press.id)
      ?.querySelector(letters ? `${TEXT}:not([data-draft])` : TEXT)));
    if (kept) kept.focus({ preventScroll: true });
    else if (there) {
      choose(press.id);
      const node = nodeOf(press.id);
      if (node && deepActiveElement(canvas) === node) open(node);
    }
    const box = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    if (!box?.matches(TEXT) || !nodeOf(press.id)?.contains(box)) {
      if (letters) tell.add(notWritten(letters, !there ? GONE : ctrl.isReadOnly() ? NOT_NOW : CLOSED));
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

  /** Whether the author is in a text, or has chosen a block meanwhile that isn't the last one that waits: its keys are
   * its own. @param {Event} ev */
  const elsewhere = (ev) => {
    const id = liveBlock(canvas, ev.target)?.dataset.blockId, last = id === waiting.at(-1)?.id;
    return isTextInput(ev) || !(last || (id === passing && waiting.some((each) => each.id === id)));
  };

  /** @param {KeyboardEvent} ev */
  function takeKey(ev) {
    const press = waiting.at(-1);
    if (!press || elsewhere(ev) || ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph'))) return;
    if (ev.isComposing || ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key)) {
      press.gone = true;
      sayKey(canvas, ...WRITE_AGAIN);
      return;
    }
    const letter = [...ev.key].length === 1, out = ev.key === 'Escape' || ev.key === 'Tab';
    // The author doesn't want the text after all.
    if (out && !press.letters) { waiting.pop(); return; }
    if (!letter && !out && !IN_A_TEXT.test(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (letter) press.letters += ev.key;
    else if (ev.key === 'Backspace' && press.letters) press.letters = [...press.letters].slice(0, -1).join('');
    else sayKey(canvas, ...KEY_WAITS);
  }
  canvas.addEventListener('keydown', takeKey, true);

  /** @param {ClipboardEvent} ev */
  function takePaste(ev) {
    const press = waiting.at(-1), words = ev.clipboardData?.getData('text/plain');
    if (!press || !words || elsewhere(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    press.letters += words;
  }
  canvas.addEventListener('paste', takePaste, true);

  // Where a click writes, the mouse says so.
  canvas.addEventListener('pointerover', (ev) => {
    const node = ev.pointerType === 'mouse' ? liveBlock(canvas, ev.target) : null, host = node && textHost(node);
    const at = /** @type {Element} */ (ev.target);
    if (!node || !host?.contains(at)) return;
    const block = blockOf(node.dataset.blockId);
    const writes = takesWords(block) && block?.binding == null && !besideCaption(block, at) && !ctrl.isReadOnly();
    host.style.cursor = writes ? 'text' : '';
  });

  /** @param {HTMLElement} node */
  function hold(node, key = '') {
    const id = node.dataset.blockId ?? '', block = blockOf(id), before = waiting.at(-1);
    if (!ctrl.busy() || ctrl.isReadOnly() || !takesWords(block) || block?.binding != null) return false;
    // F2 on a picture opens its form in the panel.
    if (ctrl.selected.join() !== id || (key === 'F2' && textField(block) === 'caption')) return false;
    // The clicks of a double click wait there already, at their place.
    if (before?.id === id && !before.letters) return true;
    waiting = waiting.filter(({ letters }) => letters);
    choose(id);
    const box = inside(node, -Infinity), words = box?.value ?? textHost(node)?.textContent ?? '';
    queue({ id, x: 0, y: 0, page: pageOf(), at: words.length, words, box, own: false, draft: false, last: true,
      slow: !!canvas.querySelector('[data-composing]'), letters: '' });
    return true;
  }
  return { hold, take: (ev) => 'clipboardData' in ev ? takePaste(ev) : takeKey(ev) };
}
