// One canvas text box (decision 0009). Typing costs no render (LAT-2). Prose saves on Escape, captions
// and action labels cancel. Enter continues from the article title or splits a paragraph at the caret.

import { deepActiveElement } from './canvas-focus.js';
import { COMPOSING, markComposing } from './composing.js';
import { endsBy } from './end-text.js';
import { toCancel, toRetry } from './hands.js';
import { drawSample, sampleBox } from './sample-words.js';
import { coverWords, textHost } from './text-host.js';

export { applyBoundNote } from './bound-note.js';
export { textField, textHost } from './text-host.js';

/** @typedef {import('../model/types.js').Block} Block */
/**
 * @typedef {{ multiline: boolean, paragraph?: boolean, continuation?: boolean,
 *   empty?: 'commit' | 'backspace', resume?: () => void,
 *   field?: 'caption' | 'label', title?: boolean, atStart?: boolean, reveal?: boolean,
 *   sample?: string, back?: () => void, step: (side: 'undo' | 'redo') => boolean,
 *   label: string, words: string, starter?: boolean, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement) => void,
 *   commit: (value: string, advance?: boolean, tail?: string) => string | Promise<string>,
 *   wait: (run: () => void) => boolean }} TextEdit
 * `words` are the stored words the box opens on, all selected when `starter` (its template's words, which the first
 * keystroke replaces); `commit` returns '' once saved (or nothing changed), else why
 * not; `say` announces a message and returns the id of the element that holds it; `wait` takes a blur commit
 * that must wait (a press in progress) and returns false when it may run now. `sample`: the text may stay empty,
 * and shows this word; `back` goes to the text before it.
 */

// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;field-sizing:content;cursor:text;position:relative;z-index:1;--ui-ring:transparent';
const SLOT = 'agility-text';
const ERROR = 'display:block;margin:calc(var(--ui-spacing, 0.25rem)*1.5) 0 0;font-size:0.8125rem;font-weight:400;'
  + 'font-style:normal;line-height:1.25;letter-spacing:normal;text-align:start';
let errors = 0;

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
 * words selected. An empty article paragraph can be removed. Escape cancels a blank prose edit.
 * A refused commit reopens on the same block after a repaint, without taking focus back from another control.
 * @param {HTMLElement} node the block on the canvas @param {TextEdit} edit
 * @param {string} [draft] untrimmed words from a refused save @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft) {
  const { multiline, label, words, starter, say, commit, wait } = edit;
  const doc = node.ownerDocument;
  // The next line borrows the paragraph's column until it has text. No block or place exists yet.
  const host = edit.continuation ? doc.createElement('p') : textHost(node);
  if (!host) return null;
  const shown = host.textContent ?? '';
  const box = /** @type {HTMLTextAreaElement} */ (doc.createElement('textarea'));
  box.dataset.slot = SLOT;
  box.dir = 'auto';
  box.value = draft ?? words;
  if (!edit.sample && !words && host.localName !== 'figure') box.placeholder = shown;
  box.rows = multiline ? 2 : 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', edit.field ? label : `${label} text`);
  const shortcuts = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', (edit.paragraph ? 'Enter Shift+Enter ' : '') + shortcuts);
  box.style.cssText = BOX;
  if (edit.sample) sampleBox(box, edit.sample, host);
  // Prose errors appear below the words. A button keeps its size and uses the canvas alert.
  const error = doc.createElement('span');
  error.dataset.slot = 'field-error';
  error.id = `${SLOT}-error-${++errors}`;
  error.dir = 'ltr';
  error.style.cssText = ERROR;
  let open = true, typed = draft !== undefined, asked = false;
  /** What was refused as it stands. @type {string | undefined} */ let refused = draft;
  const focused = () => deepActiveElement(box) === box;
  const close = (/** @type {boolean} */ refocus) => {
    const back = refocus && focused(); // A delayed save can finish after focus has left.
    open = false;
    box.remove();
    if (restore) restore();
    else if (edit.continuation) host.remove();
    else host.textContent = shown;
    if (edit.sample && !shown) drawSample(host, edit.sample);
    if (back && node.isConnected) node.focus({ preventScroll: true });
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  /** @param {boolean} refocus */
  const finish = async (refocus, advance = false, split = 0) => {
    if (!open) return;
    // Save the exact input before calling the host, which can replace the canvas even before returning.
    const raw = box.value, value = cleanText(split ? raw.slice(0, split) : raw, multiline);
    const tail = split ? cleanText(raw.slice(split), true) : '';
    open = false; // a commit renders, and the render's blur must not end the box a second time
    // A repaint also flushes the box. Never interpret that synthetic blur as a request to delete a block.
    // Nor is a visit: only a paragraph the author has emptied goes when it is left.
    const remove = !value && edit.empty && (advance
      || (!refocus && box.isConnected && edit.empty === 'commit' && !!cleanText(words, multiline)));
    let why = value || edit.field === 'caption' || edit.sample || remove ? commit(value, advance, tail) : '';
    if (typeof why !== 'string') {
      asked = box.readOnly = true;
      why = await why;
    }
    refused = why ? raw : undefined;
    if (why) {
      open = box.isConnected;
      let retry = box;
      if (!open) {
        restore?.();
        const current = edit.current();
        retry = current && editText(current, edit, raw);
      }
      if (retry) {
        retry.readOnly = false;
        if (split) retry.setSelectionRange(split, split);
        retry.title = `${label} not saved: ${why}`;
        say(`${retry.title}. The words stay in the box. ${toRetry(doc, value, edit)}`);
        return;
      }
      say(`${label} not saved: ${why}. Dropped: ${cleanText(raw, multiline)}`);
    }
    close(refocus && !advance);
  };
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || !open) return; // 229: an IME is still composing (Safari)
    // The fresh box has no native undo yet. Once typing starts, leave undo to the browser.
    if (!typed && box.value === words && (ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
      if (ev.repeat || edit.step(ev.shiftKey ? 'redo' : 'undo')) ev.preventDefault();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (edit.field) close(true);
      else finish(true);
      return;
    }
    if (ev.key === 'Backspace' && (edit.continuation || edit.empty || edit.back) && !ev.repeat && !ev.altKey
      && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !box.selectionStart && !box.selectionEnd && !box.value.trim()) {
      ev.preventDefault();
      if (edit.continuation) cancelDraft();
      else if (edit.back) { finish(false); edit.back(); }
      else finish(true, true);
      return;
    }
    if (ev.key !== 'Enter' || ev.altKey) return;
    if (ev.repeat) { ev.preventDefault(); return; }
    const advance = !ev.metaKey && !ev.ctrlKey && !ev.shiftKey;
    const { selectionStart: at, selectionEnd, value } = box;
    let split = 0;
    if (multiline && !ev.metaKey && !ev.ctrlKey) {
      if (!edit.paragraph || ev.shiftKey || at !== selectionEnd) return;
      if (at < value.length && (edit.empty !== 'commit' || value.trim())) {
        if (!value.slice(0, at).trim() || !value.slice(at).trim()) return;
        split = at;
      }
    }
    ev.preventDefault();
    // An empty first text has nothing to split or to go on from. An empty title goes on to it.
    if (edit.sample && multiline && advance && !value.trim()) return;
    if (edit.field === 'caption' || edit.sample || cleanText(value, multiline)) {
      finish(true, advance && (multiline || !!edit.title), split);
      return;
    }
    // Plain Enter changes the paragraph structure. Ctrl/Cmd+Enter validates the existing field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    const reason = ' cannot be empty';
    const instruction = `${reason}: type words, or ${toCancel(doc)} to cancel.`;
    box.title = label + reason;
    box.setAttribute('aria-invalid', 'true');
    if (edit.field) {
      box.setAttribute('aria-errormessage', say(label + instruction));
      return;
    }
    const name = doc.createElement('bdi'), message = doc.createElement('span');
    name.textContent = label;
    message.textContent = instruction;
    error.replaceChildren(name, message);
    say(label + instruction);
    host.append(error);
    box.setAttribute('aria-errormessage', error.id);
  });
  box.addEventListener('input', () => {
    typed = true;
    if (!box.hasAttribute('aria-invalid')) return;
    for (const name of ['aria-invalid', 'aria-errormessage', 'title']) box.removeAttribute(name);
    error.remove();
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; a blur from a press on the canvas commits once the press ends, so the
  // press's own drag is never cut short.
  const held = () => { if (!focused()) finish(false); }; // a press back into the box keeps it open
  box.addEventListener('blur', () => {
    const leave = () => {
      if (!open || (box.isConnected && doc.hasFocus?.() === false)) return;
      if (!wait(held)) finish(false);
    };
    // Leaving ends a letter that was being composed: its last form comes first.
    if (open) box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  markComposing(box);
  endsBy(box, () => {
    const now = cleanText(box.value, multiline);
    if (!open || now === cleanText(words, multiline)) return true;
    if (box.value === refused) return false; // It says why. Undo doesn't send it again.
    // Only a caption and a title can be stored without words. Any other text gets back those it had.
    if (!now && !edit.sample && edit.field !== 'caption') {
      close(true);
      return null;
    }
    if (box.hasAttribute(COMPOSING)) return !say('Finish the letter you are writing first.');
    const ended = finish(true);
    return asked ? ended.then(() => refused === undefined) : refused === undefined;
  });
  const restore = edit.field && coverWords(host, box);
  if (!restore) host.replaceChildren(box);
  if (edit.continuation) {
    host.style.marginBlock = 'var(--agility-gap-m) 0';
    node.append(host);
  }
  if (draft === undefined || deepActiveElement(node) === node) {
    box.focus({ preventScroll: true });
    edit.hint(box);
    if (edit.atStart || edit.continuation || edit.reveal) {
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  const end = edit.atStart && !starter && draft === undefined ? 0 : box.value.length;
  box.setSelectionRange(starter && draft === undefined ? 0 : end, end);
  return box;
}
