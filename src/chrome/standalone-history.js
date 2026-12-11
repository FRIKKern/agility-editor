import { STANDALONE_HISTORY } from '../history/stack.js';
import { createHistoryPanel } from './history-panel.js';
import { historyStore, STORED_STEPS } from './standalone-history-store.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {ReturnType<typeof import('./field-ledger.js').createFieldLedger>} Ledger */
/** @typedef {import('./standalone-shell.js').ShellEditor & {
 *   [STANDALONE_HISTORY]?: () => ReturnType<typeof import('../history/stack.js').createStack>,
 *   undo?: () => boolean, redo?: () => boolean,
 * }} HistoryEditor */

// Shown on load when the kept Undo and Redo steps belong to an older page: another tab or window saved since, or
// the editor’s server started over. The page itself is the newer one, so nothing needs doing: a note, not an error.
export const HISTORY_CLEARED = 'Undo starts over: the page was changed outside this tab since your last edit here.';
// A save that cannot keep the Undo steps says so once: the note stays while saves keep failing, and once one
// succeeds it never comes back. The page itself is saved either way, so it is a note too.
export const HISTORY_NOT_KEPT = {
  full: "Your edit is saved. Undo can't be kept after a reload: the browser has no room left for it.",
  blocked: "Your edit is saved. Undo can't be kept after a reload: the browser doesn't let this page store it.",
};
export const HISTORY_LOST = 'Undo starts over: the browser had no room to keep your steps through the reload.';

/** @param {HistoryEditor} el @param {Ledger} ledger */
export function mountStandaloneHistory(el, ledger) {
  const stack = el[STANDALONE_HISTORY]?.bind(el);
  if (!stack) return null;
  const doc = el.ownerDocument;
  /** @type {'not yet' | 'shown' | 'over'} */ let told = 'not yet';
  const store = historyStore(doc.defaultView);
  /** Undo and Redo here change the canvas above the panel. The pressed button keeps its place on screen, so focus
   * never scrolls out of view with it. @param {() => unknown} step */
  const steady = (step) => () => {
    const focus = doc.activeElement;
    // The control itself: its ui-toolbar-button host draws no box of its own (display: contents).
    const button = focus?.closest('[data-slot=agility-history-panel] ui-toolbar-button') ? focus : null;
    const top = button?.getBoundingClientRect().top ?? 0;
    step();
    const win = doc.defaultView;
    if (!button || !win) return;
    const keep = () => {
      if (doc.activeElement !== button) return;
      const moved = button.getBoundingClientRect().top - top;
      if (Math.abs(moved) >= 1) win.scrollBy(0, moved);
    };
    keep();
    // The canvas, the inspector and the saved page settle over the next moments: each change in the page's size
    // keeps the button in place, while it has focus. Scrolling by hand changes no size, so it is left alone.
    if (!win.ResizeObserver) return;
    const watch = new win.ResizeObserver(keep);
    watch.observe(doc.body);
    win.setTimeout(() => watch.disconnect(), 2000);
  };
  const { panel, sync } = createHistoryPanel(doc, { onUndo: steady(() => el.undo()), onRedo: steady(() => el.redo()) });
  const heading = doc.createElement('h2');
  heading.textContent = 'History';
  panel.prepend(heading);
  panel.classList.add('panel');
  panel.style.margin = '1rem';
  doc.querySelector('.details')?.after(panel);
  return {
    sync(/** @type {boolean} */ busy) {
      sync({ undoSteps: stack().steps('undo').slice(0, STORED_STEPS),
        redoSteps: stack().steps('redo').slice(0, STORED_STEPS), currentRev: el.rev, busy });
    },
    /** @returns {string | undefined} the note for the status line */
    load(/** @type {Draft} */ draft) {
      const { history, changed, lost } = store.load(draft);
      if (history) {
        stack().restoreSnapshot(history);
        ledger.note([], history.fields);
      }
      return changed ? HISTORY_CLEARED : lost ? HISTORY_LOST : undefined;
    },
    /** @returns {string | undefined} the note to keep in the status line */
    save(/** @type {Draft} */ draft) {
      const failed = store.save(draft, { ...stack().snapshot(STORED_STEPS), fields: ledger.fields() });
      if (told === 'over') return;
      if (!failed) { if (told === 'shown') told = 'over'; return; }
      told = 'shown';
      return HISTORY_NOT_KEPT[failed];
    },
    drop: store.drop,
  };
}
