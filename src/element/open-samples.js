// One click or tap on "Title" or "Start writing" opens the text: there is nothing there to lose. So does the first
// letter, or words that are pasted, when the block itself has focus, and they go into the text.
export { drawSamples } from '../canvas/sample-words.js';
import { blockHandle } from '../canvas/block-handle.js';
import { byTouch } from '../canvas/hands.js';
import { deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { oneClick } from './one-click.js';
import { keepForBlock } from './kept-letters.js';
import { pasteLines, pasteWords } from './paste-words.js';
import { isBlankPage, mayBeEmpty, sampleOf, START, titleOf } from '../model/new-page.js';
import { sayLetters } from './say-letters.js';
import { selectAcross } from './select-across.js';

export { noText } from './say-letters.js';

/** The field, if it holds a picture's caption or a button's words. @param {string | null} field */
export const inlineOf = (field) => field === 'caption' || field === 'label' ? field : undefined;

/** What the text of block `id` is when it has no words. `sample`: it may be left so, and shows this word then. `name`:
 * it has none now, and is called this. `above`: the title it stands under. `blank`: nothing is written on the page.
 * `quiet`: nothing is said of how to go on: under the title of a blank page, and by touch in any text without words.
 * @param {Document} doc @param {import('../model/types.js').Section | null} section @param {string} id
 * @param {string | null} field
 * @returns {{ sample: string, name: string, above?: string, blank: boolean, quiet: boolean }} */
export function emptyText(doc, section, id, field) {
  const none = { sample: '', name: '', blank: false, quiet: false };
  if (!section || (field !== 'heading' && field !== 'text')) return none;
  const sample = mayBeEmpty(section, id), name = sampleOf(section, id), blank = name !== '' && isBlankPage(section);
  const above = sample === START ? titleOf(section)?.id : undefined;
  return { sample, name, above, blank, quiet: name !== '' && ((blank && !!above) || byTouch(doc)) };
}

/** A press that has moved further than this, in px, was a drag. */
const STILL = 5;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {import('./clicks-left.js').Open} open opens a block's text @param {() => void} release ends what the press
 * held back: the text that was open is put in the page first, which draws the canvas anew
 * @returns {{ write: (id: string) => boolean, hold: ReturnType<typeof oneClick>,
 *   keep: (trigger: HTMLElement, id: string, answer: Promise<string>, no: string) => void }} `write` puts it in block
 *   `id`, and `hold` is what one-click.js gives */
export function openSamples(canvas, ctrl, open, release) {
  /** @param {string | undefined} id @param {boolean} [pressed] by mouse: it is in sight, and the page doesn't scroll */
  const write = (id = '', pressed = false) => {
    if (pressed) {
      ctrl.setSelection([id]);
      selectionFocusTarget(canvas, id, null)?.focus({ preventScroll: true });
    }
    const node = pressed || ctrl.focusBlock(id) ? selectionFocusTarget(canvas, id, null) : null;
    return Boolean(node) && deepActiveElement(canvas) === node && open(/** @type {HTMLElement} */ (node));
  };
  blockHandle(canvas, {
    locked: () => ctrl.isReadOnly(), chosen: () => ctrl.selected, choose: (id) => ctrl.focusBlock(id),
    block: (id) => ctrl.rawSection?.blocks.find((block) => block.id === id),
    fields: () => /** @type {import('./bp-agility.js').BpAgility} */ (canvas.parentElement).fields,
  });
  const hold = oneClick(canvas, ctrl, open, release);
  let x = 0, y = 0, mouse = false;
  /** The sample word the mouse went down on, until it is up again or has moved: then it was a drag.
   * @type {{ on: Element, id: string } | null} */ let pressed = null;
  /** Whether that opened the text as the button came up. */ let opened = false;
  const far = (/** @type {MouseEvent} */ ev) => Math.hypot(ev.clientX - x, ev.clientY - y) > STILL;
  canvas.addEventListener('pointerdown', (ev) => {
    x = ev.clientX;
    y = ev.clientY;
    mouse = ev.pointerType === 'mouse';
    opened = false;
    const on = /** @type {Element} */ (ev.target), node = liveBlock(canvas, on);
    pressed = mouse && !ev.button && !ev.shiftKey && !ev.ctrlKey && !isTextInput(ev) && node?.dataset.sample
      && !on.closest('[data-resize], [data-grip]') ? { on, id: node.dataset.blockId ?? '' } : null;
  });
  canvas.addEventListener('pointermove', (ev) => { if (far(ev)) pressed = null; });
  canvas.addEventListener('pointercancel', () => { pressed = null; });
  // An app's answer drew the page anew under the button. What was pressed is gone, and then a browser sends no click.
  canvas.addEventListener('pointerup', (ev) => {
    const press = pressed;
    pressed = null;
    if (!press || press.on.isConnected || ev.pointerType !== 'mouse' || ev.button || ev.shiftKey || far(ev)) return;
    release();
    const sample = () => selectionFocusTarget(canvas, press.id, null);
    if (!sample()?.dataset.sample) return;
    opened = write(press.id, true);
    // The text that was open is on its way to the app now, so this one waits for the answer.
    const node = opened ? null : sample();
    if (node) opened = hold(node);
  });
  canvas.addEventListener('click', (ev) => {
    // The same press, where a click comes after all. A screen reader's own press has no place, and `detail` is 0.
    if (opened && ev.detail) { opened = false; return; }
    if (isTextInput(ev) || ev.shiftKey) return;
    if (ev.detail && far(ev)) return;
    // A press captures the pointer, so the click lands on the canvas itself.
    const at = ev.target === canvas ? canvas.ownerDocument.elementFromPoint?.(ev.clientX, ev.clientY) ?? null
      : /** @type {Element} */ (ev.target);
    const node = liveBlock(canvas, at), id = node?.dataset.blockId ?? '';
    if (!node || at?.closest('[data-resize], [data-grip]')) return;
    // Beside a text that is open in the same block: it may have been emptied just now.
    if (!node.dataset.sample && !node.querySelector('[data-slot="agility-text"]')) return;
    release();
    if (!selectionFocusTarget(canvas, id, null)?.dataset.sample || write(id, mouse)) return;
    // The app hasn't answered the last step yet: the text opens once it has, with what is typed meanwhile.
    const late = selectionFocusTarget(canvas, id, null);
    if (late) hold(late);
  });
  /** @param {Event} ev @returns {HTMLElement | null} the block itself has focus, and waits for its first words */
  const waits = (ev) => {
    const node = liveBlock(canvas, ev.target);
    return ev.target === node && node?.dataset.sample && !ev.defaultPrevented && !ctrl.lifted() ? node : null;
  };
  canvas.addEventListener('keydown', (ev) => {
    const node = waits(ev), third = ev.getModifierState?.('AltGraph');
    if (!node || ev.metaKey || (ev.ctrlKey && !third)) return;
    // A letter, one that is typed with Alt, or the start of one that is composed. The browser puts it where focus is
    // once this is over.
    if ((ev.key !== ' ' && [...ev.key].length === 1) || ev.key === 'Dead' || ev.keyCode === 229) open(node);
  });
  canvas.addEventListener('paste', (ev) => {
    if (isTextInput(ev) && !ev.defaultPrevented) {
      const box = /** @type {HTMLTextAreaElement} */ (ev.target);
      if (pasteLines(box, pasteWords(ev))) ev.preventDefault();
      return;
    }
    const node = waits(ev);
    if (!node) return;
    const words = pasteWords(ev);
    if (!words || !open(node)) return;
    const box = /** @type {HTMLTextAreaElement} */ (deepActiveElement(canvas));
    ev.preventDefault();
    if (pasteLines(box, words)) return;
    const win = /** @type {Window & typeof globalThis} */ (canvas.ownerDocument.defaultView);
    box.setRangeText(words, 0, 0, 'end');
    box.dispatchEvent(new win.InputEvent('input', { bubbles: true, data: words, inputType: 'insertFromPaste' }));
  });
  sayLetters(canvas, ctrl);
  selectAcross(canvas);
  return { write, hold, keep: (trigger, id, answer, no) => keepForBlock(canvas, ctrl, open, trigger, id, answer, no) };
}
