// A native text box replaces just the words, inheriting their type. Keystrokes never repaint the section (LAT-2).
// Finishing an edit, including with Escape, submits one gesture. A refusal keeps the words available for retry.

import { shortLabel } from '../model/block-name.js';
import { writingHost } from './writing-field.js';
export { markWriting, textField } from './writing-field.js';
import { fieldTitle } from '../model/bound-display.js';
import { fieldGone, NO_LONGER } from '../model/missing-field.js';
import { deepActiveElement } from './canvas-focus.js';

/** @typedef {import('../model/types.js').Block} Block */
/**
 * @typedef {{ multiline: boolean, label: string, words: string, starter?: boolean, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement) => void,
 *   paragraph?: boolean, optional?: boolean, previous?: boolean, offset?: number,
 *   commit: (value: string, action?: string, resume?: () => void) => string | Promise<string>,
 *   wait: (run: (resume?: () => void) => void) => boolean }} TextEdit
 * `words` are the stored words the box opens on, all selected when `starter` (its template's words, which the first
 * keystroke replaces); `commit` returns '' once saved (or nothing changed), else why
 * not; `say` announces a message and returns the id of the element that holds it; `wait` takes a blur commit
 * that must wait (a press in progress) and returns false when it may run now.
 */

// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;field-sizing:content;cursor:text;user-select:text;position:relative;z-index:1';
const SLOT = 'agility-text';
const ERROR = 'display:block;margin:calc(var(--ui-spacing, 0.25rem)*1.5) 0 0;font-size:0.8125rem;font-weight:400;'
  + 'font-style:normal;line-height:1.25;letter-spacing:normal;text-align:start';
let errors = 0;

/** Why `block` is read-only on the canvas, or '' when it is not. A field binding owns its block's words; the note
 * names the field by its title in `fields`, else by its path, and a field `fields` lacks in quotes, as Block content.
 * @param {Block | undefined} block @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @param {boolean} [full] */
export function boundNote(block, fields, full = false) {
  const binding = block?.binding;
  if (binding === undefined || binding === null) return '';
  const field = typeof binding === 'object' ? /** @type {{ field?: unknown }} */ (binding).field : undefined;
  if (typeof field === 'string' && field && fieldGone(field, fields)) {
    return `Filled from “${field}”, ${NO_LONGER}. Stop filling this block to edit these words.`;
  }
  const name = typeof field === 'string' && field ? fieldTitle(field, fields) : 'a document field';
  const label = full || name === field ? name : shortLabel(name);
  return `Filled from ${label}: edit the field, not the canvas`;
}

/** @param {HTMLElement} node @param {Block} block @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function applyBoundNote(node, block, fields) {
  const note = boundNote(block, fields);
  if (note) {
    node.title = boundNote(block, fields, true);
    node.setAttribute('aria-description', note);
  }
}

/** The words a commit would set: one line for a heading, trimmed; '' when blank. */
export function cleanText(/** @type {string} */ value, /** @type {boolean} */ multiline) {
  return (multiline ? value : value.replace(/\s+/g, ' ')).trim();
}

/** Ends every open text box in `canvas` as a blur would, before a render removes it (focused or not). */
export function flushText(/** @type {HTMLElement} */ canvas) {
  for (const box of canvas.querySelectorAll(`[data-slot="${SLOT}"]`)) box.dispatchEvent(new Event('blur'));
}

/**
 * Mounts the text box in `node`'s content element and focuses it, the caret at the end or, on starter words, the
 * words selected. A blank Enter stays open, marked invalid, announced and said under the box; a blank blur cancels.
 * A refused commit reopens on the same block after a repaint, without taking focus back from another control.
 * @param {HTMLElement} node the block on the canvas @param {TextEdit} edit
 * @param {string} [draft] untrimmed words from a refused save @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft) {
  const { multiline, label, words, starter, say, commit, wait } = edit;
  const host = writingHost(node);
  if (!host) return null;
  const shown = host.textContent ?? '', doc = node.ownerDocument;
  const box = /** @type {HTMLTextAreaElement} */ (doc.createElement('textarea'));
  box.dataset.slot = SLOT;
  box.dir = 'auto';
  box.value = draft ?? words;
  if (!words) box.placeholder = shown;
  box.rows = 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', `${label} text`);
  const keys = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', edit.paragraph ? 'Enter Shift+Enter Backspace ' + keys : keys);
  box.style.cssText = BOX;
  // A blank Enter's error shows under the box, in the inspector's field-error style; the block grows to hold it.
  const error = doc.createElement('span');
  error.dataset.slot = 'field-error';
  error.id = `${SLOT}-error-${++errors}`;
  error.dir = 'ltr';
  error.style.cssText = ERROR;
  let open = true;
  /** @param {() => void} [resume] */
  const finish = async (refocus = false, action = '', resume) => {
    if (!open) return;
    // Save the exact input before calling the host, which can replace the canvas even before returning.
    const raw = box.value, value = cleanText(raw, multiline);
    open = false; // a commit renders, and the render's blur must not end the box a second time
    let why = commit(value, action, resume);
    if (typeof why !== 'string') {
      box.readOnly = true;
      why = await why;
    }
    if (why) {
      open = box.isConnected;
      let retry = box;
      if (!open) {
        const current = edit.current();
        retry = current && editText(current, edit, raw);
      }
      if (retry) {
        retry.readOnly = false;
        retry.title = `${label} not saved: ${why}`;
        say(`${retry.title}. The words stay in the box. Try saving again.`);
        return;
      }
      say(`${label} not saved: ${why}. Dropped: ${value}`);
    }
    box.remove();
    host.textContent = shown;
    if (refocus && node.isConnected) node.focus({ preventScroll: true });
  };
  const focused = () => deepActiveElement(box) === box;
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || !open) return; // 229: an IME is still composing (Safari)
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(true);
      return;
    }
    if (edit.paragraph && !ev.altKey && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey
      && box.selectionStart === box.value.length && box.selectionEnd === box.selectionStart) {
      const remove = ev.key === 'Backspace' && edit.previous && !box.value;
      if (ev.key === 'Enter' || remove) {
        ev.preventDefault();
        finish(true, remove ? 'remove' : 'insert');
        return;
      }
    }
    if (ev.key !== 'Enter' || ev.altKey || (multiline && !ev.metaKey && !ev.ctrlKey)) return;
    ev.preventDefault();
    if (edit.optional || cleanText(box.value, multiline)) { finish(true); return; }
    const reason = ' cannot be empty';
    const instruction = `${reason}: type words, or Esc to cancel.`;
    box.title = label + reason;
    box.setAttribute('aria-invalid', 'true');
    const name = doc.createElement('bdi'), message = doc.createElement('span');
    name.textContent = label;
    message.textContent = instruction;
    error.replaceChildren(name, message);
    say(label + instruction);
    host.append(error);
    box.setAttribute('aria-errormessage', error.id);
  });
  box.addEventListener('input', () => {
    if (!box.hasAttribute('aria-invalid')) return;
    for (const name of ['aria-invalid', 'aria-errormessage', 'title']) box.removeAttribute(name);
    error.remove();
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; a blur from a press on the canvas commits once the press ends, so the
  // press's own drag is never cut short.
  const held = (resume) => { if (!focused()) finish(false, '', resume); };
  box.addEventListener('blur', () => {
    if (open) queueMicrotask(() => {
      if (!open || (box.isConnected && doc.hasFocus?.() === false)) return;
      if (!wait(held)) finish();
    });
  });
  host.replaceChildren(box);
  if (draft === undefined || deepActiveElement(node) === node) {
    box.focus({ preventScroll: true });
    edit.hint(box);
  }
  const end = draft === undefined ? edit.offset ?? box.value.length : box.value.length;
  box.setSelectionRange(starter && draft === undefined ? 0 : end, end);
  return box;
}
