// One canvas text box (decision 0009). Typing costs no render (LAT-2). Escape keeps the words, in every text: they go
// only when the author deletes them. Enter goes on below, or splits a paragraph.

import { deepActiveElement } from './canvas-focus.js';
import { cannotBeEmpty } from './cannot-be-empty.js';
import { cleanText, linesNow, linesOf, paragraphsIn, splitsLine } from './clean-text.js';
import { COMPOSING, markComposing } from './composing.js';
import { endsBy, endText } from './end-text.js';
import { sayRefused } from './hands.js';
import { staysOpen } from './kept-text.js';
import { goesOnIn, lateLetters, sentAs, takeUp } from './late-letters.js';
import { drawSample } from './sample-words.js';
import { textBox } from './text-box.js';
import { coverWords, textHost } from './text-host.js';
import { putBelow } from './text-line.js';

export { cleanText } from './clean-text.js';
export { flushText } from './end-text.js';
export { textField, textHost } from './text-host.js';

/** @typedef {import('./text-edit-types.js').TextEdit} TextEdit */
/** @typedef {import('./late-letters.js').Late} Late */

/**
 * Mounts the text box in `node`'s content element and focuses it, the caret at the end or, on starter words, the
 * words selected. An empty article paragraph can be removed. Escape in a text that was emptied puts back its
 * words, unless it may be empty.
 * A refused commit reopens on the same block after a repaint, without taking focus back from another control.
 * @param {HTMLElement} node the block on the canvas @param {TextEdit} edit
 * @param {string} [draft] untrimmed words from a refused save @param {Late} [more] written before it opened
 * @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft, more) {
  const { multiline, label, starter, say, wait } = edit;
  const doc = node.ownerDocument, canvas = /** @type {HTMLElement} */ (node.parentElement);
  // The next line borrows the block's column until it has a block of its own.
  const host = edit.continuation ? doc.createElement('p') : textHost(node);
  if (!host) return null;
  const shown = host.textContent ?? '';
  const box = textBox(host, edit, draft ?? edit.words);
  const sayEmpty = cannotBeEmpty(box, host, edit);
  let open = true, typed = draft !== undefined, asked = false;
  /** @type {ReturnType<typeof lateLetters> | undefined} */ let late;
  /** @type {Promise<void>} */ let ending;
  edit.refused = draft;
  const focused = () => deepActiveElement(box) === box;
  const close = (/** @type {boolean} */ refocus) => {
    // A late answer can come after focus has left. A text put back is sent with the author in it.
    const back = (refocus || draft !== undefined) && focused();
    open = false;
    box.remove();
    if (restore) restore();
    else if (edit.continuation) host.remove();
    else host.textContent = shown;
    if (edit.sample && !shown) drawSample(host, edit.sample);
    if (back && node.isConnected) node.focus({ preventScroll: true });
    edit.closed?.();
    edit.shut?.();
  };
  /** The page was drawn without it, and it opens again as it was. @param {string} words @param {number[]} [place] */
  const reopen = (words, place = [box.selectionStart, box.selectionEnd]) => {
    restore?.();
    const current = edit.current(), retry = current && editText(current, edit, words);
    if (!retry) return null;
    goesOnIn(box, 0, retry);
    retry.title = box.title;
    retry.setSelectionRange(place[0], place[1]);
    return retry;
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  /** `sent`: the paragraphs it is, more than one when it is split. `caret`: where in the last one.
   * @param {boolean} refocus @param {boolean | 'under'} [advance] @param {string[]} [sent] @param {number} [caret] */
  const end = async (refocus, advance = false, sent = undefined, caret = 0) => {
    if (!open) return;
    // Drawn away after a no: it is put back, and sent from there if it is to be.
    if (!box.isConnected && stay.back()) {
      const once = stay.asked(), back = reopen(box.value);
      open = !back && !once;
      if (back && !once) edit.send?.();
      else if (once && !back) edit.shut?.(cleanText(box.value, multiline));
      if (!open) return;
    }
    // The exact input first: the host can replace the canvas even before returning.
    const pieces = sent ?? paragraphsIn(box.value, edit.lines, !!advance);
    // Letters that come before the answer go in where the caret is.
    if (!sent && pieces.length > 1) {
      caret = Math.max(0, box.selectionStart - pieces.slice(0, -1).join('\n').length - 1);
    }
    const raw = box.value, value = cleanText(pieces[0], multiline);
    const below = pieces.slice(1).map((piece) => cleanText(piece, true)), tail = below.some(Boolean) ? below : [];
    /** @type {[number, number] | undefined} */ let place;
    let words = raw, lines = !multiline && pieces.length > 1 && !pieces[0].includes('\n')
      && linesOf(raw, pieces);
    edit.ids = edit.continuation ? [] : [node.dataset.blockId];
    /** @type {Late | null} */ let next = null;
    open = false; // a commit renders, and the render's blur must not end the box a second time
    // A repaint's blur or a visit never deletes a block: only a paragraph the author has emptied goes.
    const remove = !value && edit.empty && (advance
      || (!refocus && box.isConnected && edit.empty === 'commit' && !!cleanText(edit.words, multiline)));
    let why = value || edit.field === 'caption' || edit.sample || remove
      ? edit.commit(value, advance, tail, refocus) : '';
    if (typeof why !== 'string') {
      asked = true;
      edit.refused = undefined;
      late = lateLetters(box, { pieces, advance: !!advance, caret, multiline,
        goesOn: !!(edit.paragraph || edit.title), held: edit.held });
      why = await why;
      if (why) ({ words, place, lines } = late.refused());
      else next = await late.taken(() => edit.draw?.());
      late = undefined;
    }
    edit.refused = why ? raw : undefined;
    if (why) {
      edit.again?.();
      edit.lines = lines || linesNow(edit.lines, { value: words });
      open = box.isConnected;
      /** @type {HTMLTextAreaElement | null} */ let retry = box;
      stay.refused(why);
      if (!open) retry = reopen(words, place);
      else if (place) {
        if (box.value !== words) box.value = words;
        box.setSelectionRange(place[0], place[1]);
      }
      if (retry) {
        if ((!open || draft !== undefined) && stay.takesCaret(retry)) retry.focus({ preventScroll: true });
        sayRefused(retry, edit, value, words, why);
        return;
      }
      say(`${label} not saved: ${why}. Dropped: ${cleanText(words, multiline)}`);
      edit.shut?.(cleanText(words, multiline));
    }
    else sentAs(box, pieces, edit.ids);
    if (!why) edit.over?.();
    close(refocus && !advance && !next);
    if (next && !edit.goOn?.(next)) edit.lost(next);
  };
  const finish = (/** @type {Parameters<typeof end>} */ ...how) => { ending = end(...how); return ending; };
  edit.late = () => !!late?.touched();
  edit.send = () => finish(false);
  box.addEventListener('keydown', (ev) => {
    if (late) { late.key(ev); return; }
    if (ev.isComposing || ev.keyCode === 229 || !open) return; // 229: still composing (Safari)
    // The fresh box has no native undo yet. After typing, the browser has.
    const letter = ev.key.toLowerCase(), again = letter === 'y' && ev.ctrlKey && !ev.shiftKey;
    if (!typed && box.value === edit.words && (ev.metaKey || ev.ctrlKey) && !ev.altKey
      && (letter === 'z' || again)) {
      if (ev.repeat || edit.step(ev.shiftKey || again ? 'redo' : 'undo')) ev.preventDefault();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(true);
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
    if (advance && splitsLine(edit.lines, box)) return;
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
    // An empty first text has nothing to split. An empty title goes on to it.
    if (edit.sample && multiline && advance && !value.trim()) return;
    if (edit.field === 'caption' || edit.sample || cleanText(value, multiline)) {
      const pieces = split ? [value.slice(0, split), value.slice(split)] : undefined;
      const on = !!value.slice(selectionEnd).trim() || 'under';
      finish(true, advance && (multiline || !!edit.title) ? on : false, pieces);
      return;
    }
    // Enter changes the paragraphs. Ctrl/Cmd+Enter validates the field in place.
    if (advance && edit.empty === 'commit') { finish(true, true); return; }
    if (edit.continuation && !advance) { cancelDraft(); return; }
    sayEmpty();
  });
  box.addEventListener('input', () => { typed = true; edit.lines = linesNow(edit.lines, box); });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; one from a press on the canvas commits once the press ends, so its
  // drag isn't cut short.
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
    if (edit.late?.()) return ending.then(() => endText(canvas)).then((well) => !!well);
    if (!open || now === cleanText(edit.words, multiline)) return true;
    if (box.value === edit.refused) return false; // It says why. Undo doesn't send it again.
    // Only a caption and a title can be stored without words. Any other text gets back those it had.
    if (!now && !edit.sample && edit.field !== 'caption') {
      close(true);
      return null;
    }
    if (box.hasAttribute(COMPOSING)) return !say('Finish the letter you are writing first.');
    const ended = finish(true);
    return asked ? ended.then(() => edit.refused === undefined) : edit.refused === undefined;
  });
  const restore = edit.field && coverWords(host, box);
  if (!restore) host.replaceChildren(box);
  if (edit.continuation) putBelow(node, host);
  const stay = staysOpen(box, host, edit, () => open || (!!late && edit.asks()));
  if (!more?.left && (draft === undefined || stay.takesCaret())) {
    box.focus({ preventScroll: true });
    edit.hint(box);
    if (edit.atStart || edit.continuation || edit.reveal) {
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  const last = edit.atStart && !starter && draft === undefined ? 0 : box.value.length;
  box.setSelectionRange(starter && draft === undefined ? 0 : last, last);
  if (more) {
    if (more.box) goesOnIn(more.box, more.base ?? 0, box);
    const same = cleanText(more.was, multiline) === cleanText(box.value, multiline);
    const { pieces, caret } = takeUp(box, more, same), on = !more.left && !more.done;
    // Enter in a title that waited went on from its end.
    if (!on || more.cuts.length) finish(!more.left, on ? 'under' : false, pieces, caret);
  }
  return box;
}
