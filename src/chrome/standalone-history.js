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
// the save service started over. The page itself is the newer one, so nothing needs doing: a note, not an error.
export const UNDO_STARTS_OVER = 'Undo starts over: the page was changed outside this tab since your last edit here.';

/** @param {HistoryEditor} el @param {Ledger} ledger */
export function mountStandaloneHistory(el, ledger) {
  const stack = el[STANDALONE_HISTORY]?.bind(el);
  if (!stack) return null;
  const doc = el.ownerDocument;
  const store = historyStore(doc.defaultView);
  const { panel, sync } = createHistoryPanel(doc, { onUndo: () => el.undo(), onRedo: () => el.redo() });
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
    load(/** @type {Draft} */ draft) {
      const { history, changed } = store.load(draft);
      if (history) {
        stack().restoreSnapshot(history);
        ledger.note([], history.fields);
      }
      return changed;
    },
    save(/** @type {Draft} */ draft) {
      store.save(draft, { ...stack().snapshot(STORED_STEPS), fields: ledger.fields() });
    },
    drop: store.drop,
  };
}
