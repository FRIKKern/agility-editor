// One canvas text box (decision 0009). Typing costs no render (LAT-2). Prose saves on Escape, captions
// and action labels cancel. Enter continues from the article title or splits a paragraph at the caret.

import { deepActiveElement } from './canvas-focus.js';
import { COMPOSING, markComposing } from './composing.js';
import { cleanText, clearRefusal, refuseEmpty, textBox } from './text-box.js';
import { coverWords, textHost } from './text-host.js';
import { enterAt, openTexts, paragraphsIn, placeOf, waitingKey } from './text-wait.js';

export { applyBoundNote, boundNote } from './bound-note.js';
export { cleanText, flushText } from './text-box.js';
export { textField, textHost } from './text-host.js';

/** @typedef {import('./text-box.js').TextEdit} TextEdit */
/** @typedef {import('./text-wait.js').Kept} Kept */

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
  let state = 'open', typed = Boolean(draft && draft.value !== words), answered = false;
  let { several = false, head = '', wish = null } = draft ?? /** @type {Partial<Kept>} */ ({});
  /** Where the author writes on, once a word has changed there. When more than one paragraph is on its way, only there.
   * @type {ReturnType<typeof placeOf> | null} */ let place = null;
  /** @type {string[]} more than one paragraph that is on its way */ let many = [];
  const focused = () => deepActiveElement(box) === box;
  const keep = (/** @type {Partial<Kept>} */ more = {}) => /** @type {Kept} */ ({ value: box.value,
    start: box.selectionStart, end: box.selectionEnd, several, head, wish, focus: focused(), ...more });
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
    wish = { how: 'leave', refocus };
    if (refocus && focused()) node.focus({ preventScroll: true });
  };
  const breakAt = (/** @type {number} */ from, to = from) => {
    if (!several) head = box.value.slice(0, from);
    several = true;
    box.value = `${box.value.slice(0, from)}\n${box.value.slice(to)}`;
    box.setSelectionRange(from + 1, from + 1);
  };
  /** Does what the author asked for while the box waited. */
  const goOn = () => {
    if (state !== 'open' || !wish) return;
    if (edit.busy()) state = 'turn';
    else if (wish.how === 'leave') finish(Boolean(wish.refocus));
    else if (wish.how === 'enter' || !box.value.trim()) finish(true, true);
    else wish = null;
  };
  /** @param {boolean} refocus */
  const finish = async (refocus, advance = false, split = 0) => {
    if (state !== 'open') return;
    if (edit.busy()) {
      state = 'turn';
      if (!advance) leaveBox(refocus);
      else if (!box.value.trim()) wish = { how: 'remove' };
      else {
        breakAt(split || box.value.length);
        wish = { how: 'enter' };
      }
      return;
    }
    // Save the exact input before calling the host, which can replace the canvas even before returning.
    const raw = box.value, was = several, caret = box.selectionStart;
    const all = was || !split ? paragraphsIn(raw, was, head) : [raw.slice(0, split), raw.slice(split)];
    const [first = '', ...tail] = was ? all.filter((each) => each.trim()) : all;
    const value = cleanText(first, multiline);
    state = 'asked'; // a commit renders, and the render's blur must not end the box a second time
    // A repaint also flushes the box. Never interpret that synthetic blur as a request to delete a block.
    const remove = !value && edit.empty && (advance || (!refocus && box.isConnected && edit.empty === 'commit'));
    let why = value || edit.field === 'caption' || remove
      ? commit(value, advance, tail.map((each) => cleanText(each, true)), was) : '';
    let late = was, sent = raw;
    if (typeof why !== 'string') {
      late = true;
      wish = null;
      if (advance && value && !was) breakAt(split || raw.length);
      else if (!advance) leaveBox(refocus);
      sent = box.value;
      many = tail.length ? all : [];
      place = !advance || remove || tail.length ? null
        : { before: sent.slice(0, was ? placeOf(all, caret).before.length : box.selectionStart), after: '', count: 1,
          blank: true };
      several = false; // from here on: whether the author ends paragraphs meanwhile
      const own = head;
      why = await why;
      head = own;
    }
    if (why) {
      several ||= was || (advance && Boolean(value));
      if (late && !was && box.value === sent) {
        box.value = raw;
        box.setSelectionRange(split || raw.length, split || raw.length);
        several = false;
      }
      const back = wish?.refocus && deepActiveElement(node) === node;
      wish = null;
      answered = false;
      many = [];
      state = box.isConnected ? 'open' : 'over';
      if (back && state === 'open') box.focus({ preventScroll: true });
      const current = state === 'over' ? edit.current() : null;
      if (state === 'over') restore?.();
      const retry = state === 'open' ? box : current && editText(current, edit, keep({ focus: undefined }));
      if (retry) {
        retry.title = `${label} not saved: ${why}`;
        const key = !retry.value.trim() && edit.empty ? 'Backspace' : edit.field ? 'Enter' : 'Esc';
        say(`${retry.title}. The words stay in the box. Press ${key} to retry.`);
        return;
      }
      say(`${label} not saved: ${why}. Dropped: ${cleanText(box.value, multiline)}`);
    } else if (late) {
      const here = wish?.how !== 'leave', now = keep({ focus: here }), { length } = now.value;
      if (many.length && here) place ??= placeOf(many, now.start);
      const { before = '', after = '', count = 1, blank = true } = place ?? {};
      const goes = place && now.value.startsWith(before) && now.value.endsWith(after)
        && length >= before.length + after.length;
      const at = (/** @type {number} */ caretAt) => Math.max(0, caretAt - before.length);
      const rest = !goes && !remove ? null : { ...now, value: now.value.slice(before.length, length - after.length),
        start: at(now.start), end: at(now.end), head: '' };
      close(false);
      const own = !rest && (here || now.value !== sent) ? { ...now, several: several || Boolean(place) } : null;
      edit.go(own, rest, count, blank);
      return;
    }
    close(refocus && !advance);
  };
  openTexts.set(box, () => {
    answered = state === 'asked'; // from here on a blur is the drawing's
    if (state !== 'open' && state !== 'turn') return null;
    const kept = keep();
    state = 'over';
    return () => {
      if (box.isConnected) {
        state = 'open';
        goOn();
      } else if (!edit.again(kept)) say(`${label} not saved. Dropped: ${kept.value}`);
    };
  });
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || state === 'over') return; // 229: an IME is still composing (Safari)
    const waits = state !== 'open' || several ? waitingKey(ev, edit) : '';
    if (waits) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat) return;
      if (waits === 'enter') {
        const { selectionStart: from, selectionEnd: to } = box;
        const next = from === to ? enterAt(box.value, from) : 0;
        if (next < 0 || !free(from, to)) return;
        if (next) box.setSelectionRange(next, next);
        else breakAt(from, to);
        several = true;
        wish = { how: 'enter' };
      } else if (edit.field && state === 'turn' && ev.key === 'Escape') return close(true);
      else leaveBox(true);
      return goOn();
    }
    if (state === 'asked') return;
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
      else if (state === 'turn') wish = { how: 'remove' };
      else finish(true, true);
      return;
    }
    if (ev.key !== 'Enter' || ev.altKey || state !== 'open') return;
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
      finish(true, advance && (multiline || !!edit.title), split).then(edit.closed);
      return;
    }
    // Plain Enter changes the paragraph structure. Ctrl/Cmd+Enter validates the existing field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    refuseEmpty(box, error, host, edit);
  });
  /** Whether words may change there: not in a paragraph that is on its way together with others. */
  const free = (/** @type {number} */ from, /** @type {number} */ to) => {
    if (state !== 'asked' || !many.length) return true;
    place ??= placeOf(many, from);
    if (from >= place.before.length && to <= box.value.length - place.after.length) return true;
    say('These words are being saved. Change them in a moment.');
    return false;
  };
  box.addEventListener('beforeinput', (ev) => {
    const { selectionStart: from, selectionEnd: to } = box, back = /Backward/.test(ev.inputType) && from === to;
    const on = /Forward/.test(ev.inputType) && from === to;
    if (!free(from - Number(back), to + Number(on))) ev.preventDefault();
  });
  box.addEventListener('input', () => {
    typed = true;
    clearRefusal(box, error);
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; a blur from a press on the canvas commits once the press ends, so the
  // press's own drag is never cut short.
  const held = () => { if (!focused()) finish(false); }; // a press back into the box keeps it open
  box.addEventListener('blur', (ev) => {
    // At once, since an answer can come before `leave`. A drawing that takes the box away is no leaving.
    const left = state !== 'open' && !answered && wish?.how !== 'leave'
      && (ev.relatedTarget || doc.hasFocus?.() !== false);
    const before = wish;
    if (left) wish = { how: 'leave' };
    const leave = () => {
      if (left && !ev.relatedTarget && !box.isConnected) wish = before;
      if (state === 'over' || (box.isConnected && doc.hasFocus?.() === false)) return;
      if (state !== 'open' && box.isConnected) {
        if (!focused() && wish?.how !== 'leave') wish = { how: 'leave' };
        return;
      }
      if (state === 'turn') state = 'open'; // Another page has come, and nobody will answer.
      if (!wait(held)) finish(false);
    };
    // Leaving ends a letter that was being composed: its last form comes first.
    if (state !== 'over') box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  box.addEventListener('focus', () => { if (wish?.how === 'leave') wish = null; });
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
  wish = draft?.wish ?? null;
  if (wish) queueMicrotask(goOn);
  // As words that are written: what counts unsaved words hears of them (../element/open-words.js).
  if (typed) box.dispatchEvent(new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }));
  return box;
}
