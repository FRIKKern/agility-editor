// One click with the mouse in a heading, a paragraph or a quote opens it, with the caret where the button went down.
// The place is noted then, by block and letter, since what follows moves things: the text that was open is finished,
// the page is drawn again, and then the new text opens, all before the next key. An app that has to approve each step
// (`accept`) takes longer. What is typed in the meantime is kept, and goes into the text when it opens; if it can't,
// the author is told which words. Fingers and pens choose the block, as everything that isn't plain words does.
import { letterAt, placeKept } from '../canvas/caret-at.js';
import { canFocusCanvas, deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { textField, textHost } from '../canvas/text-host.js';
import { boundNote, FILLED_SHORT } from '../canvas/bound-note.js';
import { sayKey, sayLost } from './key-note.js';
import { KEY_WAITS, notWritten, WRITE_AGAIN } from './one-click-said.js';

/** `at`: the letter in `words`, as they were drawn. `inside`: the block had its text open, so the place is found when
 * that is finished; `draft`: it was a new paragraph's, without a block yet. `there`: the blocks on the page then.
 * `slow`: a letter was being composed in the open text, which ends in a turn of its own. `gone`: a letter was composed
 * while the text waited, and can't be kept: only a text can compose one.
 * @typedef {{ id: string, x: number, y: number, page: number, at?: number, words?: string, inside: boolean,
 *   draft: boolean, there: Set<string>, slow: boolean, letters: string, gone?: boolean }} Press */

/** A press that moves this far, in px, is a drag, as in ../canvas/pointer.js. */
const STILL = 4;
/** How often an app that hasn't answered is asked again, in ms. */
const AGAIN = 30;
const TEXT = '[data-slot="agility-text"]';
/** The panel's form for formatted words stands in the block, right after them (../chrome/paragraph-editor.js). */
const FORM = '[aria-label="Edit paragraph"][role=group]';
/** While an app decides there is no text yet for these to work in. */
const IN_A_TEXT = /^(Backspace|Delete|Enter|Home|End|Arrow\w+)$/;

/** Whether a click can write in `block`. An old paragraph with its words in `content` opens without them, so a single
 * click doesn't. @param {import('../model/types.js').Block | undefined} block */
function takesWords(block) {
  const field = textField(block);
  return field === 'heading' || field === 'quote'
    || (field === 'text' && !(block?.text == null && block?.content != null));
}

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {(node: HTMLElement) => boolean} open opens a block's text @param {() => void} release ends what the press
 * held back: the text that was open is put in the page */
export function oneClick(canvas, ctrl, open, release) {
  const doc = canvas.ownerDocument;
  /** @type {Press | null} */ let pressed = null;
  /** Clicks whose text isn't open yet. Only the last can be without letters. @type {Press[]} */ let waiting = [];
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

  canvas.addEventListener('pointerdown', (ev) => {
    pressed = null;
    waiting = waiting.filter(({ letters }) => letters);
    if (ev.pointerType !== 'mouse' || ev.isPrimary === false || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const at = /** @type {Element} */ (ev.target), node = liveBlock(canvas, at), id = node?.dataset.blockId ?? '';
    if (!node || at.closest('[data-resize], [data-grip]') || node.dataset.sample) return;
    // Beside the words is the words' too, but who said a quote isn't, nor a button. While the form is open the words
    // are written there, and a text of the block's own would take the form away.
    if (at.closest('footer, button, ui-button') || node.querySelector(FORM)) return;
    // A text that waits for the app's answer takes the caret and the letters itself. If letters wait for another text
    // already, this click waits behind them: the author ends up here.
    const box = /** @type {HTMLTextAreaElement | null} */ (at.closest(TEXT));
    if (isTextInput(ev) && !(waiting.length && box?.dataset.asks === '' && ctrl.busy())) return;
    pressed = { id, x: ev.clientX, y: ev.clientY, page: pageOf(), inside: !!node.querySelector(TEXT),
      draft: !!node.querySelector(`${TEXT}[data-draft]`),
      there: new Set(ctrl.rawSection?.blocks.map((block) => block.id)),
      slow: !!canvas.querySelector('[data-composing]'), letters: '' };
    if (!pressed.inside && takesWords(blockOf(id))) aim(pressed, node);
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
    if (press.inside && ctrl.busy()) choose(press.id);
    // The app may have chosen another block as this one was pressed.
    if (ctrl.selected.length !== 1 || ctrl.selected[0] !== press.id) return;
    release();
    waiting.push(press);
    // A text that was refused before is sent again when the page is drawn, in a turn of its own.
    if (press.slow) setTimeout(next); else queueMicrotask(() => queueMicrotask(() => queueMicrotask(next)));
  });

  /** Opens the text of the first click that waits, once the app has answered. */
  function next() {
    if (!canvas.isConnected) waiting = [];
    if (!waiting.length) return;
    if (ctrl.busy()) { setTimeout(next, AGAIN); return; }
    write(/** @type {Press} */ (waiting.shift()));
    // The author has gone on to another text meanwhile. This one is finished as any other that is left.
    if (waiting.length) { choose(waiting[0].id); setTimeout(next); }
  }

  /** @param {Press} press */
  function write(press) {
    const { letters } = press;
    if (press.inside && press.page === pageOf()) {
      // What was a new paragraph has a block of its own now, and that is what is under the mouse. Any other block there
      // came up when an emptied text went, or by the app, or the page has scrolled: it isn't the one that was pressed.
      const under = liveBlock(canvas, doc.elementFromPoint?.(press.x, press.y) ?? null);
      const id = under?.dataset.blockId ?? '', mine = id === press.id || (press.draft && id && !press.there.has(id));
      if (under && mine && takesWords(blockOf(id))) {
        press.id = id;
        if (!under.querySelector(TEXT)) aim(press, under);
      } else if (press.draft && ctrl.hasBlock(press.id)) {
        // An empty new paragraph is gone. The block above it is chosen, and takes none of its letters.
        if (letters) sayLost(canvas, ...notWritten(letters, 'The text it was for is gone.'));
        return;
      }
    }
    const there = press.page === pageOf() && ctrl.hasBlock(press.id);
    // Refused, a text is still open with its words, and the author is back in it.
    const kept = there ? /** @type {HTMLTextAreaElement | null} */ (nodeOf(press.id)?.querySelector(TEXT)) : null;
    if (kept) kept.focus({ preventScroll: true });
    else if (there && canFocusCanvas(canvas)) {
      choose(press.id);
      const node = nodeOf(press.id);
      if (node && deepActiveElement(canvas) === node) open(node);
    }
    const box = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    if (!box?.matches(TEXT) || !nodeOf(press.id)?.contains(box)) {
      if (letters) sayLost(canvas, ...notWritten(letters, !there ? 'The text it was for is gone.'
        : ctrl.isReadOnly() ? 'This text can’t be edited now.' : 'The text was no longer open.'));
      return;
    }
    // A template's words are marked, for the next letter to replace.
    const place = kept || box.selectionStart !== box.selectionEnd ? undefined
      : placeKept(press.words, press.at, box.value, textField(blockOf(press.id)) !== 'heading');
    if (place !== undefined) box.setSelectionRange(place, place);
    // Said again: how the text ends was said as it opened.
    if (press.gone) sayKey(canvas, ...WRITE_AGAIN);
    if (!letters) return;
    const { value, selectionStart: from } = box;
    box.setRangeText(letters, from, box.selectionEnd, 'end');
    // A click that waits in the same text was aimed at the words as they were.
    for (const later of waiting) {
      if (later.id !== press.id) continue;
      later.at = placeKept(later.words, later.at, value, textField(blockOf(press.id)) !== 'heading');
      if (later.at === undefined) continue;
      if (later.at >= from) later.at += box.value.length - value.length;
      later.words = box.value;
    }
    const { InputEvent } = /** @type {Window & typeof globalThis} */ (doc.defaultView);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, data: letters, inputType: 'insertText' }));
  }

  /** Whether the author is in a text, or has chosen a block meanwhile that no click waits for: its keys are its own.
   * The page itself goes from one waiting block to the next. @param {Event} ev */
  const elsewhere = (ev) => isTextInput(ev)
    || !waiting.some(({ id }) => id === liveBlock(canvas, ev.target)?.dataset.blockId);

  canvas.addEventListener('keydown', (ev) => {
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
  }, true);

  canvas.addEventListener('paste', (ev) => {
    const press = waiting.at(-1), words = ev.clipboardData?.getData('text/plain');
    if (!press || !words || elsewhere(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    press.letters += words;
  }, true);

  // Where a click writes, the mouse says so.
  canvas.addEventListener('pointerover', (ev) => {
    const node = ev.pointerType === 'mouse' ? liveBlock(canvas, ev.target) : null, host = node && textHost(node);
    if (!node || !host?.contains(/** @type {Node} */ (ev.target))) return;
    const block = blockOf(node.dataset.blockId);
    host.style.cursor = takesWords(block) && block?.binding == null && !ctrl.isReadOnly() ? 'text' : '';
  });
}
