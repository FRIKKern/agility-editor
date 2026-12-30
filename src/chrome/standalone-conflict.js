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
import { HOLDS_WHAT, UnreadableReset } from './standalone-save-state.js';
import { startWriting } from './start-writing.js';
import { notApplied, unsavedWords } from './unsaved-words.js';

export { unsavedText } from './unsaved-words.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ load: () => Promise<Draft | undefined>, saved: () => Draft | undefined,
 *   hold?: (why: string) => void, kept?: () => import('./standalone-reset.js').Kept | null,
 *   unclear?: () => boolean }} ConflictHooks
 * `kept`: the page Undo reset holds until Load. `unclear`: nobody knows what the server has. */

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
  let unread = false;
  const uncertain = () => unread || hooks.unclear?.();
  const fieldChange = () => JSON.stringify([el.fields, el.values]) !==
    JSON.stringify([hooks.saved()?.fields, hooks.saved()?.values]);
  const unsaved = () => Boolean(uncertain()) || fieldChange()
    || JSON.stringify(el.section) !== JSON.stringify(hooks.saved()?.section);
  /** @param {BeforeUnloadEvent} event */
  const warn = (event) => { if (uncertain() || !samePage(el, hooks.saved())) askFirst(event); };
  // Offer a copy and warn before leaving when the page may differ from the server.
  const track = () => {
    const mine = standing && unsaved();
    copy.hidden = !mine && !(standing && has());
    win[mine ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
  };
  // While the conflict stands the shell saves nothing (standalone-shell.js), so each edit is checked here.
  el.addEventListener('bp-agility:ops', track);
  // The copy is of the words as they were: it says no more than that.
  const stale = () => {
    if (note.textContent.startsWith('Copied.') || note.firstElementChild) note.textContent = '';
  };
  el.addEventListener('bp-agility:ops', stale);
  onNewWords(el, (byKey) => { track(); if (byKey) stale(); });
  win.addEventListener('focusin', track); // Cancel, for one, takes them back without a step.

  load.addEventListener('action', () => {
    if (locked) return;
    track();
    if (unread) {
      const { words, picture } = held();
      const lost = ['this page', hooks.kept?.() && 'the page kept for Undo reset',
        words && 'words you haven’t applied', picture && 'the picture on its way'].filter(Boolean);
      return ask(`Loading will replace ${lost.join(' and ')}. Press Copy my edit first to keep your words.`);
    }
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
    // Copy the author's own words, never data from the unreadable answer.
    let { text, picture } = unsavedWords(el, uncertain() ? undefined : hooks.saved(), typed());
    const kept = unread && hooks.kept?.();
    if (kept) {
      const before = unsavedWords(kept);
      if (before.text) text = [text, 'Before Reset:\n' + before.text].filter(Boolean).join('\n\n');
      picture ||= before.picture;
    }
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
      if (unread) {
        note.textContent = 'Couldn’t copy. Select and copy the words below.';
        note.append(make(doc, 'textarea', { readonly: '', 'aria-label': 'Words to copy' }, text));
      }
    }
  });

  return {
    /** Never take a revision without its page. A successful write may already have replaced it on the server.
     * A save that got no answer (`save`) is the author's own page, and `base` is the one it was built on: they go on.
     * @param {Draft} draft @param {import('./standalone-shell.js').SaveKind | 'base' | false} kind */
    checkDraft(draft, kind) {
      if (kind === 'save' || kind === 'base' || readStoredSection(draft?.section).section) return;
      if (kind !== 'reset' && kind !== 'restore') throw new Error('This editor can’t read that page.');
      unread = true;
      const action = kind === 'reset' ? 'Reset' : 'Undo reset';
      const words = kind === 'restore' ? 'your words from before Reset' : 'your words';
      throw new UnreadableReset(`This editor can’t read the page returned by ${action}. Saving has stopped. `
        + `Press Copy my edit to keep ${words}, then Load the newer version.`);
    },
    /** Shows the way forward while the conflict stands, and holds Publish request with its reason.
     * @param {boolean} on @param {boolean} busy @param {boolean} [byItself] nobody pressed or wrote: focus stays */
    sync(on, busy, byItself = false) {
      locked = busy;
      standing = on;
      if (!on) unread = false;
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
