// One canvas text box (decision 0018), a textarea or, in a paragraph with marks, a box that has them. Typing costs no
// render (LAT-2). Escape keeps the words, in every text: they go only when the author deletes them. What the keys do is
// in text-keys.js.

import { deepActiveElement } from './canvas-focus.js';
import { cannotBeEmpty } from './cannot-be-empty.js';
import { cleanText, linesNow, linesOf, paragraphsIn } from './clean-text.js';
import { endsBy, endText } from './end-text.js';
import { sayRefused } from './hands.js';
import { staysOpen } from './kept-text.js';
import { goesOnIn, lateLetters, sentAs, takeUp } from './late-letters.js';
import { markedPieces, marksChanged, noteTyped, stepsFor } from './marked-words.js';
import { COMPOSING, drawSample, fromLine, marksFor, markComposing, textBox, toLine } from './text-box.js';
import { coverWords, putBelow, textHost, whatShows } from './text-host.js';
import { textKeys } from './text-keys.js';

export { cleanText } from './clean-text.js';
export { flushText } from './end-text.js';
export { otherMarks } from './marked-words.js';
export { storedRuns, textField, textHost } from './text-host.js';

/** @typedef {import('./text-edit-types.js').TextEdit} TextEdit */
/** @typedef {import('./late-letters.js').Late} Late */
/** The box this one takes the place of, with the steps taken in it. Without `box` it was drawn away.
 * @typedef {{ steps: import('./written-steps.js').Steps, box?: HTMLTextAreaElement, host?: HTMLElement,
 *   show?: () => void, shown?: string, typed?: boolean }} From */

/**
 * Mounts the text box in `node`'s content element and focuses it, the caret at the end or, on starter words, the
 * words selected. An empty article paragraph can be removed. Escape in a text that was emptied puts back its
 * words, unless it may be empty.
 * A refused commit reopens on the same block after a repaint, without taking focus back from another control.
 * @param {HTMLElement} node the block on the canvas @param {TextEdit} edit
 * @param {string} [draft] untrimmed words from a refused save @param {Late} [more] written before it opened
 * @param {From} [from] @returns {HTMLTextAreaElement | null}
 */
export function editText(node, edit, draft, more, from) {
  const { multiline, label, starter, say, wait } = edit;
  const doc = node.ownerDocument, canvas = /** @type {HTMLElement} */ (node.parentElement);
  // The next line borrows the block's column until it has a block of its own.
  const host = from?.host ?? (edit.continuation ? doc.createElement('p') : textHost(node));
  if (!host) return null;
  const shown = from?.shown ?? host.textContent ?? '', show = from?.show ?? whatShows(host);
  const { steps, formatted } = stepsFor(edit, draft, more, from?.steps);
  const box = textBox(host, edit, draft ?? edit.words, steps, formatted);
  const sayEmpty = cannotBeEmpty(box, host, edit);
  const marks = edit.marks ??= edit.paragraph ? marksFor(edit, doc) : undefined;
  let open = true, typed = draft !== undefined || !!from?.typed, asked = false;
  /** @type {ReturnType<typeof lateLetters> | undefined} */ let late;
  /** @type {Promise<void>} */ let ending;
  if (!from?.box) edit.refused = draft;
  const focused = () => deepActiveElement(box) === box;
  const close = (/** @type {boolean} */ refocus) => {
    // A late answer can come after focus has left. A text put back is sent with the author in it.
    const back = (refocus || draft !== undefined) && focused();
    open = false;
    box.remove();
    if (restore) restore();
    else if (edit.continuation) host.remove();
    else show();
    if (edit.sample && !shown) drawSample(host, edit.sample);
    if (back && node.isConnected) node.focus({ preventScroll: true });
    edit.closed?.();
    edit.shut?.();
    noMarks();
  };
  const noMarks = () => { edit.marks = undefined; marks?.close(); };
  /** The page was drawn without it, and it opens again as it was. @param {string} words @param {number[]} [place] */
  const reopen = (words, place = [box.selectionStart, box.selectionEnd]) => {
    restore?.();
    if (formatted && box.value !== words) box.value = words;
    const current = edit.current(), retry = current && editText(current, edit, words, undefined,
      formatted ? { steps } : undefined);
    if (!retry) return null;
    goesOnIn(box, 0, retry);
    retry.title = box.title;
    retry.setSelectionRange(place[0], place[1]);
    return retry;
  };
  /** A mark is put on plain words: they go on in a box that has marks, with the caret and the author's steps. */
  const turn = () => {
    if (!open || late) return null;
    open = false;
    steps.now = { runs: [{ text: box.value }], from: box.selectionStart, to: box.selectionEnd };
    const next = editText(node, edit, undefined, undefined, { steps, box, host, show, shown, typed });
    if (next) goesOnIn(box, 0, next);
    return next;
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
      else if (once && !back) {
        edit.shut?.(cleanText(box.value, multiline));
        noMarks();
      }
      if (!open) return;
    }
    // The exact input first: the host can replace the canvas even before returning.
    const pieces = sent ?? paragraphsIn(box.value, edit.lines, !!advance);
    // Letters that come before the answer go in where the caret is.
    if (!sent && pieces.length > 1) caret = box.selectionStart - pieces.slice(0, -1).join('\n').length - 1;
    const raw = box.value, value = cleanText(pieces[0], multiline), marked = markedPieces(box, edit, pieces);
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
      ? edit.commit(value, advance, tail, refocus, marked) : '';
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
  textKeys(box, edit, { late: () => late, open: () => open, typed: () => typed, finish, cancelDraft, sayEmpty });
  box.addEventListener('input', () => {
    typed = true;
    edit.lines = linesNow(edit.lines, box);
    // Refused words with another mark are something else to send.
    if (formatted && box.value === edit.refused) edit.refused = undefined;
  });
  // A blur can come from a render that is clearing the canvas: commit after it, never inside it. A blur from
  // leaving the window keeps the box; one from a press on the canvas commits once the press ends, so its
  // drag isn't cut short.
  const held = () => { if (!focused() && !fromLine(box)) finish(false); }; // a press back into the box keeps it open
  const leave = () => {
    if (!open || (box.isConnected && doc.hasFocus?.() === false)) return;
    if (!wait(held)) finish(false);
  };
  box.addEventListener('blur', (ev) => {
    if (toLine(box, ev, leave)) return;
    // Leaving ends a letter that was being composed: its last form comes first.
    if (open) box.hasAttribute(COMPOSING) ? setTimeout(leave) : queueMicrotask(leave);
  });
  markComposing(box);
  endsBy(box, () => {
    const now = cleanText(box.value, multiline);
    if (edit.late?.()) return ending.then(() => endText(canvas)).then((well) => !!well);
    if (!open || (now === cleanText(edit.words, multiline) && !marksChanged(box, edit))) return true;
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
  if (from?.box) host.append(box); else if (!restore) host.replaceChildren(box);
  if (edit.continuation && !from?.box) putBelow(node, host);
  const stay = staysOpen(box, host, edit, () => open || (!!late && edit.asks()));
  marks?.open(box, turn, steps);
  if (marks && !formatted) noteTyped(box, steps);
  if (from?.box) {
    if (typed) delete box.dataset.untouched;
    // Whether it has a frame, by how it was opened (../chrome/writing-page.js).
    if (from.box.dataset.by) box.dataset.by = from.box.dataset.by;
    box.focus({ preventScroll: true });
    from.box.remove();
    return box;
  }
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
