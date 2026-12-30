// Reset asks before removing work. Cancel returns focus to More. A confirmed Reset keeps the page it replaced for
// Undo reset until the next Reset, Load or reload. Undo asks if anything was written since, and waits for a save.
// A failed Reset or Undo leaves the page as it was. The save state reports the failure.
// When the page has as many blocks as the one Reset gives, or that count isn't known, the words name the author's edits
// rather than counting blocks: after only a move, "Your 4 blocks will be removed" would say nothing true.
// Reset starts the Undo steps over, so until the next edit the bar's Undo and ⌘Z (Ctrl+Z) take Undo reset too. After
// Undo reset, the bar's Redo and ⌘⇧Z reset the page again, until the next edit: the page Undo reset brought back is
// kept for Undo reset once more, so redoing loses nothing. ⌘Z or ⌘⇧Z on a block keeps the author's place: the redraw
// drops the block's focus, so it goes back to the block with the same id, or else to the first.

import { isBlankPage } from '../model/new-page.js';
import { sameData } from '../ops/collection-fields.js';
import { lendUndo } from './bar.js';
import { keepFocusInView } from './focus-in-view.js';
import { resetLoses, undoLoses } from './lost-words.js';
import { shortOf, withShort } from './said-fit.js';
import { sayIn } from './said-place.js';
import { isWriting, startWriting, writeIn } from './start-writing.js';
import { undoOffer } from './undo-offer.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ section: Section, values?: Record<string, unknown>,
 * fields: import('./standalone-shell.js').ShellEditor['fields'] }} Kept */
/**
 * @typedef {{
 *   isBusy: () => boolean, isStart: () => boolean, startBlocks?: () => number | undefined, current: () => Kept | null,
 *   unclear?: () => boolean,
 *   reset: () => Promise<Draft | undefined>, restore: (kept: Kept) => Promise<Draft | undefined>,
 *   focusEditor: () => void, isSaving?: () => boolean, holds?: () => import('./lost-words.js').Held,
 * }} ResetHooks
 * `isSaving`: busy with an edit, and with nothing else. `holds`: what the author has begun that isn't in the page.
 */

export const UNDO_WAITS = withShort('The reset is undone when the save has ended.', 'Undone when the save has ended.');
/** @param {string} left what the page is back to @param {string} yours what Undo reset brings back
 * @param {string} [short] the same as `left`, for little room */
export const resetSaid = (left, yours, short = left) => withShort(`The page is ${left}. Undo reset brings ${yours} `
  + 'back until you reload.', `The page is ${short}.`);
export const blankSaid = (/** @type {string} */ yours) => resetSaid('blank again', yours, 'blank');
const content = (/** @type {Kept | null} */ page) => page
  && ({ section: page.section, fields: page.fields ?? [], values: page.values ?? {} });

/** @param {number} n */
const blocks = (n) => `${n} ${n === 1 ? 'block' : 'blocks'}`;

export { startWriting };

/** @param {Document} doc @param {ResetHooks} hooks */
export function mountReset(doc, hooks) {
  const byId = (/** @type {string} */ id) => doc.getElementById(id);
  const button = byId('reset');
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (byId('reset-dialog'));
  const status = byId('reset-status');
  /** @type {Kept | null} */ let kept = null;
  /** The page the last reset left, which tells whether anything has been written since. @type {Kept | null} */
  let left = null;
  /** The page as it was when the author said yes to losing it, or pressed with nothing to lose.
   * @type {ReturnType<typeof now> | null} */ let agreed = null;
  let waiting = false, back = () => {};
  /** Whether the Reset that is asked about came from the bar's Redo. */ let redoing = false;
  /** Answers what the author did, each time they do it, or says something that `stands` until the next edit.
   * @param {string} text @param {string} [short] for little room @param {boolean} [stands] */
  const say = (text, short = '', stands = false) => {
    status.toggleAttribute('data-stands', stands);
    status.toggleAttribute('data-could-not', false); // standalone-save-state.js
    sayIn(status, short ? withShort(text, short) : text, { short: short || shortOf(text) });
  };
  const offer = undoOffer(doc, { press: () => { void undoReset(); }, moved() { if (!waiting) say(''); },
    answered(yes) {
      if (!yes) return;
      agreed = now();
      void undoReset();
    } });
  const holds = () => hooks.holds?.() ?? {};
  const begun = () => Boolean(holds().words || holds().picture);
  const now = () => ({ page: content(hooks.current()), holds: holds() });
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

  /** The bar's Undo and Redo are the editor's own again. */
  function takeBack() {
    back();
    lendUndo(bar(), null, 'redo');
  }
  function drop() {
    takeBack();
    kept = left = agreed = null;
    waiting = false;
    // Focus goes back to More, as after Reset: the editor's own ring would circle more than the window shows.
    if (offer.end()) hooks.focusEditor();
  }

  // An uncertain Undo leaves the edits in the last Reset’s keeping.
  const repeat = () => kept && hooks.unclear?.() && !written();

  async function reset(redo = false) {
    if (hooks.isBusy()) return;
    const before = repeat() ? kept : hooks.current();
    const at = onCanvas();
    say('');
    const draft = await hooks.reset();
    if (!draft || !before) return;
    refocus(at, draft);
    drop();
    kept = before;
    left = content(hooks.current());
    offer.bar();
    back = lendUndo(bar(), { title: 'Undo reset', run: () => { void undoReset(); } });
    if (redo) { startWriting(editor(), true); return say('Redid: reset the page.'); }
    const was = before.section.blocks.length, to = draft.section.blocks.length;
    const yours = was === to ? 'your edits' : was ? `your ${blocks(was)}` : 'the empty page';
    startWriting(editor(), true);
    say(isBlankPage(draft.section) ? blankSaid(yours)
      : resetSaid(was === to ? 'back to how it started' : `back to its ${blocks(to)}`, yours));
  }

  button.addEventListener('click', () => {
    // Reset waits in a popover (More): it closes first, so the dialog or the status line is what shows.
    const menu = /** @type {(HTMLElement & { open?: boolean }) | null} */ (button.closest?.('ui-popover') ?? null);
    if (menu) menu.open = false;
    const page = hooks.current();
    if (hooks.isBusy() || !page) return;
    if (hooks.isStart()) {
      say(isBlankPage(page.section) ? 'Nothing to reset: the page is blank already.'
        : `Nothing to reset: the page already has its ${blocks(page.section.blocks.length)}.`, 'Nothing to reset.');
      startWriting(editor(), true);
      return;
    }
    askReset();
  });
  function askReset(redo = false) {
    redoing = redo;
    const count = hooks.current().section.blocks.length, start = hooks.startBlocks?.();
    const yours = start === undefined || start === count ? 'edits' : blocks(count);
    byId('reset-detail').textContent = repeat()
      ? 'Any edits restored on the server will be removed. '
        + 'Undo reset still brings back the page from before the last Reset.'
      : resetLoses(count ? yours : '', holds(), Boolean(kept));
    dialog.open = true;
  }
  /** The bar's Redo, after an Undo reset: the page is just the one Undo reset gave, so it asks only for what isn't in
   * the page. */
  function redoReset() {
    if (begun() && !hooks.isBusy()) askReset(true);
    else void reset(true);
  }
  dialog.addEventListener('openchange', (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value === false && returnValue === 'reset') void reset(redoing);
  });
  /** Whether Undo reset would take anything the author has written since the reset. */
  const written = () => begun() || !sameData(content(hooks.current()), left);
  /** `waited`: for a save. Nobody knows what has been written in an open form meanwhile, so that is asked again. */
  async function undoReset(waited = false) {
    const saving = Boolean(hooks.isSaving?.());
    if (!kept || waiting || (hooks.isBusy() && !saving)) return;
    const yes = agreed && sameData(agreed, now()) && !(waited && begun());
    if (written() && !yes) return offer.ask(undoLoses(holds()));
    agreed = now();
    if (saving) {
      waiting = true;
      return say(UNDO_WAITS);
    }
    agreed = null;
    const page = kept, count = page.section.blocks.length, resetTo = left?.section.blocks.length;
    const at = onCanvas(), writing = isWriting(doc);
    say('');
    const draft = await hooks.restore(page);
    if (!draft) {
      if (!hooks.isBusy()) offer.bar();
      return;
    }
    drop();
    refocus(at, draft);
    lendUndo(bar(), { title: 'Redo reset', run: redoReset }, 'redo');
    if (!startWriting(editor(), true) && writing) writeIn(editor(), at);
    say(count === resetTo ? 'Reset undone: your edits are back.'
      : count ? `Reset undone: the page has its ${blocks(count)} again.` : 'Reset undone: the page is empty again.',
    'Reset undone.');
  }

  return {
    /** Whether Undo reset has a page to bring back. */
    get kept() { return kept !== null; },
    /** Locks Undo reset while the shell is busy with more than an edit, and does what waited for one. */
    sync(/** @type {boolean} */ locked) {
      offer.lock(locked && !hooks.isSaving?.());
      if (!waiting || locked) return;
      // The shell first finishes what it does after a save.
      queueMicrotask(() => {
        if (!waiting || hooks.isBusy()) return;
        waiting = false;
        void undoReset(true);
      });
    },
    /** Shows a plain note in the same status line, which the next reset or saved edit clears. */
    note(/** @type {string} */ message) { say(message, '', true); },
    /** The page is changed, and not saved yet. `stays`: Undo reset is the way on. */
    changed(stays = false) {
      takeBack();
      if (!stays) offer.edited();
    },
    /** After an edit is saved. A note the save left that is already showing stays untouched, so it is not announced
     * again. */
    edited(/** @type {string} */ note = '') {
      this.changed();
      if (status.textContent !== note && !waiting) say(note, '', true);
    },
    /** Somebody else's version stands in the way until it is loaded. */
    stopped() {
      waiting = false;
      agreed = null;
      this.edited();
    },
    /** Another page has been loaded. */
    drop,
  };
}
