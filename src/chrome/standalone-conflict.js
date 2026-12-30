// A save the server refused because the page changed somewhere else gets a way forward, under the save status: Load
// the newer version (after a question that names what will be lost, and says to copy the edit first) and Copy my edit,
// which puts the words not yet saved on the clipboard. Overwriting the other version is not offered. Publish request
// waits with its reason while the conflict stands, as do Check page's hint in Proof and Reset in More, whose reset
// would drop the newer version too. When the line appears, focus moves to it and its buttons scroll whole into view.
// Load moves focus to the page's first block, Copy keeps it. What isn't applied, as in an open form, is copied last, by
// name, and stays where it is; Copy is there for it too, when it has words. With no unsaved edit (a Reset, its Redo or
// Undo reset refused), Copy is hidden and Load asks nothing; an edit made after that is unsaved as a refused save's is,
// so Copy shows and leaving the page warns. The buttons' words wrap at large text, and focus stays in view in the
// dialog.

import { readStoredSection } from '../model/migrate-section.js';
import { askDialog, make, plainButton } from './ask-dialog.js';
import { focusInView } from './focus-in-view.js';
import { askFirst, loadLoses, onNewWords } from './lost-words.js';
import { samePage } from './standalone-request.js';
import { HOLDS_WHAT } from './standalone-save-state.js';
import { startWriting } from './start-writing.js';
import { notApplied, unsavedWords } from './unsaved-words.js';

export { unsavedText } from './unsaved-words.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ load: () => Promise<Draft | undefined>, saved: () => Draft | undefined,
 *   hold?: (why: string) => void, kept?: () => boolean, unclear?: () => boolean }} ConflictHooks
 * `kept`: whether Undo reset has a page, which Load would take. `unclear`: nobody knows what the server has. */

/** Opening, Load and Undo reset must take the page and its revision together: a page the editor can't read stays off
 * the screen, and the next save would go over it. Reset does take the new revision: Undo reset goes on top of it.
 * @param {Draft} draft @param {() => Error} [unreadable] */
export function checkDraft(draft, unreadable = () => new Error('This editor can’t read that page.')) {
  if (!readStoredSection(draft?.section).section) throw unreadable();
}

/** Publish request's and Reset's reason while the conflict stands (history-view.js words Publish request's). */
export const HELD = 'Load the newer version first';

/** Where the author can be writing: a text on the canvas, "Edit paragraph", a field in the panel or beside it. */
const WRITES = 'input, textarea, bp-paper-editor';

/** @param {import('./standalone-shell.js').ShellEditor} el @param {HTMLElement} retry @param {ConflictHooks} hooks */
export function mountConflict(el, retry, hooks) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const loadButton = plainButton(doc, 'Load the newer version');
  const load = make(doc, 'ui-button', { id: 'load-newer', 'focusable-when-disabled': '' }, loadButton);
  const copy = make(doc, 'ui-button', { id: 'copy-edit', 'focusable-when-disabled': '' },
    plainButton(doc, 'Copy my edit'));
  const note = make(doc, 'p', { role: 'status', style: 'margin: 0' });
  const wrap = make(doc, 'div', { 'data-slot': 'agility-conflict',
    style: 'display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;' },
  load, copy, note);
  const LOAD = 'Load the newer version';
  const { dialog, ask } = askDialog(doc, `${LOAD}?`, LOAD, 'load',
    (yes) => { if (yes) void loadNewer(); else focusInView(loadButton); });
  wrap.hidden = true;
  retry.after(wrap, dialog);
  const reset = doc.getElementById('reset');
  const resetButton = reset?.querySelector?.('button');
  const resetTitle = resetButton?.title ?? '';
  // Under Reset in More, as Publish request's reason is under it; the button's title says it to a screen reader.
  const heldNote = make(doc, 'small', { id: 'reset-held', 'aria-hidden': 'true', style: 'display: block' }, HELD);
  heldNote.hidden = true;
  reset?.after(heldNote);
  /** Words in a form or a field, which are in the page once they are applied, and a picture that is being read.
   * @returns {import('./lost-words.js').Held} */
  const held = () => /** @type {any} */ (el)[HOLDS_WHAT]?.() ?? {};
  const typed = () => held().words && held().typed?.() || [];
  /** Whether the copy has words that aren't applied. */ const has = () => notApplied(el, typed()).length > 0;
  let locked = false;
  let standing = false;
  const fieldChange = () => JSON.stringify([el.fields, el.values]) !==
    JSON.stringify([hooks.saved()?.fields, hooks.saved()?.values]);
  const unsaved = () => Boolean(hooks.unclear?.()) || fieldChange()
    || JSON.stringify(el.section) !== JSON.stringify(hooks.saved()?.section);
  /** @param {BeforeUnloadEvent} event */
  const warn = (event) => { if (hooks.unclear?.() || !samePage(el, hooks.saved())) askFirst(event); };
  // The page holds an edit the server hasn't got: Copy my edit offers its words, and leaving the page warns.
  const track = () => {
    const mine = standing && unsaved();
    copy.hidden = !mine && !(standing && has());
    win[mine ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
  };
  // While the conflict stands the shell saves nothing (standalone-shell.js), so each edit is checked here.
  el.addEventListener('bp-agility:ops', track);
  // The copy is of the words as they were: it says no more than that.
  const stale = () => { if (note.textContent.startsWith('Copied.')) note.textContent = ''; };
  el.addEventListener('bp-agility:ops', stale);
  onNewWords(el, (byKey) => { track(); if (byKey) stale(); });
  win.addEventListener('focusin', track); // Cancel, for one, takes them back without a step.

  load.addEventListener('action', () => {
    if (locked) return;
    track();
    const lost = loadLoses(unsaved(), held(), Boolean(hooks.kept?.()), has());
    if (lost) ask(lost); else void loadNewer();
  });
  async function loadNewer() {
    const draft = await hooks.load();
    // A load that failed keeps the page; the save status says why, and Load stays where focus was.
    if (!draft) return void focusInView(loadButton);
    const first = draft.section.blocks[0];
    if (!startWriting(el, true) && (!first || !el.focusBlock(first.id))) el.focus();
  }
  copy.addEventListener('action', async () => {
    if (locked) return;
    note.textContent = '';
    // Where nobody knows what the server has, all of the page is copied.
    const stored = () => hooks.unclear?.() ? undefined : hooks.saved();
    const { text, picture } = unsavedWords(el, stored(), typed());
    // An open text goes into the page as the button is pressed. A form or a field does so only when it is applied.
    const left = [typed().some(({ words }) => !words) && 'what you have emptied in a form or field',
      held().picture && 'the picture that is still on its way',
      picture && 'the picture from your computer'].filter(Boolean).join(', and ');
    const missing = left && ` Not in the copy: ${left}.`;
    if (!text) return void (note.textContent = `Nothing to copy: the page has no words.${missing}`);
    try {
      await doc.defaultView.navigator.clipboard.writeText(text);
      note.textContent = `Copied.${missing}`;
    } catch {
      note.textContent = 'Couldn’t copy. Select the words on the page and copy them yourself.';
    }
  });

  return {
    /** Shows the way forward while the conflict stands, and holds Publish request with its reason.
     * @param {boolean} on @param {boolean} busy @param {boolean} [byItself] nobody pressed or wrote: focus stays */
    sync(on, busy, byItself = false) {
      locked = busy;
      standing = on;
      if (on) el.setAttribute('draft-unsaved', 'conflict');
      const appears = on && wrap.hidden;
      if (wrap.hidden === on) note.textContent = '';
      wrap.hidden = !on;
      load.toggleAttribute('disabled', busy);
      copy.toggleAttribute('disabled', busy);
      reset?.toggleAttribute('disabled', busy || on);
      heldNote.hidden = !on;
      if (resetButton) resetButton.title = on ? HELD : resetTitle;
      hooks.hold?.(on ? `${HELD}, then run Check page.` : '');
      track();
      // Nobody who is writing loses the caret, and the letters after it. The line is announced as it stands.
      if (!appears || byItself || doc.activeElement?.matches?.(WRITES)) return;
      // At phone width the line sits at the top of the page, far above the block being edited.
      const region = doc.getElementById('draft-error');
      region?.focus();
      if (wrap.getBoundingClientRect().bottom > doc.defaultView.innerHeight) wrap.scrollIntoView({ block: 'end' });
    },
  };
}
