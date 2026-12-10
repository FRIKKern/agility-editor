import { STANDALONE_HISTORY } from '../history/stack.js';
import { createHistoryPanel } from './history-panel.js';
import { historyStore, STORED_STEPS } from './standalone-history-store.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {ReturnType<typeof import('./field-ledger.js').createFieldLedger>} Ledger */
/** @typedef {import('./standalone-shell.js').ShellEditor & {
 *   [STANDALONE_HISTORY]?: () => ReturnType<typeof import('../history/stack.js').createStack>,
 *   undo?: () => boolean, redo?: () => boolean,
 * }} HistoryEditor */

export const HISTORY_CLEARED = 'Undo and redo history was cleared because the draft changed.';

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
    hasSteps: () => stack().steps('undo').length > 0 || stack().steps('redo').length > 0,
  };
}
