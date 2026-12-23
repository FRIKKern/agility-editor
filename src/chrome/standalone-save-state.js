import { DRAFT_SIZE_HELP } from '../model/draft-size.js';
import { createChromeButton } from './button.js';
import { putSaid, sayIn, settleSaid } from './said-place.js';

/** @typedef {import('../core/save-findings.js').ToFix} ToFix */

/** The editor answers here whether something on its page holds changes that aren't in the page yet: an open text or
 * form, a field beside the canvas, a picture being read. The leave warning asks the same
 * (../element/standalone-leave.js). */
export const HOLDS_CHANGES = Symbol('holds changes');

export class DraftConflict extends Error { name = 'DraftConflict'; }

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Try again in a moment.';

/** An Undo reset the server refused because the page changed after the reset. */
export const AFTER_RESET = 'This page changed somewhere else after the reset, so the reset can’t be undone.';

/** A Reset, or a Redo of one, the server refused because the page changed after this tab last saw it. */
export const NOT_RESET = 'This page changed somewhere else, so it wasn’t reset.';

const WHAT = { reset: 'reset the page', restore: 'undo the reset', load: 'load the newer version' };
/** What is said when that failed, and in little room: the reason where it fits, and always what didn't happen.
 * @param {keyof typeof WHAT} kind @param {string} why */
export function couldNot(kind, why) {
  const first = `Could not ${WHAT[kind]}.`;
  return { text: `${first} The page is unchanged. ${why}`, how: { shown: `${first} ${why}`, short: first } };
}

/** @param {string} path @param {RequestInit} [options] */
export async function requestStandalone(path, options) {
  // A write says JSON: the dev server refuses a browser write that does not (scripts/lib/draft.mjs writeRefusal).
  const init = options?.method ? { ...options, headers: { 'content-type': 'application/json', ...options.headers } }
    : options;
  let response;
  try { response = await fetch(path, init); }
  catch (error) {
    if (error instanceof TypeError) throw new Error(UNREACHABLE, { cause: error });
    throw error;
  }
  if (response.status === 413) throw new Error(DRAFT_SIZE_HELP);
  if (response.status === 409) {
    throw new DraftConflict('This page changed somewhere else, so your last edit wasn’t saved.');
  }
  if (response.ok) return response.json();
  const data = await response.json().catch(() => ({}));
  throw new Error(data.error || 'The editor’s server refused the request.');
}

/** Why Check page has no result. @param {Error} error */
export const notChecked = (error) => error.cause instanceof TypeError
  ? 'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.'
  : `This version wasn’t checked. ${error.message}`;

/** Stores the page, or resets it when there is none. @param {object | null} section @param {string} body */
export const sendDraft = (section, body) =>
  requestStandalone(section ? '/api/draft' : '/api/reset', { method: section ? 'PUT' : 'POST', body });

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
      putSaid(editor, own, () => status.hasAttribute('data-stands') ? 'stands' : 'answer', { fits: true,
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

  return {
    get hasError() { return Boolean(saveError); },
    get conflicted() { return conflicted; },
    start(isSave) {
      saving = isSave;
      // While a conflict stands only the newer version is loaded (standalone-shell.js): that sends nothing.
      sent = isSave || !conflicted;
      guard();
      answering = isSave && pressed;
      if (isSave) unanswer();
      // An error stays in view while a save an edit started is on its way.
      if (!isSave || pressed || !saveError) show(isSave ? 'Saving…' : '', isSave, isSave ? notes : '');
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
      saving = false;
      saveError = '';
      conflicted = false;
      sent = unsaved = false;
      guard();
    },
    /** @param {import('./barkpark-answer.js').DraftError} error
     * @param {import('./standalone-shell.js').SaveKind} kind */
    failed(error, kind) {
      saving = answering = false;
      sent = false;
      unsaved ||= kind === 'save';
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
      } else {
        const { text, how } = couldNot(kind, error.message);
        // It answers what the author did, and nothing is wrong with the page: what they do next is answered too.
        if (answer && !saveError) {
          show(''); // An older message would hide it.
          answer(text, how);
        } else show(`${text} ${saveError}`.trim());
      }
    },
    /** The page it was about is no longer open. */
    forget() {
      saveError = notes = '';
      saving = answering = conflicted = sent = unsaved = false;
      offer();
      guard();
      show('');
    },
    showEditorError(message) {
      if (!saving) show(saveError ? `${saveError} ${message}` : message);
    },
    syncRetry(locked) {
      const hide = !saveError || conflicted;
      if (hide && doc.activeElement && retry.contains(doc.activeElement)) {
        if (conflicted) region.focus();
        else toPage();
      }
      retry.hidden = hide;
      retry.toggleAttribute('disabled', locked);
    },
  };
}
