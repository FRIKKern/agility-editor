// The words a keyboard lift, move or drop says, and how an open text ends: a polite status in the bar's own place for
// words, there, empty, from the first selection sync, so screen readers hear its first words.
// It empties when the selection changes or the section is replaced, or when focus goes on to something outside the
// canvas; what can't have been read yet can stand longer (still-said.js). A mouse gives Undo and Redo the focus as it
// goes down, and they answer as it comes up: until then the old words stand, or the page would show through where they
// hung (../chrome/said-hang.js).
import { stopMark } from '../canvas/chosen-frame.js';
import { letForm } from '../canvas/open-form.js';
import { stepName } from '../model/block-said.js';
import { typeName } from '../model/block-type-name.js';
import { fieldsSaid } from '../chrome/fields-said.js';
import { withShort } from '../chrome/said-fit.js';
import { emptySaid, putSaid, saidPlace, sayIn, stopSaid } from '../chrome/said-place.js';
import { announce } from './canvas-said.js';
import { saidNow, stillSaid, untilRead } from './still-said.js';

/** `said`: what sayKey was last given. `turn`: a new number when it speaks, and when the page is replaced.
 * `aside`: how many of those `sayReplaced` doesn't count.
 * @type {WeakMap<HTMLElement, import('./still-said.js').Said & { ids: string, section?: object | null, frame?: string,
 *   said: string, turn: number, aside: number }>} */
const notes = new WeakMap();
const STEPS = 'ui-button[aria-label=Undo], ui-button[aria-label=Redo]';
/** How long the old words wait for those of Undo or Redo, in ms. */
const ANSWER = 1000;

/** @param {HTMLElement} canvas */
function noteOf(canvas) {
  let entry = notes.get(canvas);
  if (!entry) {
    const note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-key-note';
    note.setAttribute('role', 'status');
    note.style.cssText = 'margin:0';
    entry = { note, ids: '', said: '', turn: 0, aside: 0 };
    notes.set(canvas, entry);
    canvas.addEventListener('focusout', (ev) => {
      const next = /** @type {Element | null} */ (/** @type {FocusEvent} */ (ev).relatedTarget);
      // A re-render blurs to nowhere; only focus that lands outside the canvas ends what the note says.
      if (!next || canvas.contains(next) || !note.textContent) return;
      // A button takes it away, so that it never lies over what that opens.
      if (!next.closest?.('ui-button') && stillSaid(entry)) return;
      const { turn } = entry, win = canvas.ownerDocument.defaultView;
      if (!win || !next.closest?.(STEPS)) sayIn(note, '');
      else win.setTimeout(() => { if (entry.turn === turn && note.textContent) sayIn(note, ''); }, ANSWER);
    });
  }
  const { note } = entry, editor = canvas.parentElement;
  if (editor && !(saidPlace(editor) ?? editor).contains(note)) {
    const how = { fits: true, empty: () => sayIn(note, ''), ...untilRead(entry) };
    if (!putSaid(editor, [note], 'answer', how)) editor.append(note);
  }
  return entry;
}

/** Whether what was said stands still when the author goes on. @param {HTMLElement} canvas */
export const standing = (canvas) => stillSaid(noteOf(canvas));

/** Says `text` in the bar, polite and visible. Advice that holds only for one layout comes with the `section` it was
 * worked out from. `quiet`: it is read out already. `help`: how to write, which stays in its place.
 * `later`: it stands until it can have been read, and what it says once the author has gone on.
 * @param {HTMLElement | null} canvas @param {string} text
 * @param {import('../chrome/said-fit.js').Fewer & {
 *   section?: object | null, words?: boolean, quiet?: boolean, stale?: boolean, help?: boolean,
 *   later?: import('./still-said.js').Later, over?: string }} [how] */
export function sayKey(canvas, text, { section = null, words = false, quiet = false, stale = false, help = false,
  later, over, ...fewer } = {}) {
  if (stale) { sayStale(canvas, text); return; }
  if (!canvas?.parentNode) return;
  const now = keySaid(canvas), again = text === over;
  if (over && now !== over && (now || !again)) {
    // An alert just given isn't cut off.
    if (text && !(again && noteOf(canvas).note.matches('[data-quiet]'))) announce(canvas, text);
    return;
  }
  // A text that says nothing of how it ends takes nothing away.
  if (help && !text && standing(canvas)) return;
  const entry = noteOf(canvas);
  Object.assign(entry, { section, frame: canvas.dataset.frame, said: text }, saidNow(entry.note, later));
  if (text) entry.turn++;
  // Then it stands beside what went wrong, and isn't covered by it (said-place.js).
  entry.note.toggleAttribute('data-words', words);
  entry.note.toggleAttribute('data-quiet', quiet);
  entry.note.toggleAttribute('data-help', help);
  sayIn(entry.note, text, fewer);
}

/** A step was refused: the canvas alert reads it out at once, and here it can be seen. It stands beside refused words
 * (not-saved.js), what is wrong in a field and that the page couldn't be drawn (`sayStale`): all are true at once. A
 * save that failed covers it. @param {HTMLElement} canvas @param {string} text @param {string} short
 * @param {boolean} [aside] nothing was done, so it silences nothing: not `sayReplaced`, nor words that still wait */
export function sayNo(canvas, text, short, aside = false) {
  announce(canvas, text);
  const entry = noteOf(canvas);
  if (aside && entry.note.hasAttribute('data-words') && entry.note.textContent) return;
  if (aside) entry.aside++;
  sayKey(canvas, text, { short, beside: true, quiet: true });
}

/** The line that says that the page couldn't be drawn. @type {WeakMap<HTMLElement, HTMLElement>} */
const staleNotes = new WeakMap();

/** Says that what is seen may be out of date, until the page is drawn again (`text` is '' then). It never hides that a
 * save failed, but stands beside it, and says the same only once. @param {HTMLElement | null} canvas
 * @param {string} text */
export function sayStale(canvas, text) {
  const editor = canvas?.parentElement;
  if (!canvas || !editor || (staleNotes.get(canvas)?.textContent ?? '') === text) return;
  let note = staleNotes.get(canvas);
  if (!note) {
    note = canvas.ownerDocument.createElement('p');
    note.dataset.slot = 'agility-stale-note';
    note.setAttribute('role', 'status');
    note.setAttribute('data-words', '');
    note.style.cssText = 'margin:0';
    staleNotes.set(canvas, note);
  }
  const line = note;
  if (!(saidPlace(editor) ?? editor).contains(line)
    && !putSaid(editor, [line], 'fault', { empty: () => sayIn(line, '') })) editor.append(line);
  sayIn(line, text);
}

/** What stands in the note now. @param {HTMLElement} canvas */
export const keySaid = (canvas) => notes.get(canvas)?.note.textContent ?? '';

/** Says which of the author's words are lost. The next thing said doesn't take that away before it is read.
 * @param {HTMLElement} canvas @param {string} text
 * @param {{ short: string, now?: () => string }} how `now`: what is true of them later, '' when they are back */
export function sayLost(canvas, text, { short, now = () => text }) {
  const editor = canvas.parentElement, told = () => now() && withShort(now(), short);
  if (editor && saidPlace(editor)) fieldsSaid(editor).gone(told);
  else if (told()) sayKey(canvas, text, { short });
}

/** Says which of the author's words still wait, or where they went: beside an error too, and only for as long as it is
 * so. Without `text` that is over, and what else is said by now stays. @param {HTMLElement} canvas
 * @param {string} text @param {import('../chrome/said-fit.js').Fewer} [how] */
export function sayWords(canvas, text, how) {
  if (text || notes.get(canvas)?.note.hasAttribute('data-words')) sayKey(canvas, text, { ...how, words: !!text });
}

/** Delete asks nothing first, so what it took and the way back are said after it, in all its words and in few.
 * @param {import('../model/types.js').Block} block */
export const deletedSaid = (block) => [stepName(block), typeName(block.type)]
  .map((name) => `Deleted ${name}. Undo takes it back.`);

/** @param {HTMLElement} canvas @param {import('../model/types.js').Block} block */
export function sayDeleted(canvas, block) {
  const [words, short] = deletedSaid(block);
  sayKey(canvas, words, { short });
}

/** Whether the chosen block is no longer in the page: somebody else deleted it.
 * @param {ReturnType<typeof import('./controller.js').createController>} ctrl */
export const chosenGone = (ctrl) => {
  const [id] = ctrl.selected;
  return !!id && !ctrl.hasBlock(id);
};

/** Delete, on a block that couldn't be drawn. */
export const UNSEEN = 'This block can’t be seen on the page now, so it wasn’t deleted.';
export const UNSEEN_SHORT = 'Not deleted: it can’t be seen now.';

export const REPLACED = 'This text also had other words or formatting that the page didn’t show. '
  + 'They were replaced. Undo brings them back.';
export const REPLACED_SHORT = 'Hidden parts replaced. Undo restores them.';

/** Says that words nobody saw, or marks or links, were replaced by `edit`: once, as soon as the edit is stored, at once
 * or when an app has answered. Not when anything was said meanwhile, as what was undone or how the next text ends, nor
 * over words that were not written, not applied or are gone (`data-words`).
 * @param {HTMLElement} canvas @param {() => string | Promise<string>} edit gives why it wasn't stored, or '' */
export function sayReplaced(canvas, edit) {
  const entry = noteOf(canvas), others = () => entry.turn - entry.aside, turn = others(), why = edit();
  const tell = (/** @type {string} */ no) => {
    if (no || others() !== turn || (!entry.gone && /not written/i.test(entry.note.textContent ?? ''))) return;
    // On Agility's own page they stand in the row at the top, outside the editor.
    const editor = canvas.parentElement, place = saidPlace(editor) ?? editor;
    if ([...place?.querySelectorAll('[data-words]') ?? []].some((line) => line.textContent)) return;
    sayKey(canvas, REPLACED, { short: REPLACED_SHORT });
  };
  if (typeof why === 'string') tell(why); else void why.then(tell);
  return why;
}

/** Whether that was the last thing said. @param {HTMLElement} canvas */
export const saidReplaced = (canvas) => noteOf(canvas).said === REPLACED;

/** Another edit is stored: Undo takes that one back first. @param {HTMLElement} canvas */
export function endReplaced(canvas) {
  if (saidReplaced(canvas)) sayKey(canvas, '');
}

/** Puts the note in place, and empties it once the choice or the layout it was written for changes.
 * @param {HTMLElement} canvas @param {string[]} selected @param {object | null} [section] the one shown now */
export function syncKeyNote(canvas, selected, section = null) {
  if (!canvas.parentNode) return;
  const entry = noteOf(canvas), ids = selected.join('\0');
  const moved = entry.section && (section !== entry.section || canvas.dataset.frame !== entry.frame);
  if (entry.note.textContent && (ids !== entry.ids || moved || entry.gone) && !stillSaid(entry)) sayIn(entry.note, '');
  entry.ids = ids;
}

/** Puts another section in. What was said of the page before goes, also where nothing is selected in either.
 * @param {HTMLElement | null} canvas @param {{ epoch: number, setSection(section: any): void }} ctrl
 * @param {object | null} section */
export function replacePage(canvas, ctrl, section) {
  const was = ctrl.epoch, keep = canvas && letForm(canvas);
  ctrl.setSection(section);
  if (ctrl.epoch === was) keep?.();
  else if (canvas) {
    noteOf(canvas).turn++;
    emptySaid(canvas.parentElement);
  }
}

/** What an open text on each canvas follows the page with. @type {WeakMap<HTMLElement, () => void>} */
const following = new WeakMap();
/** `stop` runs when the editor is taken down with the text still open: it gets no blur then.
 * @param {HTMLElement} canvas @param {() => void} stop */
export const stopWith = (canvas, stop) => { following.set(canvas, stop); };

/** The editor is taken down: nothing of it looks at the page any more. @param {HTMLElement | null} canvas */
export function stopLooking(canvas) {
  if (canvas) following.get(canvas)?.();
  if (canvas) stopMark(canvas);
  if (canvas) stopSaid(canvas.parentElement);
}
