import { selectionFocusTarget } from '../canvas/canvas-focus.js';
import { createChromeButton } from './button.js';
import { askFirst, onNewWords } from './lost-words.js';
import { putSaid, sayIn, settleSaid } from './said-place.js';
import { mayPass } from './save-again.js';
import { AFTER_RESET, byItself, couldNot, notClear, NOT_RESET, ON_ITS_WAY } from './save-words.js';
import { DraftConflict } from './standalone-request.js';

export { answerPublish } from './publish-first.js';
export { mountTries } from './save-again.js';
export { ON_ITS_WAY } from './save-words.js';
export {
  DraftConflict, draftSender, inTime, limitOf, notChecked, requestStandalone, UNREACHABLE, untouched,
} from './standalone-request.js';

/** @typedef {import('../core/save-findings.js').ToFix} ToFix */

/** The editor answers here whether something on its page holds changes that aren't in the page yet: an open text or
 * form, a field beside the canvas, a picture being read. The leave warning asks the same
 * (../element/standalone-leave.js). */
export const HOLDS_CHANGES = Symbol('holds changes');
/** And here which: `{ words, picture }`. Load the newer version and Copy my edit say it. `first`: what to do with the
 * words before the page is published (publish-first.js). */
export const HOLDS_WHAT = Symbol('holds what');

/**
 * @param {import('./standalone-shell.js').ShellEditor} editor
 * @param {HTMLElement} retry
 * @param {HTMLElement} region @param {unknown} [store] @param {() => boolean} [safe] the server has the page
 */
export function createSaveState(editor, retry, region, store, safe) {
  const doc = editor.ownerDocument;
  const win = doc.defaultView;
  let saveError = '';
  let conflicted = false;
  let saving = false;
  /** Whether a change was sent and not answered yet. */
  let sent = false;
  /** Whether a save failed and none has succeeded since. */
  let unsaved = false;
  /** Whether the page tries that save again itself. */
  let again = false;
  /** What the editor said beside the error. A try nobody pressed keeps it. */
  let beside = '';
  /** The same, beside the last “Saved.” */
  let after = '';
  /** Whether a Reset or Undo reset may be done, and nothing has been answered since. */
  let unclear = false;
  /** Whether Undo reset is the way on, and not Retry save. */
  let undoAgain = false;
  /** What a saved page must have fixed before it can be published. */
  let notes = '';
  /** Whether the author pressed Retry save, and not an edit. */
  let pressed = false;
  /** Whether what is said now answers that press. */
  let answering = false;
  let said = '';
  retry.addEventListener('action', () => { pressed = true; });
  const goTo = doc.createElement('div');
  goTo.setAttribute('data-slot', 'agility-go-to-fix');
  goTo.setAttribute('style', 'display: flex; flex-wrap: wrap; gap: 0.5rem;');
  goTo.hidden = true;
  region.after(goTo);
  region.style.whiteSpace = 'pre-line';
  /** Says it where Reset speaks.
   * @type {((text: string, how: import('./said-fit.js').Fewer) => void) | undefined} */ let answer;
  /** Takes that back when the page changes. What Reset has said since stays. */ let unanswer = () => {};
  const placed = mountStatus();

  /** How saving went, and what Reset did, in the bar's own place. */
  function mountStatus() {
    const status = doc.getElementById?.('reset-status'), undo = doc.getElementById?.('undo-reset');
    const there = putSaid(editor, [region, goTo, retry], () => !region.hasAttribute('data-saving') ? 'error'
      : answering ? 'answer' : notes ? 'stands' : 'saving', { speaks: () => conflicted || !!region.textContent });
    if (!there) return false;
    const own = status ? [status, ...undo ? [undo] : []] : [];
    if (status) {
      // Undo reset is offered also when it was refused, without words.
      // What only stands to be known never hides that a save is on its way.
      const stands = () => saving ? 'check' : 'stands';
      putSaid(editor, own, () => status.hasAttribute('data-stands') ? stands() : 'answer', { fits: true, beside: true,
        speaks: () => !!status.textContent || !!undo && !undo.hidden, empty() { status.textContent = ''; } });
      answer = (text, how) => {
        status.removeAttribute('data-stands');
        status.setAttribute('data-could-not', '');
        sayIn(status, text, how);
      };
      unanswer = () => {
        if (!status.hasAttribute('data-could-not')) return;
        status.removeAttribute('data-could-not');
        sayIn(status, '');
      };
    }
    // index.html's margins are for above the bar.
    for (const node of [region, ...own, ...[retry, undo].map((part) => part?.querySelector?.('button'))]) {
      if (node) node.style.margin = '0';
    }
    return true;
  }

  /** From a button that goes, to the chosen block or the canvas. `still`: nobody pressed, so nothing scrolls. */
  function toPage(still = false) {
    const [id] = editor.selected, block = still && id ? selectionFocusTarget(editor, id, null) : null;
    if (block) block.focus({ preventScroll: true });
    else if (still || !id || !editor.focusBlock(id)) editor.focus({ preventScroll: true });
  }
  /** The buttons that are offered, by block and name. @type {Map<string, ReturnType<typeof createChromeButton>>} */
  let offered = new Map();
  /** A button for each block to fix, which puts focus on it. One with focus keeps it while it is offered.
   * @param {ToFix['blocks']} [blocks] */
  function offer(blocks = []) {
    const had = [...offered.values()].find(({ host }) => host.contains(doc.activeElement));
    offered = new Map(blocks.map(({ id, name }) => {
      const button = offered.get(`${id} ${name}`) ?? createChromeButton(doc, `Go to ${name}`, () => {
        if (!editor.focusBlock(id)) editor.focus();
      }, true);
      button.setDisabled(false);
      button.slot.tabIndex = 0; // BarkUI makes a new one a button later.
      return [`${id} ${name}`, button];
    }));
    const now = [...offered.values()];
    goTo.hidden = !now.length;
    goTo.replaceChildren(...now.map(({ host }) => host));
    if (!had) return;
    (now.includes(had) ? had : now[0])?.slot.focus();
    if (!goTo.contains(doc.activeElement)) toPage();
  }

  /** A page that is gone never hears that what was sent has failed. @param {BeforeUnloadEvent} event */
  const warnUnsaved = (event) => { if (sent || !safe?.()) askFirst(event); };
  function guard() {
    win[sent || unsaved ? 'addEventListener' : 'removeEventListener']('beforeunload', warnUnsaved);
  }

  /** `standing` lines follow the message, and are read out once, not again after each edit.
   * @param {string} message @param {string} [standing] */
  function show(message, calm = false, standing = '') {
    region.style.color = 'var(--ui-foreground)';
    region.toggleAttribute('data-saving', calm);
    const text = [message, standing].filter(Boolean).join('\n');
    if (region.textContent === text) return;
    // The same problem with a new count ("now 611") is the same news.
    const news = (standing || message).replace(/^Saved\. (?=.)/, '').replace(/\d+/g, '#');
    const known = Boolean(news) && news === said;
    // In the bar's place one live region reads for all (said-place.js).
    region.setAttribute('aria-live', placed || known ? 'off' : 'polite');
    region.toggleAttribute('data-quiet', known);
    said = news;
    region.textContent = text;
    settleSaid(region);
  }

  // "Saved." is about the whole page: it goes when something isn't in the page any more. What stands beside it stays.
  onNewWords(editor, () => {
    if (/^Saved\.(\s|$)/.test(region.textContent)) show(after, !after, notes);
  });

  return {
    get hasError() { return Boolean(saveError); },
    get conflicted() { return conflicted; },
    get again() { return again; },
    /** @param {import('./standalone-shell.js').SaveKind} kind @param {boolean} [own] the page's own try */
    start(kind, own = false) {
      if (!own) beside = '';
      const isSave = kind === 'save';
      saving = isSave;
      // While a conflict stands only the newer version is loaded (standalone-shell.js): that sends nothing.
      sent = isSave || !conflicted;
      guard();
      answering = !isSave || pressed;
      if (isSave) unanswer();
      // An error stays in view while a save an edit started is on its way.
      if (!isSave || pressed || !saveError) show(ON_ITS_WAY[kind], true, isSave ? notes : '');
      pressed = false;
    },
    /** @param {ToFix} [toFix] */
    succeeded(toFix) {
      answering = false;
      notes = toFix ? `This must be fixed before the page can be published:\n${toFix.text}` : '';
      offer(toFix?.blocks);
      // A save that follows a failed one says it worked, once: the next save or error takes its place. Not while
      // something holds changes: they aren't saved.
      const all = editor[HOLDS_CHANGES]?.() ? '' : 'Saved.';
      if (beside) show(`${all} ${beside}`.trim(), false, notes);
      else if (notes) show(all, true, notes);
      else if (saving) show(saveError ? all : '', Boolean(saveError));
      else show('');
      saving = false;
      after = beside;
      saveError = beside = '';
      conflicted = false;
      sent = unsaved = unclear = undoAgain = again = false;
      guard();
    },
    /** @param {import('./barkpark-answer.js').DraftError & import('./standalone-request.js').RequestError} error
     * @param {import('./standalone-shell.js').SaveKind} kind */
    failed(error, kind) {
      saving = answering = undoAgain = sent = false;
      // A save that failed before it still stands.
      const stands = !error.noAnswer && !error.notSent && (again || !unclear) ? saveError : '';
      const lost = notClear(kind, error, stands);
      unsaved ||= kind === 'save' || !!lost;
      guard();
      if ((kind === 'restore' || kind === 'reset') && error instanceof DraftConflict) {
        // Nothing of the author's is unsaved: the page is the saved one. The way forward is Load, as after a save's.
        conflicted = true;
        again = false;
        saveError = kind === 'reset' ? NOT_RESET : AFTER_RESET;
        show(saveError);
      } else if (kind === 'save') {
        conflicted = error instanceof DraftConflict;
        // A conflict is said plainly: its way forward is Load and Copy (standalone-conflict.js), not Retry save.
        again = !conflicted && !store && mayPass(error);
        saveError = conflicted ? error.message : `Draft not saved. Your edits are still here. ${error.message}`;
        if (again) saveError = byItself(saveError);
        notes = '';
        offer(error.toFix?.blocks);
        show(`${saveError} ${beside}`.trim());
      } else if (lost) {
        unclear ||= !stands;
        again &&= !!stands;
        undoAgain = !stands && kind === 'restore' && !error.notSent;
        saveError = stands || lost;
        show(lost);
      } else {
        const { text, how } = couldNot(kind, error.message);
        // It answers what the author did, and nothing is wrong with the page: what they do next is answered too.
        if (answer && !saveError) {
          show(''); // An older message would hide it.
          answer(text, how);
        } else show(unclear ? saveError = text : `${text} ${saveError}`.trim());
      }
    },
    /** The page it was about is no longer open. */
    forget() {
      saveError = notes = beside = '';
      saving = answering = conflicted = sent = unsaved = unclear = undoAgain = again = false;
      offer();
      guard();
      show('');
    },
    showEditorError(message) {
      if (saving) return;
      beside = saveError && message;
      show(`${saveError} ${message}`.trim());
    },
    /** @param {boolean} locked @param {boolean} [own] whether what was last done is the page's own try */
    syncRetry(locked, own = false) {
      const hide = !saveError || conflicted || undoAgain;
      if (hide && doc.activeElement && retry.contains(doc.activeElement)) {
        if (conflicted) region.focus({ preventScroll: own });
        else toPage(own);
      }
      // For Publish request: the way on.
      if (saveError && !conflicted) editor.setAttribute('draft-unsaved', undoAgain ? 'reset' : '');
      retry.hidden = hide;
      retry.toggleAttribute('disabled', locked);
    },
  };
}
