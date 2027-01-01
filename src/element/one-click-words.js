// Which blocks, and where in them, one click with the mouse can write (one-click.js).
import { letterAt } from '../canvas/caret-at.js';
import { liveBlock } from '../canvas/grid.js';
import { textField, textHost } from '../canvas/text-host.js';
import { hasText } from '../model/block-words.js';

export const TEXT = '[data-slot="agility-text"]';

/** `at`: the letter in `words`, as they were drawn. `box`: the text that was open there, whose words they are; `own`:
 * it was pressed itself, and the browser put the caret in it; `draft`: it was a new paragraph's, without a block yet.
 * `slow`: a letter was being composed in the open text, which ends in a turn of its own. `gone`: a letter was composed
 * while the text waited, and can't be kept: only a text can compose one. `last`: it wasn't clicked at a place, so the
 * letters go last, whatever the words are by then. `copied`: the paste they came in, with its marks.
 * @typedef {{ id: string, x: number, y: number, page: number, at?: number, words?: string, box?: HTMLTextAreaElement,
 *   own: boolean, draft: boolean, slow: boolean, letters: string, gone?: boolean, last?: boolean,
 *   copied?: Pick<DataTransfer, 'getData'> }} Press */

/** Whether a click can write in `block`. @param {import('../model/types.js').Block | undefined} block */
export function takesWords(block) {
  const field = textField(block);
  return /^(heading|quote|text)$/.test(field ?? '') || (field === 'caption' && block?.binding == null);
}

/** Whether `at` is a picture, or anything else of its block but the words of its caption.
 * @param {import('../model/types.js').Block | undefined} block @param {Element} at */
const besideCaption = (block, at) => textField(block) === 'caption'
  && !hasText(at.closest('figcaption')?.textContent);

/** The panel's form for formatted words stands in the block, right after them (../chrome/paragraph-editor.js). */
const FORM = '[aria-label="Edit paragraph"][role=group]';
/** Whether a press on `at` in `node` isn't for the words of `block`. Beside them is theirs too, but who said a quote
 * isn't, nor a button. While the form is open the words are written there, and a text of the block's own would take the
 * form away. @param {import('../model/types.js').Block | undefined} block @param {HTMLElement} node
 * @param {Element} at */
export const notForWords = (block, node, at) => !!at.closest('footer, button, ui-button')
  || !!node.querySelector(FORM) || besideCaption(block, at);

/** Whether the text of `block` can have several lines. @param {import('../model/types.js').Block | undefined} block */
export const hasLines = (block) => !/^(heading|caption)$/.test(textField(block) ?? '');

/** What a press on `at` is for, or null on a handle. The handles at a block's lower edge reach over its last line, and
 * only a drag uses them: a press that stays still there is for the words under it.
 * @param {HTMLElement} node @param {Element} at @param {{ clientX: number, clientY: number }} where */
export function pressedPart(node, at, { clientX: x, clientY: y }) {
  if (!at.closest('[data-resize], [data-grip]')) return at;
  const host = at.closest('[data-resize=s], [data-resize=se]') && textHost(node), r = host?.getBoundingClientRect();
  return r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? host : null;
}

/** Notes the letter in the words of `node` that `press` is for. @param {Press} press @param {HTMLElement} node */
export function aim(press, node) {
  const host = textHost(node);
  press.at = host ? letterAt(host, press.x, press.y) : undefined;
  press.words = host?.textContent ?? undefined;
}

/** The words drawn in the text of `node`. A picture without a caption has none: what its frame says is of the picture.
 * @param {HTMLElement} node */
export function drawnWords(node) {
  const host = textHost(node);
  return host?.localName === 'figure' ? '' : host?.textContent ?? '';
}

/** The open text in `node` that a press at height `y` is for. A new paragraph's is below the words of the block.
 * @param {HTMLElement} node @param {number} y */
export function inside(node, y) {
  const all = /** @type {NodeListOf<HTMLTextAreaElement>} */ (node.querySelectorAll(TEXT));
  const box = [...all].find((each) => !('draft' in each.dataset)) ?? all[0];
  return box && 'draft' in box.dataset && y < box.getBoundingClientRect().top ? undefined : box;
}

/** Where a click writes, the mouse says so. @param {HTMLElement} canvas
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {(id: string | undefined) => import('../model/types.js').Block | undefined} blockOf */
export function showWrites(canvas, ctrl, blockOf) {
  canvas.addEventListener('pointerover', (ev) => {
    const node = ev.pointerType === 'mouse' ? liveBlock(canvas, ev.target) : null, host = node && textHost(node);
    const at = /** @type {Element} */ (ev.target);
    if (!node || !host?.contains(at)) return;
    const block = blockOf(node.dataset.blockId);
    const writes = takesWords(block) && block?.binding == null && !besideCaption(block, at) && !ctrl.isReadOnly();
    host.style.cursor = writes ? 'text' : '';
  });
}
