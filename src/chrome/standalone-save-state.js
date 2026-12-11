import { DRAFT_SIZE_HELP } from '../model/draft-size.js';

class DraftConflict extends Error {}

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Check your connection, then try again.';

/** @param {string} path @param {RequestInit} [options] */
export async function requestStandalone(path, options) {
  let response;
  try { response = await fetch(path, options); }
  catch (error) {
    if (error instanceof TypeError) throw new Error(UNREACHABLE, { cause: error });
    throw error;
  }
  if (response.status === 413) throw new Error(DRAFT_SIZE_HELP);
  if (response.status === 409) {
    throw new DraftConflict('This draft changed elsewhere. Copy your edits before reloading to get the newer draft.');
  }
  if (response.ok) return response.json();
  const data = await response.json().catch(() => ({}));
  throw new Error(data.error || 'The save service refused the request.');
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

  /** @param {BeforeUnloadEvent} event */
  function warnUnsaved(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  /** @param {string} message */
  function show(message, saving = false) {
    region.toggleAttribute('data-saving', saving);
    region.textContent = message;
  }

  return {
    get hasError() { return Boolean(saveError); },
    get conflicted() { return conflicted; },
    start(isSave) { show(isSave ? 'Saving…' : '', isSave); },
    succeeded() {
      saveError = '';
      conflicted = false;
      win.removeEventListener('beforeunload', warnUnsaved);
      if (region.hasAttribute('data-saving')) show('');
    },
    /** @param {Error} error @param {import('./standalone-shell.js').SaveKind} kind */
    failed(error, kind) {
      if (kind === 'save') {
        conflicted = error instanceof DraftConflict;
        saveError = `Draft not saved. Your edits are still here. ${error.message}`;
        win.addEventListener('beforeunload', warnUnsaved);
        show(saveError);
      } else {
        const what = kind === 'reset' ? 'reset the page' : 'undo the reset';
        show(`Could not ${what}. The page is unchanged. ${error.message} ${saveError}`.trim());
      }
    },
    showEditorError(message) {
      if (!region.hasAttribute('data-saving')) show(saveError ? `${saveError} ${message}` : message);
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
