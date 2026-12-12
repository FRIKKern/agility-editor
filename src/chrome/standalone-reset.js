// Reset on the standalone page never loses work silently. A page that differs from the start asks first, in a modal
// dialog: it takes focus, Escape or Cancel closes it with nothing changed, and focus goes back to More. A confirmed
// reset keeps the page it replaced, and Undo reset puts that page back until the next edit or reset. The status line
// says what happened each time; a failed reset or undo is reported by the save state and leaves the page as it was.
// When the page has as many blocks as the starting page, or that count isn't known, the words name the author's edits
// rather than counting blocks: after only a move, "Your 4 blocks will be removed" would say nothing true.
// Reset starts the Undo steps over, so while Undo reset is offered the bar's Undo and ⌘Z (Ctrl+Z) take it too. After
// Undo reset, the bar's Redo and ⌘⇧Z reset the page again, until the next edit: the page Undo reset brought back is
// kept for Undo reset once more, so redoing loses nothing.

import { lendUndo } from './bar.js';
import { keepFocusInView } from './focus-in-view.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ section: Section, fields: import('./standalone-shell.js').ShellEditor['fields'] }} Kept */
/**
 * @typedef {{
 *   isBusy: () => boolean, isStart: () => boolean, startBlocks?: () => number | undefined, current: () => Kept | null,
 *   reset: () => Promise<Draft | undefined>, restore: (kept: Kept) => Promise<Draft | undefined>,
 *   focusEditor: () => void,
 * }} ResetHooks
 */

/** @param {number} n */
const blocks = (n) => `${n} ${n === 1 ? 'block' : 'blocks'}`;

/** @param {Document} doc @param {ResetHooks} hooks */
export function mountReset(doc, hooks) {
  const byId = (/** @type {string} */ id) => doc.getElementById(id);
  const button = byId('reset');
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (byId('reset-dialog'));
  const status = byId('reset-status');
  const undo = byId('undo-reset');
  /** @type {Kept | null} */ let kept = null;
  /** the blocks the last reset left, which Undo reset's page is compared with */
  let resetTo = 0;
  undo.hidden = true;
  // At phone width with large text, Cancel is focused below the panel's edge unless it is brought into view.
  keepFocusInView(dialog);
  const bar = () => doc.querySelector('bp-agility [data-slot=agility-bar]');

  function drop() {
    if (kept) lendUndo(bar(), null);
    lendUndo(bar(), null, 'redo');
    kept = null;
    if (undo.hidden) return;
    const focused = doc.activeElement && undo.contains(doc.activeElement);
    undo.hidden = true;
    // Focus goes back to More, as after Reset: the editor's own ring would circle more than the window shows.
    const more = /** @type {HTMLElement | null | undefined} */ (
      button.closest?.('ui-popover')?.querySelector('ui-popover-trigger button'));
    if (focused) more ? more.focus() : hooks.focusEditor();
  }

  async function reset(redo = false) {
    if (hooks.isBusy()) return;
    const before = hooks.current();
    status.textContent = '';
    const draft = await hooks.reset();
    if (!draft || !before) return;
    kept = before;
    undo.hidden = false;
    lendUndo(bar(), null, 'redo');
    lendUndo(bar(), { title: 'Undo reset', run: undoReset });
    resetTo = draft.section.blocks.length;
    const was = before.section.blocks.length;
    const back = was ? `your ${blocks(was)}` : 'the empty page';
    status.textContent = redo ? 'Redid: reset the page.' : `${was === resetTo
      ? 'The page is back to its starting blocks. Undo reset brings back your edits.'
      : `The page is back to its ${blocks(resetTo)}. Undo reset brings back ${back}.`} ⌘Z (or Ctrl+Z) works too.`;
  }

  button.addEventListener('click', () => {
    // Reset waits in a popover (More): it closes first, so the dialog or the status line is what shows.
    const menu = /** @type {(HTMLElement & { open?: boolean }) | null} */ (button.closest?.('ui-popover') ?? null);
    if (menu) menu.open = false;
    if (hooks.isBusy()) return;
    const page = hooks.current();
    if (!page) return;
    if (hooks.isStart()) {
      status.textContent = `Nothing to reset: the page already has its ${blocks(page.section.blocks.length)}.`;
      return;
    }
    const count = page.section.blocks.length;
    const start = hooks.startBlocks?.();
    const yours = start === undefined || start === count ? 'edits' : blocks(count);
    byId('reset-detail').textContent = count ? `Your ${yours} will be removed. Undo reset brings them back.`
      : 'The page has no blocks, so none are removed. Undo reset empties it again.';
    dialog.open = true;
  });
  dialog.addEventListener('openchange', (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value === false && returnValue === 'reset') void reset();
  });
  async function undoReset() {
    if (!kept || hooks.isBusy()) return;
    const page = kept;
    status.textContent = '';
    if (!(await hooks.restore(page))) return;
    drop();
    lendUndo(bar(), { title: 'Redo reset', run: () => reset(true) }, 'redo');
    const count = page.section.blocks.length;
    status.textContent = count === resetTo ? 'Reset undone: your edits are back.'
      : count ? `Reset undone: the page has its ${blocks(count)} again.` : 'Reset undone: the page is empty again.';
  }
  undo.addEventListener('action', undoReset);

  return {
    /** Locks Undo reset while the shell is busy. */
    sync(/** @type {boolean} */ locked) { undo.toggleAttribute('disabled', locked); },
    /** Shows a plain note in the same status line, which the next reset or saved edit clears. */
    note(/** @type {string} */ message) { status.textContent = message; },
    /** After an edit is saved, the page Undo reset would bring back is gone. A note the save left that is
     * already showing stays untouched, so it is not announced again. */
    edited(/** @type {string} */ note = '') {
      drop();
      if (status.textContent !== note) status.textContent = note;
    },
  };
}
