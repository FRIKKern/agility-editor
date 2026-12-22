// One canvas text box (decision 0009). Typing costs no render (LAT-2). Prose saves on Escape, captions
// and action labels cancel. Enter continues from the article title or splits a paragraph at the caret.

import { deepActiveElement } from './canvas-focus.js';
import { COMPOSING, markComposing } from './composing.js';
import { clearRefusal, refuseEmpty, SLOT, textBox } from './text-box.js';
import { coverWords, textHost } from './text-host.js';
import { openTexts, paragraphEnds } from './text-wait.js';

export { applyBoundNote, boundNote } from './bound-note.js';
export { textField, textHost } from './text-host.js';

/** @typedef {import('./text-wait.js').Kept} Kept */
/** @typedef {import('./text-box.js').TextEdit} TextEdit */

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
 * @param {Kept} [draft] what was in the box before, untrimmed @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft) {
  const { multiline, label, words, starter, say, commit, wait } = edit;
  const doc = node.ownerDocument;
  // The next line borrows the paragraph's column until it has text. No block or place exists yet.
  const host = edit.continuation ? doc.createElement('p') : textHost(node);
  if (!host) return null;
  const shown = host.textContent ?? '';
  const { box, error } = textBox(doc, edit, draft?.value ?? words, !words && host.localName !== 'figure' ? shown : '');
  /** 'open'; 'asked': its step has no answer yet; 'turn': its finish waits for the answer to another step; or 'over'.
   * The author writes on in all but the last. */
  let state = 'open', typed = Boolean(draft && draft.value !== words);
  const ends = paragraphEnds(box, draft?.ends);
  /** How the author left the box while it waited. @type {Kept['done']} */ let done = draft?.done ?? null;
  const focused = () => deepActiveElement(box) === box;
  /** @returns {Kept} */
  const keep = () => ({ value: box.value, start: box.selectionStart, end: box.selectionEnd, ends: [...ends.list], done,
    focus: focused() });
  const close = (/** @type {boolean} */ refocus) => {
    const back = refocus && focused(); // A delayed save can finish after focus has left.
    state = 'over';
    box.remove();
    if (restore) restore();
    else if (edit.continuation) host.remove();
    else host.textContent = shown;
    if (back && node.isConnected) node.focus({ preventScroll: true });
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  const leaveBox = (/** @type {boolean} */ refocus) => {
    done = { refocus };
    if (refocus) node.focus({ preventScroll: true });
  };
  /** Finishes what the author finished while the box waited. */
  const goOn = () => {
    if (state !== 'open') return;
    if (edit.busy()) state = 'turn';
    else if (ends.skipBlank()) finish(true, true);
    else if (done) finish(done.refocus);
  };
  /** @param {boolean} refocus */
  const finish = async (refocus, advance = false, split = 0) => {
    if (state !== 'open') return;
    if (edit.busy()) {
      if (!advance) leaveBox(refocus);
      else if (box.value.trim()) ends.add(split || box.value.length);
      state = 'turn';
      return;
    }
    // Paragraphs that were ended while the box waited go one by one: the rest stays in the box.
    const more = ends.skipBlank();
    // Save the exact input before calling the host, which can replace the canvas even before returning.
    const raw = box.value, at = split || raw.length;
    if (more) { if (!advance) leaveBox(refocus); advance = true; split = 0; }
    const text = more ? ends.head() : split ? raw.slice(0, split) : raw, value = cleanText(text, multiline);
    // Words that stood behind the caret when Enter was pressed are in the document already. They go along.
    const tail = more ? (value.includes(cleanText(words, multiline)) ? '' : cleanText(ends.next(), true))
      : split ? cleanText(raw.slice(split), true) : '';
    state = 'asked'; // a commit renders, and the render's blur must not end the box a second time
    // A repaint also flushes the box. Never interpret that synthetic blur as a request to delete a block.
    const remove = !value && edit.empty && (advance || (!refocus && box.isConnected && edit.empty === 'commit'));
    let why = value || edit.field === 'caption' || remove
      ? commit(value, advance, tail, done && !done.refocus && draft ? 'left' : more ? 'more' : '') : '';
    let late = more, waited = raw;
    if (typeof why !== 'string') {
      late = true;
      if (!more && advance && value) ends.add(at);
      else if (!more && !(remove && advance)) leaveBox(refocus && focused());
      waited = box.value;
      why = await why;
    }
    if (why) {
      if (late && !more && box.value === waited) ends.reset(raw, split || raw.length);
      const back = done?.refocus && deepActiveElement(node) === node;
      done = null;
      state = box.isConnected ? 'open' : 'over';
      if (back && state === 'open') box.focus({ preventScroll: true });
      let retry = box;
      if (state === 'over') {
        restore?.();
        const current = edit.current();
        retry = current && editText(current, edit, { ...keep(), focus: undefined });
      }
      if (retry) {
        retry.title = `${label} not saved: ${why}`;
        const key = !value && edit.empty ? 'Backspace' : edit.field ? 'Enter' : 'Esc';
        say(`${retry.title}. The words stay in the box. Press ${key} to retry.`);
        return;
      }
      say(`${label} not saved: ${why}. Dropped: ${cleanText(box.value, multiline)}`);
    } else if (late) {
      const now = { ...keep(), focus: !done };
      const rest = remove ? advance && now : advance && ends.list.length ? ends.rest(now) : null;
      // The author may have gone back to the first paragraph, and stays there.
      const back = rest && !done && now.start <= (ends.list[0] ?? -1);
      const left = { done: { refocus: false }, focus: false };
      const own = rest ? { ...now, value: ends.head(), ends: [], ...back ? {} : left } : now;
      if (back) Object.assign(rest, left);
      close(false);
      // Words that were changed after they were sent go as a step of their own.
      const same = remove || (!back && cleanText(own.value, multiline) === value && (rest || done));
      edit.go(same ? null : own, rest || null);
      return;
    }
    close(refocus && !advance);
  };
  const heard = () => box.dispatchEvent(new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }));
  const take = () => {
    if (state !== 'open' && state !== 'turn') return null;
    const was = state, kept = keep();
    state = 'over';
    return () => {
      if (box.isConnected) {
        state = 'open';
        if (was === 'turn') goOn();
      } else if (!edit.again(kept)) say(`${label} not saved. Dropped: ${kept.value}`);
    };
  };
  openTexts.set(box, { take, join(kept, after) {
    ends.join(kept, after);
    heard();
    if (kept.focus) box.focus({ preventScroll: true });
    if (state === 'open' && ends.list.length) goOn();
  } });
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || state === 'over') return; // 229: an IME is still composing (Safari)
    if (state !== 'open' || (ends.list.length && ev.key === 'Enter')) {
      const enter = ev.key === 'Enter' && !ev.altKey;
      const leaves = ev.key === 'Escape' || (enter && (ev.metaKey || ev.ctrlKey));
      // A line break in the same words is the browser's, as in a quote.
      if (!leaves && (!enter || ev.shiftKey || (multiline && !edit.paragraph))) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat) return;
      if (leaves || !(edit.paragraph || edit.title)) leaveBox(true);
      else ends.add();
      if (state === 'open') goOn();
      return;
    }
    // The fresh box has no native undo yet. Once typing starts, leave undo to the browser.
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
    // Plain Enter changes the paragraph structure. Ctrl/Cmd+Enter validates the existing field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    refuseEmpty(box, error, host, edit);
  });
  box.addEventListener('input', () => {
    typed = true;
    clearRefusal(box, error);
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; a blur from a press on the canvas commits once the press ends, so the
  // press's own drag is never cut short.
  const held = () => { if (!focused()) finish(false); }; // a press back into the box keeps it open
  box.addEventListener('blur', () => {
    const leave = () => {
      if (state === 'over' || (box.isConnected && doc.hasFocus?.() === false)) return;
      if (state !== 'open' && box.isConnected) {
        if (!focused()) done ??= { refocus: false };
        return;
      }
      // Another page has come, and nobody will answer.
      if (state === 'turn') state = 'open';
      if (!wait(held)) finish(false);
    };
    // Leaving ends a letter that was being composed: its last form comes first.
    if (state !== 'over') box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  box.addEventListener('focus', () => { done = null; });
  markComposing(box);
  const restore = edit.field && coverWords(host, box);
  if (!restore) host.replaceChildren(box);
  if (edit.continuation) {
    host.style.marginBlock = 'var(--agility-gap-m) 0';
    node.append(host);
  }
  if (draft?.focus ?? (!draft || deepActiveElement(node) === node)) {
    box.focus({ preventScroll: true });
    edit.hint(box);
    if (edit.atStart || edit.continuation || edit.undo) {
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  const end = edit.atStart && !starter ? 0 : box.value.length;
  box.setSelectionRange(draft ? draft.start : starter ? 0 : end, draft ? draft.end : end);
  done = draft?.done ?? null;
  if (done || ends.list.length) queueMicrotask(goOn);
  // As words that are written: what counts unsaved words hears of them (../element/open-words.js).
  if (typed) heard();
  return box;
}
