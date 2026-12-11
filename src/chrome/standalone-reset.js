// Reset on the standalone page never loses work silently. A page that differs from the start asks first, in a modal
// dialog: it takes focus, Escape or Cancel closes it with nothing changed, and focus goes back to More. A confirmed
// reset keeps the page it replaced, and Undo reset puts that page back until the next edit or reset. The status line
// says what happened each time; a failed reset or undo is reported by the save state and leaves the page as it was.

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ section: Section, fields: import('./standalone-shell.js').ShellEditor['fields'] }} Kept */
/**
 * @typedef {{
 *   isBusy: () => boolean, isStart: () => boolean, current: () => Kept | null,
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
  undo.hidden = true;

  function drop() {
    kept = null;
    if (undo.hidden) return;
    const focused = doc.activeElement && undo.contains(doc.activeElement);
    undo.hidden = true;
    if (focused) hooks.focusEditor();
  }

  async function reset() {
    if (hooks.isBusy()) return;
    const before = hooks.current();
    status.textContent = '';
    const draft = await hooks.reset();
    if (!draft || !before) return;
    kept = before;
    undo.hidden = false;
    status.textContent = `The page is back to its ${blocks(draft.section.blocks.length)}. `
      + `Undo reset brings back your ${blocks(before.section.blocks.length)}.`;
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
    byId('reset-detail').textContent = `Your ${blocks(page.section.blocks.length)} will be removed. `
      + 'Undo reset brings them back.';
    dialog.open = true;
  });
  dialog.addEventListener('openchange', (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value === false && returnValue === 'reset') void reset();
  });
  undo.addEventListener('action', async () => {
    if (!kept || hooks.isBusy()) return;
    const page = kept;
    status.textContent = '';
    if (!(await hooks.restore(page))) return;
    drop();
    status.textContent = `Reset undone: the page has its ${blocks(page.section.blocks.length)} again.`;
  });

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
