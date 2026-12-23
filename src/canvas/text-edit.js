// One canvas text box (decision 0009). Typing costs no render (LAT-2). Prose saves on Escape, captions
// and action labels cancel. Enter continues from the article title or splits a paragraph at the caret.

import { deepActiveElement } from './canvas-focus.js';
import { COMPOSING, markComposing } from './composing.js';
import { byTouch, CHANGED, EMPTY, emptyText, REFUSED, stillOpen } from './hands.js';
import { textOpens } from './open-texts.js';
import { SLOT, textBox } from './text-box.js';
import { coverWords, textHost } from './text-host.js';

export { applyBoundNote } from './bound-note.js';
export { textField, textHost } from './text-host.js';

/**
 * @typedef {{ multiline: boolean, paragraph?: boolean, continuation?: boolean,
 *   empty?: 'commit' | 'backspace', resume?: () => void,
 *   field?: 'caption' | 'label', title?: boolean, atStart?: boolean, undo?: () => boolean,
 *   label: string, name: string, words: string, starter?: boolean, say: (text: string) => void,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement, again: boolean) => void,
 *   refuse: (text: string, how?: import('./hands.js').Refusal[1]) => string,
 *   gone: () => string, lose: (why: string, words: string) => void,
 *   no?: { why: string, raw: string, filled: boolean },
 *   commit: (value: string, advance?: boolean, tail?: string) => string | Promise<string>,
 *   wait: (run: () => void) => boolean }} TextEdit
 * `name` is what the bar calls it, never long; `words` are the stored words the box opens on, all selected when
 * `starter` (its template's words, which the first keystroke replaces); `commit` returns '' once saved (or nothing
 * changed), else why not; `say` only reads out; `refuse` shows why a text isn't taken until '' takes it back, and
 * returns the id of what holds it; `gone` says why no try can work any more, or ''; `lose` takes the words of a text
 * that has no place left; `no`: the last answer, while it stands, and the input it was about; `wait` takes a blur
 * commit that must wait (a press in progress) and returns false when it may run now.
 */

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
  // The next line borrows the paragraph's column. It has no block or place until it has text.
  const host = edit.continuation ? doc.createElement('p') : textHost(node);
  if (!host) return null;
  const shown = host.textContent ?? '';
  const { box, error } = textBox(doc, edit, draft ?? words, host.localName === 'figure' ? '' : shown);
  const over = textOpens(node, box);
  let open = true, typed = draft !== undefined;
  const focused = () => deepActiveElement(box) === box;
  const close = (/** @type {boolean} */ refocus) => {
    const back = refocus && focused(); // focus can have left during a slow save
    open = false;
    delete edit.no;
    edit.refuse('');
    box.remove();
    if (restore) restore();
    else if (edit.continuation) host.remove();
    else host.textContent = shown;
    over();
    if (back && node.isConnected) node.focus({ preventScroll: true });
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  /** Shows why the text isn't taken and what to do, for as long as there is something in it to send. */
  const tell = (/** @type {HTMLTextAreaElement} */ at) => {
    const { no } = edit, value = cleanText(at.value, multiline);
    if (!no) return;
    at.title = `${edit.name} not saved: ${no.why}`;
    no.filled = !!value;
    if (value || edit.empty || edit.field === 'caption') edit.refuse(...stillOpen(no.why, value, edit));
    else edit.refuse('');
  };
  /** Puts the words back in a new box, after a redraw took this one. @param {string} raw */
  const reopen = (raw) => {
    restore?.();
    const current = edit.current();
    return current && editText(current, edit, raw);
  };
  /** @param {boolean} refocus */
  const finish = async (refocus, advance = false, split = 0) => {
    if (!open) return;
    // Keep the exact input: the host can replace the canvas even before it returns.
    const raw = box.value, value = cleanText(split ? raw.slice(0, split) : raw, multiline);
    const tail = split ? cleanText(raw.slice(split), true) : '';
    open = false; // the blur of the render that follows must not end the box a second time
    // The redraw is not the author's word. What the host has said no to, and is as it was, isn't sent again for it: two
    // such texts would send each other for ever. It comes back as it stood.
    const asItWas = !box.isConnected && edit.no?.raw === raw ? edit.no.why : '';
    /** @returns {boolean} whether it is back, with its reason, and nothing more is said */
    const putBack = () => {
      const back = reopen(raw);
      if (!back) return false;
      back.title = box.title;
      back.setSelectionRange(box.selectionStart, box.selectionEnd);
      over();
      return true;
    };
    if (asItWas.startsWith(REFUSED) && putBack()) return;
    // A repaint also flushes the box. Never interpret that synthetic blur as a request to delete a block.
    const remove = !value && edit.empty && (advance || (!refocus && box.isConnected && edit.empty === 'commit'));
    let why = value || edit.field === 'caption' || remove ? commit(value, advance, tail) : '';
    if (why && why === asItWas && !edit.gone() && putBack()) return; // the same still holds, and has been said
    if (typeof why !== 'string') {
      box.readOnly = true;
      delete edit.no;
      edit.refuse(''); // sent again: what was wrong before is not what holds it now
      if (box.title) box.title = `${edit.name} is being saved`; // it stays unsaved work (element/open-words.js)
      why = await why;
    }
    let gone = '';
    if (why) {
      gone = edit.gone() || (why === CHANGED ? why : '');
      open = !gone && box.isConnected;
      const retry = gone ? null : open ? box : reopen(raw);
      if (retry) {
        retry.readOnly = false;
        if (split) retry.setSelectionRange(split, split);
        edit.no = { why, raw, filled: false };
        tell(retry);
        if (retry !== box) over();
        return;
      }
      edit.lose(gone || why, cleanText(raw, multiline));
    }
    close(!advance && (refocus || Boolean(gone))); // the caret of a text that is ended for the author goes to its block
  };
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || !open) return; // 229: an IME is still composing (Safari)
    // The fresh box has no undo of its own yet. Once typing starts, it has.
    if (edit.undo && !typed && box.value === words && (ev.metaKey || ev.ctrlKey)
      && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
      if (ev.repeat || edit.undo()) ev.preventDefault();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (edit.field) close(true);
      else finish(true);
      return;
    }
    if (ev.key === 'Backspace' && (edit.continuation || edit.empty) && !ev.repeat && !ev.altKey
      && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !box.selectionStart && !box.selectionEnd && !box.value.trim()) {
      ev.preventDefault();
      if (edit.continuation) cancelDraft();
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
    if (edit.field === 'caption' || cleanText(value, multiline)) {
      finish(true, advance && (multiline || !!edit.title), split);
      return;
    }
    // Plain Enter changes the paragraphs. Ctrl/Cmd+Enter only checks the text that is there.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    const instruction = EMPTY[Number(byTouch(doc))];
    box.title = `${label} cannot be empty`;
    box.setAttribute('aria-invalid', 'true');
    if (edit.field) {
      box.setAttribute('aria-errormessage', edit.refuse(...emptyText(label)));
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
    const invalid = box.hasAttribute('aria-invalid');
    if (invalid) {
      for (const name of ['aria-invalid', 'aria-errormessage', 'title']) box.removeAttribute(name);
      error.remove();
      if (edit.field) edit.refuse('');
    }
    if (edit.no && (invalid || edit.no.filled !== !!cleanText(box.value, multiline))) tell(box);
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. One from leaving
  // the window keeps the box; one from a press on the canvas commits once the press and its drag have ended. What
  // opens over the page to be read, and gives focus back, keeps it too (chrome/recovered-dialog.js).
  const besideText = () => deepActiveElement(doc)?.closest?.('[data-agility-keeps-text]');
  const held = () => { if (!focused()) finish(false); }; // a press back into the box keeps it open
  box.addEventListener('blur', () => {
    const leave = () => {
      if (!open || (box.isConnected && !edit.gone() && (doc.hasFocus?.() === false || besideText()))) return;
      if (!wait(held)) finish(false);
    };
    // Leaving ends a letter that was being composed: its last form comes first.
    if (open) box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  markComposing(box);
  const restore = edit.field && coverWords(host, box);
  if (!restore) host.replaceChildren(box);
  if (edit.continuation) {
    host.style.marginBlock = 'var(--agility-gap-m) 0';
    node.append(host);
  }
  if (draft === undefined || deepActiveElement(node) === node) {
    box.focus({ preventScroll: true });
    edit.hint(box, draft !== undefined);
    if (edit.atStart || edit.continuation || edit.undo) {
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  const end = edit.atStart && !starter && draft === undefined ? 0 : box.value.length;
  box.setSelectionRange(starter && draft === undefined ? 0 : end, end);
  return box;
}
