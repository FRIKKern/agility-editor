// Undo and Redo end an open text, since the page is drawn again. The author goes on writing, so the caret goes back
// into a text once the step is through: the one whose words the step changed, else the one the author was in. Without
// it the next letters would go nowhere, and nobody would be told.
import { afterText } from '../canvas/end-text.js';
import { textField } from '../canvas/text-host.js';
import { canFocusCanvas, deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';

/** @typedef {import('./controller.js').createController} Create */
/** @typedef {import('../model/types.js').Section | null} Page */
/** @typedef {{ id: string, text: string, at: number, page: Page, epoch: number }} Place where the author was */

const blockOf = (/** @type {Page} */ page, /** @type {string} */ id) => page?.blocks.find((block) => block.id === id);
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
const textIn = (/** @type {HTMLElement} */ canvas) => /** @type {HTMLTextAreaElement | null} */ (
  deepActiveElement(canvas)?.closest('[data-slot="agility-text"]') ?? null);

/** Where `now` was changed from `was`: right after what came in, or where something went. In "a b c" that becomes "a c"
 * either space can have gone, and then the caret tells: it stood right after the change.
 * @param {string} was @param {string} now @param {number} [at] the caret in `was` */
export function changeEnd(was, now, at = -1) {
  const place = at + now.length - was.length, from = Math.min(at, place);
  if (from >= 0 && was.slice(0, from) === now.slice(0, from) && was.slice(at) === now.slice(place)) return place;
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return now.length - tail;
}

/** Takes one step back or forth, and puts the caret back into a text when it was in one.
 * @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {(node: HTMLElement) => boolean} open
 * @param {'undo' | 'redo'} side */
export function backToText(canvas, ctrl, open, side) {
  const step = () => afterText(canvas, () => ctrl[side]());
  const box = textIn(canvas), editor = canvas.parentElement;
  const id = box?.closest('[data-slot="agility-block"]')?.getAttribute('data-block-id');
  if (!box || !id || !editor) return step();
  /** @type {Place} */ const from = { id, text: box.value, at: box.selectionEnd, page: ctrl.rawSection,
    epoch: ctrl.epoch };
  const types = ['bp-agility:ops', 'bp-agility:error'];
  const done = () => { for (const type of types) editor.removeEventListener(type, over); };
  /** The step is through, or was refused. A text that is finished first has an answer of its own. */
  const over = (/** @type {Event} */ ev) => {
    if (ev.type === types[0] && !(/** @type {CustomEvent} */ (ev).detail.history)) return;
    done();
    goBack(canvas, ctrl, open, from);
  };
  // Before the page says what was undone: that is the last word, not how the text ends.
  for (const type of types) editor.addEventListener(type, over);
  const took = step();
  // No step was needed: the text got back the words it had.
  if (!ctrl.busy()) { done(); goBack(canvas, ctrl, open, from); }
  return took;
}

/** Where the caret goes in another block than the author's own. The half that came with a split is written from its
 * start, and where one is joined again, from where the two meet.
 * @param {string} value @param {import('../model/types.js').Block | undefined} was the block before the step
 * @param {boolean} split the author's own block was changed too @param {boolean} joined it is gone */
function placeIn(value, was, split, joined) {
  if (!was) return split ? 0 : value.length;
  const old = String(was[textField(was) ?? ''] ?? '');
  return joined && value.startsWith(old) ? old.length : changeEnd(old, value);
}

/** @param {HTMLElement} canvas @param {ReturnType<Create>} ctrl @param {(node: HTMLElement) => boolean} open
 * @param {Place} from */
function goBack(canvas, ctrl, open, { id, text, at, page, epoch }) {
  // Another page, an open text, or focus that has gone on to something else.
  if (epoch !== ctrl.epoch || textIn(canvas) || !canFocusCanvas(canvas)) return;
  const now = ctrl.rawSection, [landed] = ctrl.selected.length === 1 ? ctrl.selected : [];
  const changed = (/** @type {string} */ other) => !same(blockOf(page, other), blockOf(now, other));
  const order = landed && (changed(landed) || !blockOf(now, id)) ? [landed, id] : [id, landed];
  for (const target of order) {
    if (!target || !blockOf(now, target)) continue;
    if (ctrl.selected.length !== 1 || ctrl.selected[0] !== target) ctrl.focusBlock(target);
    const node = selectionFocusTarget(canvas, target, null);
    if (!node || !open(node)) continue;
    const box = textIn(canvas);
    // Sample words are marked, for the next letter to replace.
    if (!box || box.selectionStart !== box.selectionEnd) return;
    const place = target === id ? changeEnd(text, box.value, at)
      : placeIn(box.value, blockOf(page, target), changed(id), !blockOf(now, id));
    box.setSelectionRange(place, place);
    return;
  }
}
