// Reset on the standalone page never loses work silently. A page that differs from the start asks first, in a modal
// dialog: it takes focus, Escape or Cancel closes it with nothing changed, and focus goes back to More. A confirmed
// reset keeps the page it replaced, and Undo reset puts that page back until the next edit or reset. The status line
// says what happened each time; a failed reset or undo is reported by the save state and leaves the page as it was.
// When the page has as many blocks as the starting page, or that count isn't known, the words name the author's edits
// rather than counting blocks: after only a move, "Your 4 blocks will be removed" would say nothing true.
// Reset starts the Undo steps over, so while Undo reset is offered the bar's Undo and ⌘Z (Ctrl+Z) take it too. After
// Undo reset, the bar's Redo and ⌘⇧Z reset the page again, until the next edit: the page Undo reset brought back is
// kept for Undo reset once more, so redoing loses nothing. ⌘Z or ⌘⇧Z on a block keeps the author's place: the redraw
// drops the block's focus, so it goes back to the block with the same id, or else to the first block.

import { lendUndo } from './bar.js';
import { keepFocusInView } from './focus-in-view.js';
import { fateOf } from './open-fate.js';
import { shortOf, withShort } from './said-fit.js';
import { sayIn } from './said-place.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ section: Section, values?: Record<string, unknown>,
 * fields: import('./standalone-shell.js').ShellEditor['fields'] }} Kept */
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
  /** Answers what the author did, each time they do it, or says something that `stands` until the next edit.
   * @param {string} text @param {string} [short] for little room @param {boolean} [stands] */
  const say = (text, short = '', stands = false) => {
    status.toggleAttribute('data-stands', stands);
    sayIn(status, short ? withShort(text, short) : text, { short: short || shortOf(text) });
  };
  undo.hidden = true;
  // At phone width with large text, Cancel is focused below the panel's edge unless it is brought into view.
  keepFocusInView(dialog);
  const bar = () => doc.querySelector('bp-agility [data-slot=agility-bar]');
  const editor = () => /** @type {(HTMLElement & { focusBlock?: (id: string) => boolean }) | null} */ (
    doc.querySelector('bp-agility'));
  const canvas = () => editor()?.querySelector('[data-slot=agility-canvas]');
  /** Where focus is on the canvas: a block's id, '' for elsewhere on it, or null when it is off the canvas. */
  function onCanvas() {
    const at = doc.activeElement;
    if (!at || !canvas()?.contains(at)) return null;
    return at.closest('[data-block-id]')?.getAttribute('data-block-id') ?? '';
  }
  /** Focus the redraw left on the whole canvas or on nothing goes back to the block it was on, or else to the first
   * block, as after Start again (empty-page-start.js) and Load. @param {string | null} id @param {Draft} draft */
  function refocus(id, draft) {
    const el = editor(), now = doc.activeElement;
    if (id === null || !el?.focusBlock || (now && now !== doc.body && now !== canvas())) return;
    const block = (/** @type {string | undefined} */ key) => /** @type {HTMLElement | null | undefined} */ (
      key ? canvas()?.querySelector(`[data-block-id=${JSON.stringify(key)}]`) : null);
    const to = block(id) ? id : draft.section.blocks[0]?.id;
    if (!to) return;
    // With its ring, and in view: a focus that ⌘Z moved draws none of its own, as the key is a shortcut, not a move,
    // and the first block may be far above where the author was.
    block(to)?.focus(/** @type {FocusOptions} */ ({ focusVisible: true }));
    el.focusBlock(to);
  }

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
    const at = onCanvas();
    say('');
    const draft = await hooks.reset();
    if (!draft || !before) return;
    refocus(at, draft);
    kept = before;
    undo.hidden = false;
    lendUndo(bar(), null, 'redo');
    lendUndo(bar(), { title: 'Undo reset', run: undoReset });
    resetTo = draft.section.blocks.length;
    const was = before.section.blocks.length;
    const back = was ? `your ${blocks(was)}` : 'the empty page';
    const done = `The page is back to its ${was === resetTo ? 'starting blocks' : blocks(resetTo)}.`;
    if (redo) say('Redid: reset the page.');
    else say(`${done} Undo reset brings back ${was === resetTo ? 'your edits' : back}. ⌘Z (or Ctrl+Z) works too.`,
      done);
  }

  button.addEventListener('click', () => {
    // Reset waits in a popover (More): it closes first, so the dialog or the status line is what shows.
    const menu = /** @type {(HTMLElement & { open?: boolean }) | null} */ (button.closest?.('ui-popover') ?? null);
    if (menu) menu.open = false;
    if (hooks.isBusy()) return;
    const page = hooks.current();
    if (!page) return;
    if (hooks.isStart()) {
      say(`Nothing to reset: the page already has its ${blocks(page.section.blocks.length)}.`,
        'Nothing to reset.');
      return;
    }
    const count = page.section.blocks.length;
    const start = hooks.startBlocks?.();
    const yours = start === undefined || start === count ? 'edits' : blocks(count);
    byId('reset-detail').textContent = [count ? `Your ${yours} will be removed. Undo reset brings them back.`
      : 'The page has no blocks, so none are removed. Undo reset empties it again.', fateOf(editor())]
      .filter(Boolean).join(' ');
    dialog.open = true;
  });
  dialog.addEventListener('openchange', (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value === false && returnValue === 'reset') void reset();
  });
  async function undoReset() {
    if (!kept || hooks.isBusy()) return;
    const page = kept;
    const at = onCanvas();
    say('');
    const draft = await hooks.restore(page);
    if (!draft) return;
    drop();
    refocus(at, draft);
    lendUndo(bar(), { title: 'Redo reset', run: () => reset(true) }, 'redo');
    const count = page.section.blocks.length;
    say(count === resetTo ? 'Reset undone: your edits are back.'
      : count ? `Reset undone: the page has its ${blocks(count)} again.` : 'Reset undone: the page is empty again.',
    'Reset undone.');
  }
  undo.addEventListener('action', undoReset);

  return {
    /** Locks Undo reset while the shell is busy. */
    sync(/** @type {boolean} */ locked) { undo.toggleAttribute('disabled', locked); },
    /** Shows a plain note in the same status line, which the next reset or saved edit clears. */
    note(/** @type {string} */ message) { say(message, '', true); },
    /** After an edit is saved, the page Undo reset would bring back is gone. A note the save left that is
     * already showing stays untouched, so it is not announced again. */
    edited(/** @type {string} */ note = '') {
      drop();
      if (status.textContent !== note) say(note, '', true);
    },
  };
}
