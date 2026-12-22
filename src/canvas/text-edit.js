// One canvas text box (decision 0009). Typing costs no render (LAT-2). Prose saves on Escape, captions
// and action labels cancel. Enter continues from the article title or splits a paragraph at the caret.

import { deepActiveElement } from './canvas-focus.js';
import { COMPOSING, markComposing } from './composing.js';
import { cleanText, clearRefusal, drawnAnew, putBacks, refuseEmpty, sayRefused, textBox } from './text-box.js';
import { deleteKey, splitAt, undoKey, waitingKey } from './text-keys.js';
import { seatIn } from './text-seat.js';
import { BREAK, paragraphsIn, sentWords, startOf } from './text-wait.js';

export { applyBoundNote, boundNote } from './bound-note.js';
export { cleanText, flushText, putBacks } from './text-box.js';
export { textField, textHost } from './text-host.js';

/** @typedef {import('./text-box.js').TextEdit} TextEdit */
/** @typedef {import('./text-wait.js').Kept} Kept */
/** @typedef {import('./text-wait.js').Wish} Wish */

/**
 * Mounts the text box in `node`'s content element and focuses it, the caret at the end or, on starter words, the
 * words selected. An empty article paragraph can be removed. Escape cancels a blank prose edit.
 * A refused commit reopens on the same block after a repaint, without taking focus back from another control.
 * @param {HTMLElement} node the block on the canvas @param {TextEdit} edit
 * @param {Kept} [draft] what was written while a step waited, untrimmed @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft) {
  const { multiline, label, words, starter, say, commit, wait } = edit;
  const doc = node.ownerDocument;
  const seat = seatIn(node, edit);
  if (!seat) return null;
  const hint = !words && seat.host.localName !== 'figure' ? seat.shown : '';
  const { box, error } = textBox(doc, edit, draft?.value ?? words, hint);
  /** 'open'; 'asked': its step has no answer yet; or 'over'. After a refusal only the author sends it again. */
  let state = 'open', refused = false, typed = Boolean(draft);
  /** Whether a blank line ends a paragraph here, as in a text that was written on while a step waited. */
  let several = Boolean(draft?.value.includes(BREAK));
  let drawing = false, returned = false;
  /** @type {Wish} */ let wish = '';
  const tell = () => edit.tell('These words are being saved. Change them in a moment.');
  const way = sentWords(box, tell);
  const caretAt = (/** @type {number} */ at) => box.setSelectionRange(at, at);
  const focused = () => deepActiveElement(box) === box;
  const holds = () => deepActiveElement(seat.node) === seat.node;
  const close = (/** @type {boolean} */ refocus) => {
    const back = refocus && focused(); // A delayed save can finish after focus has left.
    state = 'over';
    box.remove();
    seat.clear();
    if (back && seat.node.isConnected) seat.node.focus({ preventScroll: true });
  };
  /** The canvas was drawn anew: the same box stands there again. */
  const putBack = (stays = refused || edit.stays(state === 'asked')) => {
    if (box.isConnected) return true;
    if (state === 'over' || !stays || !seat.put(box, edit.current())) return false;
    if (holds() && wish !== 'left') box.focus({ preventScroll: true });
    return true;
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  /** Ends the paragraph at the caret, unless it has no words. */
  const breakAt = (/** @type {number} */ from, to = from) => {
    const { value } = box;
    if (!value.slice(startOf(value, from), from).trim()) return false;
    box.value = value.slice(0, from) + BREAK + value.slice(to);
    caretAt(from + BREAK.length);
    return true;
  };
  /** Sends the words, or on Enter (`advance`) those that are finished. @param {boolean} refocus
   * @param {number} [split] where Enter splits a paragraph: both halves are sent */
  const finish = async (refocus, advance = false, split = 0) => {
    if (state !== 'open') return;
    // Save the exact input before calling the host, which can replace the canvas even before returning.
    const raw = box.value, was = several;
    let sent = was && advance ? raw.slice(0, startOf(raw, box.selectionStart)) : raw, shown = '';
    const parts = was ? paragraphsIn(sent) : split ? [raw.slice(0, split), raw.slice(split)] : [raw];
    if (was && advance && !parts.length) return;
    const [first = '', ...tail] = parts, value = cleanText(first, multiline);
    state = 'asked'; // a commit renders, and the render's blur must not end the box a second time
    // A repaint also flushes the box. Never interpret that synthetic blur as a request to delete a block.
    const remove = !value && edit.empty && (advance || (!refocus && box.isConnected && edit.empty === 'commit'));
    const grows = advance && !split && Boolean(value);
    /** The author may write on, after what is sent. */
    const hold = () => {
      if (!was && advance && value) {
        breakAt(split || raw.length);
        several = true;
        sent = box.value;
      }
      way.hold(sent, grows);
      [shown, wish, typed, returned] = [box.value, box.isConnected && !focused() ? 'left' : '', false, false];
    };
    if (was) hold();
    let why = value || edit.field === 'caption' || remove
      ? commit(value, advance, tail.map((each) => cleanText(each, true)), split > 0, was) : '';
    const late = was || typeof why !== 'string';
    if (typeof why !== 'string') {
      if (!was) hold();
      why = await why;
    }
    way.release();
    if (why) {
      if (!was && shown && box.value === shown) {
        box.value = raw;
        caretAt(split || raw.length);
        several = false;
      }
      [state, refused, wish] = ['open', !edit.blocked(), ''];
      if (putBack(true)) return sayRefused(box, edit, why);
      state = 'over';
      seat.uncover();
      say(`${label} not saved: ${why}. Dropped: ${cleanText(box.value, multiline)}`);
      return;
    }
    const at = (/** @type {number} */ caret) => Math.max(0, caret - sent.length);
    const rest = { value: grows ? box.value.slice(sent.length) : '', start: at(box.selectionStart),
      end: at(box.selectionEnd), wish, focus: wish !== 'left' };
    close(refocus && !advance);
    if (late && advance) edit.go(rest);
    else if (returned) edit.reopen();
  };
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || state === 'over') return; // 229: an IME is still composing (Safari)
    const waits = state === 'asked' || several ? waitingKey(ev, edit) : '';
    if (waits) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat) return;
      const { selectionStart: from, selectionEnd: to } = box, asked = state === 'asked';
      if (waits === 'leave') {
        if (asked) wish = 'escape';
        else finish(true);
      } else if (!way.after(from)) tell();
      else if (breakAt(from, to)) {
        typed = true;
        if (asked) wish = 'enter';
        else finish(true, true);
      }
      return;
    }
    if (state === 'asked') {
      if (!undoKey(ev)) return;
      ev.preventDefault();
      tell();
      return;
    }
    // The fresh box has no native undo yet. Once typing starts, leave undo to the browser.
    if (edit.undo && !typed && box.value === words && undoKey(ev)) {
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
    if ((edit.continuation || edit.empty) && deleteKey(ev) && !box.selectionEnd && !box.value.trim()) {
      ev.preventDefault();
      if (edit.continuation) cancelDraft();
      else finish(true, true);
      return;
    }
    if (ev.key !== 'Enter' || ev.altKey) return;
    if (ev.repeat) { ev.preventDefault(); return; }
    const advance = !ev.metaKey && !ev.ctrlKey && !ev.shiftKey;
    const split = splitAt(ev, edit, box);
    if (split < 0) return;
    ev.preventDefault();
    if (edit.field === 'caption' || cleanText(box.value, multiline)) {
      finish(true, advance && (multiline || !!edit.title), split);
      return;
    }
    // Plain Enter changes the paragraph structure. Ctrl/Cmd+Enter validates the existing field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    refuseEmpty(box, error, seat.host, edit);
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
    if (state === 'over' || drawing) return;
    const drawn = drawing = drawnAnew.delete(box);
    if (drawn) putBacks.add(putBack);
    // At once, since an answer can come before `leave`.
    if (!drawing && state === 'asked' && (ev.relatedTarget || doc.hasFocus?.() !== false)) wish = 'left';
    const leave = () => {
      putBacks.delete(putBack);
      drawing = false;
      if (state === 'over' || (box.isConnected && doc.hasFocus?.() === false)) return;
      // With a host that answers, a drawing neither closes a text nor sends it: only the author does.
      if ((drawn || !box.isConnected) && putBack() && (refused || edit.stays(state === 'asked'))) return;
      if (state === 'asked') return;
      if (!wait(held)) finish(false);
    };
    // Leaving ends a letter that was being composed: its last form comes first.
    box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  box.addEventListener('focus', () => {
    if (state !== 'asked' || wish !== 'left') return;
    wish = '';
    returned = true;
  });
  markComposing(box);
  seat.put(box);
  if (draft?.focus ?? true) {
    box.focus({ preventScroll: true });
    edit.hint(box);
    if (edit.atStart || edit.continuation || edit.undo) {
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  const end = edit.atStart && !starter ? 0 : box.value.length;
  box.setSelectionRange(draft ? draft.start : starter ? 0 : end, draft ? draft.end : end);
  const how = draft?.wish;
  if (how) queueMicrotask(() => finish(how !== 'left', how === 'enter'));
  // As words that are written: what counts unsaved words hears of them (../element/open-words.js).
  if (typed) box.dispatchEvent(new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }));
  return box;
}
