// What is said in the bar of the author's words that are not in the page. Which words are gone can be read nowhere
// else. So for as long as it takes to read, only an error stands before it, nothing covers it, and no choice takes it
// away: a click that opens a text says how the text ends, and that waits. What is wrong in a field, and what else the
// author must know at once, stands beside it. Then it is an answer like the others: a newer one, also one that waited,
// covers it, and the next choice of a block ends it. It goes when the words come back, and is said again after each
// Undo and Redo, so it says what happened, and not how the page is now. Why Undo waits goes as the author writes on, or
// gives the words up.
import { byTouch } from '../canvas/hands.js';
import { holdFields } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { READ, wordsLine } from './form-said.js';
import { formGone, waitsNotice } from './inspector-notice.js';
import { shortOf } from './said-fit.js';

export { replacing, sayForm } from './form-said.js';

/** @typedef {ReturnType<typeof make>} Said */
/** @type {WeakMap<HTMLElement, Said>} */ const all = new WeakMap();

/** One for each editor. Asked for before anyone follows its events, so that what was said goes first.
 * @param {HTMLElement} editor @returns {Said} */
export function fieldsSaid(editor) {
  const said = all.get(editor) ?? make(editor);
  all.set(editor, said);
  return said;
}

/** When the author last came back to the window. @type {WeakMap<Document, number>} */ const back = new WeakMap();
/** @param {Document} doc */
function watchWindow(doc) {
  if (back.has(doc)) return;
  back.set(doc, 0);
  doc.addEventListener?.('visibilitychange', () => { back.set(doc, Date.now()); });
}

/** The form went with its paragraph. @param {HTMLElement} editor @param {string} words that were in it
 * @param {boolean} deleted or else it is a block of another kind now
 * @param {string} [address] that stood in Link URL, not used. One that is data is too long to name */
export const sayGone = (editor, words, deleted, address = '') => fieldsSaid(editor).gone(formGone(
  [words.trim(), /^data:/i.test(address) ? '' : address].filter(Boolean).join(' … '), deleted, address));
/** The form went by Cancel, or an address for a picture did. Newer words take the place of older
 * ones, but an address never does, and stands until it is read. @param {HTMLElement} editor
 * @param {() => string | null} left the words that are gone still; '': only their marks are; null: nothing is
 * @param {string} [address] that may be the last of them @param {string} [id] of the block it was for */
export const sayCancelled = (editor, left, address = '', id = '') => fieldsSaid(editor).gone(() => {
  const words = left();
  return words === null ? '' : formGone(words, undefined, address);
}, address ? `address ${id}: ${left()}` : 'cancel');

/** @param {HTMLElement} editor */
function make(editor) {
  const doc = editor.ownerDocument;
  watchWindow(doc);
  /** `at`: when it was first said. `now`: what is true of it now.
   * @type {Map<unknown, { words: string, at: number, now?: () => string }>} */ const gone = new Map();
  /** Whether some of it isn't true any more. That goes. */
  const over = () => [...gone].filter(([what, each]) => {
    const was = each.words;
    each.words = each.now?.() ?? was;
    if (!each.words) gone.delete(what);
    return each.words !== was;
  }).length > 0;
  /** How long the author must still have it before them, in ms. */
  const left = (/** @type {{ at: number }} */ { at }) => doc.visibilityState === 'hidden' ? READ
    : Math.max(0, Math.max(at, back.get(doc) ?? 0) + READ - Date.now());
  const until = () => Math.max(0, ...[...gone.values()].map(left));
  let waits = '', soon = false;
  /** The step that is being taken. @type {'undo' | 'redo' | ''} */ let stepping = '';
  /** @type {ReturnType<typeof wordsLine>} */ let line = null;
  /** After the page has said what was undone or deleted, which else would stand over it. */
  function show() {
    if (soon) return;
    soon = true;
    queueMicrotask(() => {
      soon = false;
      const now = [...[...gone.values()].map(({ words }) => words), waits].filter(Boolean);
      line ??= now.length ? wordsLine(editor, () => { gone.clear(); waits = ''; },
        () => until() ? 'fault' : 'answer', until) : null;
      line?.(now.join(' '), now.map(shortOf).join(' '));
    });
  }
  /** What Undo chooses isn't the author's choice. */
  holdFields(editor, (side, take) => {
    stepping = side;
    try { return take(); } finally { stepping = ''; }
  });
  editor.addEventListener('bp-agility:select', () => {
    if (stepping) return;
    const read = [...gone].filter(([, each]) => !left(each));
    for (const [what] of read) gone.delete(what);
    // What still stands isn't read out again.
    if (over() || read.length || waits) show();
    waits = '';
  });
  editor.addEventListener('bp-agility:ops', (event) => {
    const { history } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (over() || waits || (history && gone.size)) show();
    waits = '';
  });
  return {
    /** Which page is open: a new number only when it is replaced. What belonged to the old one never touches it. */
    page: () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.().page,
    step: () => stepping,
    /** Words that aren't in the page or a field any more. @param {string | (() => string)} words or what says them for
     * as long as it is true @param {unknown} [what] they were in */
    gone(words, what = {}) {
      const now = typeof words === 'function' ? words : () => words, first = now();
      if (!first) return;
      gone.set(what, { words: first, at: Date.now(), now });
      show();
    },
    /** They came back. @param {unknown} what */
    back(what) { if (gone.delete(what)) show(); },
    /** Undo or Redo waits. @param {'undo' | 'redo'} side @param {import('./inspector-notice.js').Unapplied} left */
    waits(side, left) { waits = waitsNotice(side, left, byTouch(editor.ownerDocument)); show(); },
    /** Why Undo waits is over when the author writes in a field in `part`, or gives up what stands there.
     * @param {Element} part */
    follow(part) {
      const done = () => { if (waits) { waits = ''; show(); } };
      part.addEventListener('input', done);
      part.addEventListener('keydown', (event) => {
        const { key, isComposing, keyCode } = /** @type {KeyboardEvent} */ (event);
        if (key === 'Escape' && !isComposing && keyCode !== 229) done();
      }, true);
    },
  };
}
