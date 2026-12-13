import { DRAFT_SIZE_HELP } from '../model/draft-size.js';

class DraftConflict extends Error {}

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Try again in a moment.';

/** An Undo reset the server refused because the page changed after the reset. */
export const AFTER_RESET = 'This page changed somewhere else after the reset, so the reset can’t be undone.';

/** A Reset, or a Redo of one, the server refused because the page changed after this tab last saw it. */
export const NOT_RESET = 'This page changed somewhere else, so it wasn’t reset.';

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

  /** @param {BeforeUnloadEvent} event */
  function warnUnsaved(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  /** A note in the page's text colour, not the error colour, as Saving… is. @param {string} message */
  function show(message, calm = false) {
    region.toggleAttribute('data-saving', calm);
    region.textContent = message;
  }

  return {
    get hasError() { return Boolean(saveError); },
    get conflicted() { return conflicted; },
    start(isSave) {
      saving = isSave;
      show(isSave ? 'Saving…' : '', isSave);
    },
    succeeded() {
      // A save that follows a failed one says it worked, once: the next save or error takes its place.
      if (saving) show(saveError ? 'Saved.' : '', Boolean(saveError));
      saving = false;
      saveError = '';
      conflicted = false;
      win.removeEventListener('beforeunload', warnUnsaved);
    },
    /** @param {Error} error @param {import('./standalone-shell.js').SaveKind} kind */
    failed(error, kind) {
      saving = false;
      if ((kind === 'restore' || kind === 'reset') && error instanceof DraftConflict) {
        // Nothing of the author's is unsaved: the page is the saved one. The way forward is Load, as after a save's.
        conflicted = true;
        saveError = kind === 'reset' ? NOT_RESET : AFTER_RESET;
        show(saveError);
      } else if (kind === 'save') {
        conflicted = error instanceof DraftConflict;
        // A conflict is said plainly: its way forward is Load and Copy (standalone-conflict.js), not Retry save.
        saveError = conflicted ? error.message : `Draft not saved. Your edits are still here. ${error.message}`;
        win.addEventListener('beforeunload', warnUnsaved);
        show(saveError);
      } else {
        const what = { reset: 'reset the page', restore: 'undo the reset', load: 'load the newer version' }[kind];
        show(`Could not ${what}. The page is unchanged. ${error.message} ${saveError}`.trim());
      }
    },
    showEditorError(message) {
      if (!saving) show(saveError ? `${saveError} ${message}` : message);
    },
    syncRetry(locked) {
      const hide = !saveError || conflicted;
      if (hide && doc.activeElement && retry.contains(doc.activeElement)) {
        if (conflicted) region.focus();
        else if (!editor.selected.length || !editor.focusBlock(editor.selected[0])) editor.focus();
      }
      retry.hidden = hide;
      retry.toggleAttribute('disabled', locked);
    },
  };
}
