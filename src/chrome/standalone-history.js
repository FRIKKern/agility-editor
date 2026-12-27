import { afterPress, FORM } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { wordsMeet } from './block-inspector-press.js';
import { createHistoryPanel } from './history-panel.js';
import { withShort } from './said-fit.js';
import { historyStore, STORED_STEPS } from './standalone-history-store.js';
import { DraftConflict } from './standalone-request.js';
import { giveWay } from './start-writing.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {{ prevRev: string, rev: string, actor: string, start: boolean,
 *   patch: import('../ops/patch-block.js').PatchBlockOp }} AgentEdit */
/** @typedef {ReturnType<typeof import('./field-ledger.js').createFieldLedger>} Ledger */
/** @typedef {import('./standalone-shell.js').ShellEditor & {
 *   [STANDALONE_HISTORY]?: () => ReturnType<typeof import('../history/stack.js').createStack> & {
 *     epoch?: number, page?: number, receive?: (edit: AgentEdit) => boolean,
 *     joinKept?: <T extends { undo: import('../history/stack.js').Entry[] }>(steps: T) => T },
 * }} HistoryEditor */

// Shown on load when the kept Undo and Redo steps belong to an older page: another tab or window saved since, or
// the editor’s server started over. The page itself is the newer one, so nothing needs doing: a note, not an error.
export const HISTORY_CLEARED = withShort(
  'Undo starts over: the page was changed outside this tab since your last edit here.',
  'Undo starts over: page changed elsewhere.');
// A save that cannot keep the Undo steps says so once: the note stays while saves keep failing, and once one
// succeeds it never comes back. The page itself is saved either way, so it is a note too, and says nothing of the
// save: it stands while the next edit is on its way.
export const HISTORY_NOT_KEPT = {
  full: withShort("Undo can't be kept after a reload: the browser has no room left for it.",
    "Undo can't be kept after a reload."),
  blocked: withShort("Undo can't be kept after a reload: the browser doesn't let this page store it.",
    "Undo can't be kept after a reload."),
};
export const HISTORY_LOST = withShort(
  'Undo starts over: the browser had no room to keep your steps through the reload.',
  'Undo starts over: the browser had no room.');

/** The boxes of the “Edit paragraph” form. */
const IN_FORM = `${FORM} :is(input, textarea)`;
/** Where words are written that aren't in the page yet: a text on the canvas, or a field beside it. */
const WRITING = `[data-slot=agility-text], ${FORM} :is(input, textarea), `
  + '[data-slot=agility-block-inspector] :is(input, textarea)';

/** @param {HistoryEditor} el @param {Ledger} ledger */
export function mountStandaloneHistory(el, ledger) {
  const stack = el[STANDALONE_HISTORY]?.bind(el);
  if (!stack) return null;
  const doc = el.ownerDocument;
  /** @type {'not yet' | 'shown' | 'over'} */ let told = 'not yet';
  const store = historyStore(doc.defaultView);
  /** @type {EventSource | undefined} */ let stream;
  /** @type {Draft | undefined} the page as the server last gave it, which the next save builds on */ let known;
  /** @typedef {import('./standalone-history-store.js').Sent & { epoch?: number }} Sent */
  /** @type {Sent | undefined} the save on its way, with the steps as they were when it was sent */ let sent;
  /** @type {Sent['steps'] | undefined} the steps kept for `known` */ let kept;
  /** @type {Sent | undefined} the last save whose answer never came: the server may hold it */ let lost;
  const steps = () => ({ ...stack().snapshot(STORED_STEPS), fields: ledger.fields() });
  // Undo and Redo sit once, in the editor's bar over the canvas, naming the step each would take. The panel lists
  // the steps by name, with Restore revision; it repeats no Undo or Redo of its own.
  const { panel, sync } = createHistoryPanel(doc);
  let locked = false;
  const show = () => sync({ undoSteps: stack().steps('undo').slice(0, STORED_STEPS),
    redoSteps: stack().steps('redo').slice(0, STORED_STEPS), currentRev: el.rev, busy: locked });
  // Cancel in “Edit paragraph” can have taken a step out. A reload mustn't bring it back, also not one before the
  // answer to a save that is on its way.
  el.addEventListener('bp-agility:form-closed', () => {
    const { joinKept } = stack();
    if (!joinKept || !known) return;
    let changed = false;
    const join = (/** @type {Sent['steps']} */ was) => {
      const now = joinKept(was);
      changed ||= now !== was;
      return now;
    };
    if (kept) kept = join(kept);
    for (const each of [lost, sent]) if (each) each.steps = join(each.steps);
    if (!changed) return;
    if (kept) store.save(known, kept);
    const on = sent ?? lost;
    if (on) store.sending(known, on);
    show();
  });
  const heading = doc.createElement('h2');
  heading.textContent = 'History';
  panel.prepend(heading);
  panel.classList.add('panel');
  // Its sides follow .details' inset, which stops at 5vw: on a phone at 200 % text, the words keep the width.
  panel.style.margin = '1rem min(1rem, 5vw)';
  doc.querySelector('.details')?.after(panel);
  /** Whether somebody else's step waits for the end of a press on the canvas. It is always taken in then, unless the
   * page is another: before words that wait in the panel, or after them when it is for the very same words.
   * @param {AgentEdit} edit @param {() => void} step */
  function stepWaits({ patch }, step) {
    const canvas = el.querySelector?.('[data-slot=agility-canvas]'), { page } = stack();
    return !!canvas && afterPress(canvas, () => { if (stack().page === page) step(); },
      wordsMeet(doc, patch) ? 'words' : 'step');
  }
  /** Hears of each step somebody else takes after `rev`.
   * @param {string} rev @param {(edit: AgentEdit) => void} onEdit */
  function listen(rev, onEdit) {
    stream?.close();
    const live = stream = new doc.defaultView.EventSource(`/api/draft/events?after=${encodeURIComponent(rev)}`);
    live.onmessage = ({ data }) => {
      const edit = /** @type {AgentEdit} */ (JSON.parse(data)), text = doc.activeElement?.closest?.(WRITING);
      const step = () => onEdit(edit);
      // Italic and Apply link put the author back in the form. The step then waits for them again: it's asked for anew.
      const back = () => !!doc.activeElement?.closest?.(IN_FORM);
      const on = () => { if (stream === live) listen(el.rev, onEdit); };
      if (!text) {
        if (!stepWaits(edit, () => { if (back()) on(); else step(); })) step();
        return;
      }
      if (giveWay(el, text, step)) return;
      // It would take the open text away, words and all. Once the author leaves it, it's asked for again. If words
      // were written there, they're being saved by then, and the page says that it changed somewhere else too.
      live.close();
      const again = () => {
        if (doc.activeElement === text) return;
        for (const type of ['focusin', 'focusout']) doc.removeEventListener(type, later);
        // Left with a press on the canvas, the text's words wait for its end. The step is here already, and waits too.
        const waiting = stream === live && stepWaits(edit, () => {
          if (!back()) step();
          on();
        });
        if (!waiting) on();
      };
      const later = () => { doc.defaultView.setTimeout(again); };
      for (const type of ['focusin', 'focusout']) doc.addEventListener(type, later);
    };
  }
  return {
    sync(/** @type {boolean} */ busy) {
      locked = busy;
      show();
    },
    /** Right before the author's page goes to the server, or a Reset. Only a save takes the steps along.
     * @param {import('./standalone-shell.js').SaveKind} kind @param {Sent['page']} page */
    sending(kind, page) {
      sent = { page: kind === 'reset' ? undefined : page, doubt: Boolean(lost), epoch: stack().epoch,
        steps: kind === 'save' ? steps() : { undo: [], redo: [], fields: [] } };
      store.sending(known, sent);
    },
    /** The server turned out to have `found`: what got no answer, or the page it started with, under another version.
     * What is on its way is sent on top of that.
     * @param {Draft} found */
    onto(found) {
      if (lost) store.sending(known, lost);
      // Cancel in “Edit paragraph” may still take a step out of what the browser now keeps for it.
      kept = store.settle(found) ? lost?.steps : undefined;
      known = found;
      lost = undefined;
      if (sent) store.sending(found, sent = { ...sent, doubt: false });
    },
    /** What was sent wasn't stored, or nobody knows. @param {any} error */
    failed(error) {
      if (!sent) return;
      if (sent.epoch !== stack().epoch) this.drop(known); // Another page is open: nothing of the old one stays.
      else if (!(error instanceof DraftConflict || error.notSent)) lost = sent;
      else if (lost) store.sending(known, lost); // The server may still hold the one before it.
      else store.refused(known);
      sent = undefined;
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
      known = draft;
      // What was written after it was sent goes with the next save.
      kept = sent?.steps ?? steps();
      const failed = store.save(draft, kept);
      sent = lost = undefined;
      if (told === 'over') return;
      if (!failed) { if (told === 'shown') told = 'over'; return; }
      told = 'shown';
      return HISTORY_NOT_KEPT[failed];
    },
    // Resubscribe at every local save so a change arriving during the save is replayed from its receipt.
    watch(/** @type {Draft} */ draft, /** @type {(edit: AgentEdit) => void} */ onEdit) {
      known = draft;
      if (draft.watch) listen(draft.rev, onEdit);
    },
    /** Which page is open: another number once it is replaced. */
    page: () => stack().epoch,
    receive: (/** @type {AgentEdit} */ edit) => stack().receive?.(edit),
    /** The page is replaced: its steps go with it. */
    drop(/** @type {Draft} */ draft) {
      sent = lost = kept = undefined;
      store.drop(draft);
    },
  };
}
