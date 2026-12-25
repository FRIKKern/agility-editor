// Words on Agility's own page that no save has been given yet: in an open text box on the canvas, or in a field of the
// block inspector, or in the name or title of a new field. Leaving the page would lose them, so the browser asks first.
// A save that is on its way or has failed is the save state's to warn about (../chrome/standalone-save-state.js).
import { keepPlace } from '../chrome/keep-place.js';
import { tellNewWords } from '../chrome/lost-words.js';
import { WORDS_FIRST } from '../chrome/publish-first.js';
import { HOLDS_CHANGES, HOLDS_WHAT } from '../chrome/standalone-save-state.js';
import { mountTabNearest } from '../chrome/tab-nearest.js';
import { besideFirst, NEW_FIELD, openWords, UNSAVED } from './open-words.js';
import { typedWords } from './typed-words.js';

const PANEL = '[data-slot=agility-block-inspector]';
// The inspector's own word for it: an Apply that can be pressed, or a line that says what wasn't applied.
const APPLY = `${PANEL} ui-button[aria-label=Apply]:not([disabled])`;
const NOT_APPLIED = `${PANEL} [data-slot=agility-block-errors]`;
/** A picture that is being read (../chrome/block-inspector-image.js). */ const READING = `${PANEL} [${UNSAVED}=true]`;

/** What listens to the whole page: Tab's order (tab-nearest.js), leaving it, and coming back (keep-place.js).
 * @param {Document} doc @param {HTMLElement} editor */
export function mountPage(doc, editor) {
  mountTabNearest(doc);
  keepPlace(doc, editor);
  const win = doc.defaultView;
  const open = openWords(editor, () => guard());
  /** The field the author is typing in, and what it held: words that can't be applied yet dim Apply without a line.
   * @type {HTMLInputElement | HTMLTextAreaElement | null} */ let field = null;
  let held = '';
  const typing = () => Boolean(field?.isConnected && field.value !== held);
  const words = () => open.changed || typing() || Boolean(doc.querySelector(APPLY))
    || Boolean(doc.querySelector(NOT_APPLIED)?.textContent) || Boolean(besideFirst(doc));
  const picture = () => Boolean(doc.querySelector(READING));
  const unsaved = () => words() || picture();
  // One and the same each time: Reset compares what is held before and after its question.
  const typed = () => typedWords(editor);
  // "Saved." isn't said while it is so.
  Object.assign(editor, { [HOLDS_CHANGES]: unsaved, [HOLDS_WHAT]: () => ({ words: words(), picture: picture(),
    typed, first: words() ? besideFirst(doc) || WORDS_FIRST : '' }) });
  /** @param {BeforeUnloadEvent} event */
  function warn(event) {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = true;
  }
  // Listens only while there is something to lose: a page that listens is slower to leave.
  function guard(typed = false) {
    const holds = unsaved();
    win[holds ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
    if (holds) tellNewWords(editor, typed);
  }

  doc.addEventListener('beforeinput', ({ target }) => {
    const input = /** @type {typeof field} */ (target);
    if (input === field || !input.closest(PANEL)) return;
    field = input;
    held = input.value;
  });
  doc.addEventListener('input', () => guard(true));
  const done = () => { field = null; guard(); };
  // Leaving the window keeps the field; leaving the field applies its words, or says why not.
  doc.addEventListener('focusout', () => { if (doc.activeElement !== field) done(); });
  editor.addEventListener('bp-agility:ops', done);
  // Apply and the line beside it follow every other change: Add item, Escape, another block, a save that ended.
  const marks = new win.MutationObserver(() => guard());
  marks.observe(doc.querySelector('.inspector'),
    { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['disabled', 'data-changed', UNSAVED] });
  marks.observe(doc.querySelector('.details'), { subtree: true, attributeFilter: [NEW_FIELD] });
}
