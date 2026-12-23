import { createChromeButton } from './button.js';
import { onNewWords } from './lost-words.js';
import { putSaid, sayIn, settleSaid } from './said-place.js';
import { DraftConflict } from './standalone-request.js';

export {
  DraftConflict, draftSender, inTime, notChecked, requestStandalone, UNREACHABLE,
} from './standalone-request.js';

/** @typedef {import('../core/save-findings.js').ToFix} ToFix */

/** The editor answers here whether something on its page holds changes that aren't in the page yet: an open text or
 * form, a field beside the canvas, a picture being read. The leave warning asks the same
 * (../element/standalone-leave.js). */
export const HOLDS_CHANGES = Symbol('holds changes');
/** And here which: `{ words, picture }`. Load the newer version and Copy my edit say it as it is. */
export const HOLDS_WHAT = Symbol('holds what');

/** An Undo reset the server refused because the page changed after the reset. */
export const AFTER_RESET = 'This page changed somewhere else after the reset, so the reset can’t be undone.';

/** A Reset, or a Redo of one, the server refused because the page changed after this tab last saw it. */
export const NOT_RESET = 'This page changed somewhere else, so it wasn’t reset.';

/** What is said while it is on its way. */
export const ON_ITS_WAY = { save: 'Saving…', reset: 'Resetting…', restore: 'Undoing the reset…', load: 'Loading…' };
/** Nobody answered, so it may be done or not. */
export const NO_ANSWER = {
  reset: 'It isn’t clear whether the page was reset. There was no answer. Your edits are still here. Retry save keeps '
    + 'them.',
  restore: 'It isn’t clear whether the reset was undone. There was no answer. Press Undo reset again.',
};
/** Never sent: the page couldn't be read to find out what became of the change before it. */
export const NOT_SENT = {
  reset: 'The page wasn’t reset. There was no answer. Your edits are still here. Retry save keeps them.',
  restore: 'The reset wasn’t undone. There was no answer. Press Undo reset again.',
};

const WHAT = { reset: 'reset the page', restore: 'undo the reset', load: 'load the newer version' };
/** What is said when that failed, and in little room: the reason where it fits, and always what didn't happen.
 * @param {keyof typeof WHAT} kind @param {string} why */
export function couldNot(kind, why) {
  const first = `Could not ${WHAT[kind]}.`;
  return { text: `${first} The page is unchanged. ${why}`, how: { shown: `${first} ${why}`, short: first } };
}

/**
 * @param {import('./standalone-shell.js').ShellEditor} editor
 * @param {HTMLElement} retry
 * @param {HTMLElement} region
 */
export function createSaveState(editor, retry, region) {
  const doc = editor.ownerDocument;
  const win = doc.defaultView;
  let saveError = '';
  let conflicted = false;
  let saving = false;
  /** Whether a change was sent and the server hasn't answered yet. */
  let sent = false;
  /** Whether a save failed and none has succeeded since. */
  let unsaved = false;
  /** Whether a Reset or an Undo reset got no answer, and nothing has been answered since. */
  let unclear = false;
  /** Whether Undo reset is the way on, and not Retry save. */
  let undoAgain = false;
  /** What a saved page must have fixed before it can be published. */
  let notes = '';
  /** Whether the author pressed Retry save, as against a save an edit starts by itself. */
  let pressed = false;
  /** Whether what is said now answers that press: Saving…, until the answer has come. */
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

  /** The page says how saving went, and what Reset did, in the bar's own place for words. */
  function mountStatus() {
    const status = doc.getElementById?.('reset-status'), undo = doc.getElementById?.('undo-reset');
    const there = putSaid(editor, [region, goTo, retry], () => !region.hasAttribute('data-saving') ? 'error'
      : answering ? 'answer' : notes ? 'stands' : 'saving', { speaks: () => conflicted || !!region.textContent });
    if (!there) return false;
    const own = status ? [status, ...undo ? [undo] : []] : [];
    if (status) {
      // Undo reset is offered also when it was tried and refused, and the line has no words.
      // What only stands to be known never hides that a save is on its way.
      const stands = () => saving ? 'check' : 'stands';
      putSaid(editor, own, () => status.hasAttribute('data-stands') ? stands() : 'answer', { fits: true,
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
    // index.html gives them margins for the place they had, above the bar.
    for (const node of [region, ...own, ...[retry, undo].map((part) => part?.querySelector?.('button'))]) {
      if (node) node.style.margin = '0';
    }
    return true;
  }

  /** Focus was on a button that goes: to the chosen block, or the canvas. */
  function toPage() {
    if (!editor.selected.length || !editor.focusBlock(editor.selected[0])) editor.focus();
  }
  /** The buttons that are offered, by block and name. @type {Map<string, ReturnType<typeof createChromeButton>>} */
  let offered = new Map();
  /** A button for each block to fix, which puts focus on it. One that has focus keeps it while it is still offered.
   * @param {ToFix['blocks']} [blocks] */
  function offer(blocks = []) {
    const had = [...offered.values()].find(({ host }) => host.contains(doc.activeElement));
    offered = new Map(blocks.map(({ id, name }) => {
      const button = offered.get(`${id} ${name}`) ?? createChromeButton(doc, `Go to ${name}`, () => {
        if (!editor.focusBlock(id)) editor.focus();
      }, true);
      button.setDisabled(false);
      button.slot.tabIndex = 0; // BarkUI makes a new one a button only later.
      return [`${id} ${name}`, button];
    }));
    const now = [...offered.values()];
    goTo.hidden = !now.length;
    goTo.replaceChildren(...now.map(({ host }) => host));
    if (!had) return;
    (now.includes(had) ? had : now[0])?.slot.focus();
    if (!goTo.contains(doc.activeElement)) toPage();
  }

  /** @param {BeforeUnloadEvent} event */
  function warnUnsaved(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  /** Leaving warns until the server has confirmed what was sent: a page that is gone never hears that it failed. */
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
    const news = (standing || message).replace(/\d+/g, '#');
    const known = Boolean(news) && news === said;
    // In the bar's place one live region reads for all (said-place.js).
    region.setAttribute('aria-live', placed || known ? 'off' : 'polite');
    region.toggleAttribute('data-quiet', known);
    said = news;
    region.textContent = text;
    settleSaid(region);
  }

  // "Saved." is about the whole page: it goes when something isn't in the page any more.
  onNewWords(editor, () => {
    if (/^Saved\.(\n|$)/.test(region.textContent)) show('', true, notes);
  });

  return {
    get hasError() { return Boolean(saveError); },
    get conflicted() { return conflicted; },
    /** @param {import('./standalone-shell.js').SaveKind} kind */
    start(kind) {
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
      if (notes) show(all, true, notes);
      else if (saving) show(saveError ? all : '', Boolean(saveError));
      else show('');
      saving = false;
      saveError = '';
      conflicted = false;
      sent = unsaved = unclear = undoAgain = false;
      guard();
    },
    /** @param {import('./barkpark-answer.js').DraftError & import('./standalone-request.js').RequestError} error
     * @param {import('./standalone-shell.js').SaveKind} kind */
    failed(error, kind) {
      saving = answering = undoAgain = false;
      sent = false;
      const lost = (error.noAnswer || error.notSent) && (kind === 'reset' || kind === 'restore');
      unsaved ||= kind === 'save' || lost;
      guard();
      if ((kind === 'restore' || kind === 'reset') && error instanceof DraftConflict) {
        // Nothing of the author's is unsaved: the page is the saved one. The way forward is Load, as after a save's.
        conflicted = true;
        saveError = kind === 'reset' ? NOT_RESET : AFTER_RESET;
        show(saveError);
      } else if (kind === 'save') {
        conflicted = error instanceof DraftConflict;
        // A conflict is said plainly: its way forward is Load and Copy (standalone-conflict.js), not Retry save.
        saveError = conflicted ? error.message : `Draft not saved. Your edits are still here. ${error.message}`;
        notes = '';
        offer(error.toFix?.blocks);
        show(saveError);
      } else if (lost) {
        unclear = true;
        undoAgain = kind === 'restore' && !error.notSent;
        saveError = (error.notSent ? NOT_SENT : NO_ANSWER)[kind];
        show(saveError);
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
      saveError = notes = '';
      saving = answering = conflicted = sent = unsaved = unclear = undoAgain = false;
      offer();
      guard();
      show('');
    },
    showEditorError(message) {
      if (!saving) show(saveError ? `${saveError} ${message}` : message);
    },
    syncRetry(locked) {
      const hide = !saveError || conflicted || undoAgain;
      if (hide && doc.activeElement && retry.contains(doc.activeElement)) {
        if (conflicted) region.focus();
        else toPage();
      }
      retry.hidden = hide;
      retry.toggleAttribute('disabled', locked);
    },
  };
}
