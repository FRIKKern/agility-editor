// What is said in the bar of words in the fields beside the canvas. Which words are gone stands there until the author
// chooses a block or they come back, and is said again after each Undo and Redo: nowhere else can they be read. Why
// Undo waits goes as the author writes on, or gives the words up.
import { byTouch } from '../canvas/hands.js';
import { holdFields } from '../canvas/open-form.js';
import { wordsLine } from './form-said.js';
import { waitsNotice } from './inspector-notice.js';
import { shortOf } from './said-fit.js';

/** @typedef {ReturnType<typeof make>} Said */
/** @type {WeakMap<HTMLElement, Said>} */ const all = new WeakMap();

/** One for each editor. Asked for before anyone follows its events, so that what was said goes first.
 * @param {HTMLElement} editor @returns {Said} */
export function fieldsSaid(editor) {
  const said = all.get(editor) ?? make(editor);
  all.set(editor, said);
  return said;
}

/** @param {HTMLElement} editor */
function make(editor) {
  /** @type {Map<unknown, string>} */ const gone = new Map();
  /** @type {(() => import('./held-words.js').HeldWords[])[]} */ const holders = [];
  let waits = '', soon = false, stepping = false;
  /** @type {ReturnType<typeof wordsLine>} */ let line = null;
  /** After the page has said what was undone or deleted, which else would stand over it. */
  function show() {
    if (soon) return;
    soon = true;
    queueMicrotask(() => {
      soon = false;
      const now = [...gone.values(), waits].filter(Boolean);
      line ??= now.length ? wordsLine(editor, () => { gone.clear(); waits = ''; }) : null;
      line?.(now.join(' '), now.map(shortOf).join(' '));
    });
  }
  /** What Undo chooses isn't the author's choice. */
  holdFields(editor, (_, take) => {
    stepping = true;
    try { return take(); } finally { stepping = false; }
  });
  editor.addEventListener('bp-agility:select', () => {
    if (stepping || !(gone.size || waits)) return;
    gone.clear();
    waits = '';
    show();
  });
  editor.addEventListener('bp-agility:ops', (event) => {
    const { history } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (waits || (history && gone.size)) show();
    waits = '';
  });
  return {
    /** Words that aren't in the page or a field any more. @param {string} words @param {unknown} [what] they were in */
    gone(words, what = {}) { gone.set(what, words); show(); },
    /** They came back. @param {unknown} what */
    back(what) { if (gone.delete(what)) show(); },
    /** Undo or Redo waits. @param {'undo' | 'redo'} side @param {import('./inspector-notice.js').Unapplied} left */
    waits(side, left) { waits = waitsNotice(side, left, byTouch(editor.ownerDocument)); show(); },
    /** What stands in the fields and isn't in the page, for Copy my edit. @param {typeof holders[number]} give */
    holds(give) { holders.push(give); },
    held: () => holders.flatMap((give) => give()),
    /** Why Undo waits is over when the author writes in a field in `part`, or gives up what stands there.
     * @param {Element} part */
    follow(part) {
      const over = () => { if (waits) { waits = ''; show(); } };
      part.addEventListener('input', over);
      part.addEventListener('keydown', (event) => {
        const { key, isComposing, keyCode } = /** @type {KeyboardEvent} */ (event);
        if (key === 'Escape' && !isComposing && keyCode !== 229) over();
      }, true);
    },
  };
}
