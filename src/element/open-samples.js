// One click or tap on "Title" or "Start writing" opens the text: there is nothing there to lose. So does the first
// letter, or words that are pasted, when the block itself has focus, and they go into the text.
export { drawSamples } from '../canvas/sample-words.js';
import { blockHandle } from '../canvas/block-handle.js';
import { byTouch } from '../canvas/hands.js';
import { deepActiveElement, isTextInput, liveBlock, selectionFocusTarget } from '../canvas/grid.js';
import { oneClick } from './one-click.js';
import { isBlankPage, mayBeEmpty, sampleOf, START, titleOf } from '../model/new-page.js';
import { sayLetters } from './say-letters.js';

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
 * @param {(node: HTMLElement) => boolean} open opens a block's text
 * @param {Parameters<typeof oneClick>[3]} hand `release` ends what the press held back: the text that was open is put
 *   in the page first, which draws the canvas anew
 * @returns {{ write: (id: string) => boolean, hold: ReturnType<typeof oneClick>['hold'] }} `write` puts the cursor
 *   in block `id`, and `hold` is what one-click.js gives */
export function openSamples(canvas, ctrl, open, hand) {
  /** @param {string | undefined} id @param {boolean} [pressed] by mouse: it is in sight, and the page doesn't scroll */
  const write = (id = '', pressed = false) => {
    if (pressed) {
      ctrl.setSelection([id]);
      selectionFocusTarget(canvas, id, null)?.focus({ preventScroll: true });
    }
    const node = pressed || ctrl.focusBlock(id) ? selectionFocusTarget(canvas, id, null) : null;
    return Boolean(node) && deepActiveElement(canvas) === node && (hold(/** @type {HTMLElement} */ (node))
      || open(/** @type {HTMLElement} */ (node)));
  };
  blockHandle(canvas, {
    locked: () => ctrl.isReadOnly(), chosen: () => ctrl.selected, choose: (id) => ctrl.focusBlock(id),
    block: (id) => ctrl.rawSection?.blocks.find((block) => block.id === id),
    fields: () => /** @type {import('./bp-agility.js').BpAgility} */ (canvas.parentElement).fields,
  });
  // Before an app has answered no text can open, so it waits as after a click in another text.
  const { hold, take } = oneClick(canvas, ctrl, open, hand);
  let x = 0, y = 0, mouse = false;
  canvas.addEventListener('pointerdown', (ev) => {
    x = ev.clientX;
    y = ev.clientY;
    mouse = ev.pointerType === 'mouse';
  });
  canvas.addEventListener('click', (ev) => {
    if (isTextInput(ev) || ev.shiftKey) return;
    // A screen reader's own press has no place, and `detail` is 0.
    if (ev.detail && Math.hypot(ev.clientX - x, ev.clientY - y) > STILL) return;
    // A press captures the pointer, so the click lands on the canvas itself.
    const at = ev.target === canvas ? canvas.ownerDocument.elementFromPoint?.(ev.clientX, ev.clientY) ?? null
      : /** @type {Element} */ (ev.target);
    const node = liveBlock(canvas, at), id = node?.dataset.blockId ?? '';
    if (!node || at?.closest('[data-resize], [data-grip]')) return;
    // Beside a text that is open in the same block: it may have been emptied just now.
    if (!node.dataset.sample && !node.querySelector('[data-slot="agility-text"]')) return;
    hand.release();
    if (selectionFocusTarget(canvas, id, null)?.dataset.sample) write(id, mouse);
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
    if ((ev.key === ' ' || [...ev.key].length !== 1) && ev.key !== 'Dead' && ev.keyCode !== 229) return;
    if (hold(node)) take(ev); else open(node);
  });
  canvas.addEventListener('paste', (ev) => {
    const node = waits(ev), words = ev.clipboardData?.getData('text/plain');
    if (!node || !words || ev.clipboardData?.files?.length) return;
    if (hold(node)) { take(ev); return; }
    if (!open(node)) return;
    const box = /** @type {HTMLTextAreaElement} */ (deepActiveElement(canvas));
    const win = /** @type {Window & typeof globalThis} */ (canvas.ownerDocument.defaultView);
    box.setRangeText(words, 0, 0, 'end');
    box.dispatchEvent(new win.InputEvent('input', { bubbles: true, data: words, inputType: 'insertFromPaste' }));
    ev.preventDefault();
  });
  sayLetters(canvas, ctrl);
  return { write, hold };
}
