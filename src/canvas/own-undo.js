// The page's own Undo and Redo while a text is open. The text shows what the step takes back until the app has
// answered, and until a letter that is being composed is done, and the author can write on in it all the while. Sent as
// it stands, it would bring back what the step took. So it is noted which letters are from before, and the text gets
// what the step made of those, with the new letters where the author wrote them.
import { canFocusCanvas, deepActiveElement } from './canvas-focus.js';
import { alike, charactersIn } from './changed-words.js';
import { COMPOSING } from './composing.js';
import { editOf } from './kept-text.js';

const TEXT = '[data-slot="agility-text"]', CANVAS = '[data-slot="agility-canvas"]';
/** How many of the author's steps are on their way, by canvas. A text that is closed meanwhile isn't told of them.
 * @type {WeakMap<Element, number>} */ const coming = new WeakMap();
/** `words`: what the page had for the text. `now`: what stands in it, and `from`: where in `words` each letter of that
 * is from, -1 for a new one. `own`: what the step made of the words, until the text has it too.
 * @typedef {{ words: string, now: string, from: number[], own?: string }} Note */
/** @type {WeakMap<Element, Note>} */ const notes = new WeakMap();
/** The texts that were open when the author pressed Undo or Redo. They close as the step is drawn. One that was opened
 * since, while another step is still on its way, stays. @type {WeakSet<Element>} */ const pressed = new WeakSet();
/** Those that stayed, with other words. @type {WeakSet<Element>} */ const stayed = new WeakSet();
/** @type {WeakSet<Element>} */ const followed = new WeakSet();

/** Notes what is written in `box`, one change at a time. @param {HTMLTextAreaElement} box @returns {Note} */
function note(box) {
  const { value } = box, words = editOf(box)?.words ?? value;
  let at = notes.get(box);
  if (at?.words !== words) {
    notes.set(box, at = { words, now: words, from: Array.from({ length: words.length }, (_, i) => i) });
  }
  const { head, tail } = alike(at.now, value), { from } = at;
  at.from = [...from.slice(0, head), ...Array(value.length - head - tail).fill(-1), ...from.slice(from.length - tail)];
  at.now = value;
  return at;
}

/** What the step made of the words, `own`, with the letters written since, and where `places` in the text are then.
 * Words that the step brings stay out only where the author has written over the very place they belong in.
 * @param {Note} noted @param {string} own @param {number[]} places */
function takenBack({ words, now, from }, own, places) {
  const a = charactersIn(words), b = charactersIn(own), { head, tail } = alike(a, b);
  const start = a.slice(0, head).join('').length, end = a.slice(0, a.length - tail).join('').length;
  const goes = (/** @type {number} */ at) => at >= start && at < end;
  const first = from.findIndex(goes), before = from.findLastIndex((at) => at >= 0 && at < start);
  const after = from.findIndex((at) => at >= end);
  const over = start < end ? first < 0 : start > 0 && end < words.length && before < 0 && after < 0;
  const brought = over ? '' : b.slice(head, b.length - tail).join('');
  const place = first >= 0 ? first : before >= 0 || !start ? before + 1 : after < 0 ? now.length : after;
  const stays = (/** @type {number} */ a, /** @type {number} */ b) =>
    now.slice(a, b).split('').filter((_, i) => !goes(from[a + i])).join('');
  return { text: stays(0, place) + brought + stays(place, now.length),
    // A letter goes on after what was brought, unless the author has just written right before that.
    at: places.map((at) => stays(0, at).length
      + (at > place || (at === place && from[at - 1] !== -1) ? brought.length : 0)) };
}

/** Gives the text what the step made of it, once no letter is being composed. @param {HTMLTextAreaElement} box
 * @param {boolean} [left] leaving ends a letter too */
export function hasStep(box, left = false) {
  const edit = editOf(box);
  if (!edit || notes.get(box)?.own === undefined || (!left && box.hasAttribute(COMPOSING))) return;
  const noted = note(box), { now, own = '' } = noted;
  const { text, at: [from, to] } = takenBack(noted, own, [box.selectionStart, box.selectionEnd]);
  notes.delete(box);
  edit.words = own;
  if (edit.refused === now) edit.refused = text;
  if (text === now) return;
  box.value = text;
  box.setSelectionRange(from, to);
}

/** From when a step is on its way. The text has it before a key or leaving finishes the text.
 * @param {HTMLTextAreaElement} box */
function follow(box) {
  if (followed.has(box)) return;
  followed.add(box);
  box.addEventListener('input', () => { if (editOf(box)?.away || notes.has(box)) note(box); });
  box.addEventListener('keydown', (ev) => { if (!ev.isComposing && ev.keyCode !== 229) hasStep(box); }, true);
  box.addEventListener('blur', () => {
    if (box.hasAttribute(COMPOSING)) setTimeout(() => hasStep(box, true));
    else hasStep(box);
  }, true);
}

/** The page's own Undo and Redo end an open text: it closes as their step is drawn (end-text.js), and not before, when
 * an app takes its time to answer. If the step isn't taken after all, the text stays (`stepOver`).
 * @param {Element} box @param {() => boolean} step @returns {boolean} whether the step was taken */
export function drawnAway(box, step) {
  const edit = editOf(box), canvas = box.closest(CANVAS);
  if (!edit || !canvas) return step(); // it is closed already
  follow(/** @type {HTMLTextAreaElement} */ (box));
  pressed.add(box);
  edit.away = (edit.away ?? 0) + 1;
  coming.set(canvas, (coming.get(canvas) ?? 0) + 1);
  const took = step();
  if (!took && edit.away) edit.away--;
  if (!took) coming.set(canvas, Math.max(0, (coming.get(canvas) ?? 0) - 1));
  return took;
}

/** The author goes on from `box` in `next`, and so do the steps that are still on their way.
 * @param {HTMLTextAreaElement} box @param {HTMLTextAreaElement} next */
export function awaySince(box, next) {
  const edit = editOf(next), away = editOf(box)?.away && coming.get(/** @type {Element} */ (next.closest(CANVAS)));
  if (!edit || !away) return;
  edit.away = away;
  follow(next);
}

/** Whether the page may put the focus on the chosen block as a step is drawn. Not when that would take the author out
 * of a text that the step left open. @param {HTMLElement | null} canvas */
export const mayFocus = (canvas) => canFocusCanvas(canvas)
  && !stayed.has(/** @type {Element} */ (deepActiveElement(/** @type {HTMLElement} */ (canvas))));

/** A step that was to close an open text is `done`, and drawn next, or it isn't coming: it was refused or cancelled.
 * @param {HTMLElement | null} canvas @param {boolean} done */
export function stepOver(canvas, done) {
  if (canvas) coming.set(canvas, done ? Math.max(0, (coming.get(canvas) ?? 0) - 1) : 0);
  for (const box of /** @type {Iterable<HTMLTextAreaElement>} */ (canvas?.querySelectorAll(TEXT) ?? [])) {
    const edit = editOf(box);
    if (!edit?.away) continue;
    edit.away = done ? edit.away - 1 : 0;
    // Words that waited for it are sent as the page is drawn, and a step that isn't coming draws nothing by itself.
    if (!done && edit.waits) queueMicrotask(() => edit.draw?.());
    // The letter goes on through the next step too, in the same text: no other could be opened before that is answered.
    const on = !!edit.away && box.hasAttribute(COMPOSING);
    const own = done ? edit.undone?.(pressed.has(box), on) : null;
    if (typeof own !== 'string') continue;
    if (on) pressed.delete(box);
    if (!pressed.has(box) && own !== edit.words) stayed.add(box);
    follow(box);
    note(box).own = own;
    hasStep(box);
  }
}
