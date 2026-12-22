// Words on Agility's own page that no save has been given yet: in an open text box on the canvas, or in a field of the
// block inspector, or in the box for a field's words. Leaving the page would lose them, so the browser asks first. A save that is on its way or has
// failed is the save state's to warn about (../chrome/standalone-save-state.js).
import { mountTabNearest } from '../chrome/tab-nearest.js';
import { openWords, UNSAVED } from './open-words.js';

const PANEL = '[data-slot=agility-block-inspector]';
// The inspector's own word for it: an Apply that can be pressed, or a line that says what wasn't applied.
const APPLY = `${PANEL} :is(ui-button[aria-label=Apply], ui-button[aria-label="Apply layout"]):not([disabled])`;
const FIELD_WORDS = `[data-slot=agility-field-words][${UNSAVED}=true]`;
const NOT_APPLIED = `${PANEL} [data-slot=agility-block-errors]`;

/** What listens to the whole page: Tab's order (tab-nearest.js), and leaving it.
 * @param {Document} doc @param {HTMLElement} editor */
export function mountPage(doc, editor) {
  mountTabNearest(doc);
  const win = doc.defaultView;
  const open = openWords(editor, () => guard());
  /** The field the author is typing in, and what it held: words that can't be applied yet dim Apply without a line.
   * @type {HTMLInputElement | HTMLTextAreaElement | null} */ let field = null;
  let held = '';
  const typing = () => Boolean(field?.isConnected && field.value !== held);
  const unsaved = () => open.changed || typing() || Boolean(doc.querySelector(`${APPLY}, ${FIELD_WORDS}`))
    || Boolean(doc.querySelector(NOT_APPLIED)?.textContent);
  /** @param {BeforeUnloadEvent} event */
  function warn(event) {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = true;
  }
  // Listens only while there is something to lose: a page that listens is slower to leave.
  function guard() { win[unsaved() ? 'addEventListener' : 'removeEventListener']('beforeunload', warn); }

  doc.addEventListener('beforeinput', ({ target }) => {
    const input = /** @type {typeof field} */ (target);
    if (input === field || !input.closest(PANEL)) return;
    field = input;
    held = input.value;
  });
  doc.addEventListener('input', guard);
  const done = () => { field = null; guard(); };
  // Leaving the window keeps the field; leaving the field applies its words, or says why not.
  doc.addEventListener('focusout', () => { if (doc.activeElement !== field) done(); });
  editor.addEventListener('bp-agility:ops', done);
  // Apply and the line beside it follow every other change: Add item, Escape, another block, a save that ended.
  const observer = new win.MutationObserver(guard);
  observer.observe(doc.querySelector('.inspector'),
    { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled'] });
  const details = doc.querySelector('.details');
  if (details) observer.observe(details, { subtree: true, attributes: true, attributeFilter: [UNSAVED] });
}
