// An app that is asked about each step (`accept`) can take its time. A text that was finished stays open until the
// answer comes, and takes letters all the while: they are in it, where the author sees them. After Enter they stand on
// a line of their own, below the words that are on their way. On a yes the text that opens next starts with them; after
// Escape, or Ctrl/Cmd+Enter, that is the same text again. On a no they stay in the text, with the words that weren't
// taken. The words that are on their way can't be changed before that: a key that would is held, and that is said.
import { deepActiveElement } from './canvas-focus.js';
import { alike } from './changed-words.js';
import { linesOf } from './clean-text.js';
import { COMPOSING } from './composing.js';
import { saidBefore } from './late-undo.js';
import { sentLine, writeIn } from './take-up.js';

export { takeUp } from './take-up.js';
export { goesOnIn, sentAs } from './words-went.js';

/** What stands in the text that goes on. `was`: as the step was sent, `text`: now. `cuts`: where the author pressed
 * Enter once more. `sent`: the line that was sent, letter by letter. `done`: they finished it too. `left`: they have
 * gone on to something else.
 * @typedef {{ was: string, text: string, from: number, to: number, cuts: number[], done: boolean, left: boolean,
 *   sent?: import('./take-up.js').SentLine, line?: boolean, box?: HTMLTextAreaElement, base?: number }} Late
 * `box`: where it stood, from letter `base`. `line`: that was an empty line of its own, below the words that were sent,
 * and the author is on it or has written on it */
/** `pieces`: the paragraphs that were sent, as they were written. `advance`: writing goes on below them, or in the
 * last one if there are more. `caret`: where in that one, below 0 if over it. `goesOn`: Enter gives a new paragraph.
 * `held`: says that a key did nothing, or nothing to the `words` on their way.
 * @typedef {{ pieces: string[], advance: boolean, caret: number, multiline: boolean, goesOn: boolean,
 *   held: (words?: boolean) => void }} Sent */

/** Whether the key puts something in. @param {KeyboardEvent} ev */
const writes = (ev) => ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph')) ? /^v$/i.test(ev.key)
  : ev.keyCode === 229 || [...ev.key].length === 1 || /^(Enter|Dead|Process)$/.test(ev.key);

/** @param {HTMLTextAreaElement} box @param {Sent} sent */
export function lateLetters(box, { pieces, advance, caret, multiline, goesOn, held }) {
  const raw = box.value, { selectionStart, selectionEnd } = box, below = advance && !!raw.trim();
  const was = pieces.length > 1 ? pieces[pieces.length - 1] : below ? '' : raw;
  const head = pieces.length > 1 || below ? `${pieces.slice(0, pieces.length - 1 || 1).join('\n')}\n` : '';
  /** In order. @type {number[]} */ let cuts = [];
  const sent = sentLine(was);
  /** As the next letters come. @type {number[]} */ let chosen = [];
  let limit = head.length, shown = '', done = false, back = false, left = false;
  if (head + was !== raw) box.value = head + was;
  if (head) box.setSelectionRange(limit + Math.max(0, caret), limit + Math.max(0, caret));
  /** The caret was over the last line, and the author hasn't gone to that one. */ let over = caret < 0;
  box.dataset.asks = '';
  const before = saidBefore(box);
  const note = () => {
    [shown, chosen] = [box.value, []];
    before.note({ ...sent, cuts, limit });
  };
  note();
  const composing = () => box.isConnected && box.hasAttribute(COMPOSING);
  /** As it was written last, where the page has let go of the box, as for another layout. */
  const words = () => box.isConnected ? box.value : shown;
  const written = () => !!cuts.length || composing() || words() !== head + was;
  // The next text opens with the caret first in it. Here it can stand further in.
  const touched = () => done || back || written() || (advance && pieces.length > 1 && box.selectionStart > head.length);

  /** In the author's own lines over the last. */
  const mine = (/** @type {number} */ from, /** @type {number} */ to) =>
    from >= head.length && from < limit && !cuts.some((at) => at >= from && at < to);
  /** Where letters go that can't stand at the caret. */
  const free = () => !advance && cuts.length ? shown.length : limit;

  /** Something else stands there now, so many letters `more`. @type {(...at: [number, number, number]) => void} */
  const mark = (from, to, more) => writeIn(sent, box.value, { base: head.length, limit, cuts, chosen }, from, to, more);

  /** No line on its way is changed, or joined to another, by whatever key or menu: what was taken there is put back,
   * with all that was marked along with it, and that is said. What was written there goes below it. */
  function tidy() {
    if (!box.isConnected || box.value === shown) return;
    const { value } = box, more = value.length - shown.length;
    const { head: from, tail } = alike(shown, value, box.selectionStart - more), end = shown.length - tail;
    if (mine(from, end)) {
      mark(from, end, more);
      cuts = cuts.map((at) => at < end ? at : at + more);
      limit += more;
    } else if (composing()) return;
    else if (value.startsWith(shown.slice(0, limit))) mark(from, end, more);
    else {
      const to = free(), letters = value.slice(from, value.length - tail), at = to + letters.length;
      box.value = shown.slice(0, to) + letters + shown.slice(to);
      box.setSelectionRange(at, at);
      chosen = [];
      mark(to, to, letters.length);
      if (from < end) held(true);
    }
    note();
  }
  const typed = (/** @type {Event} */ ev) => {
    const [from, to] = chosen, then = before.again(/** @type {InputEvent} */ (ev).inputType, chosen);
    done = false;
    if (then) {
      ({ cuts, limit, now: sent.now, stood: sent.stood } = then);
      [shown, chosen] = [box.value, []];
    } else if (box.value === shown && from < to && (from >= limit || mine(from, to))) {
      mark(from, to, 0); // the same letter
      note();
    } else tidy();
  };
  // Of a letter that is composed, as it began.
  const choose = () => { if (box.value === shown) chosen = [box.selectionStart, box.selectionEnd]; };
  /** Pressed in the text again: the author goes on in it, also one that Escape finished. */
  const pressed = () => { done = over = false; back = !advance; chosen = []; };
  // A page that is drawn anew takes the box away, and the author hasn't gone anywhere.
  const leaves = () => queueMicrotask(() => {
    if (!box.isConnected || deepActiveElement(box) === box || box.ownerDocument.hasFocus?.() === false) return;
    left = true;
    back = false;
  });
  const returns = () => { left = false; };
  box.addEventListener('beforeinput', choose);
  box.addEventListener('input', typed);
  box.addEventListener('compositionend', tidy);
  box.addEventListener('pointerdown', pressed);
  box.addEventListener('blur', leaves);
  box.addEventListener('focus', returns);
  function stop() {
    delete box.dataset.asks;
    box.removeEventListener('beforeinput', choose);
    box.removeEventListener('input', typed);
    box.removeEventListener('compositionend', tidy);
    box.removeEventListener('pointerdown', pressed);
    box.removeEventListener('blur', leaves);
    box.removeEventListener('focus', returns);
  }

  /** Enter, which waits with its line. @param {KeyboardEvent} ev */
  function enter(ev) {
    const { value, selectionStart, selectionEnd } = box, lines = multiline || limit > 0;
    if (ev.altKey) return;
    if (ev.repeat) { ev.preventDefault(); return; }
    if (ev.metaKey || ev.ctrlKey || !(lines || goesOn)) {
      ev.preventDefault();
      done = written();
      return;
    }
    if (lines && (ev.shiftKey || selectionStart !== selectionEnd || !(goesOn || limit))) return;
    ev.preventDefault();
    const at = lines ? selectionStart : value.length;
    if (!value.slice(Math.max(head.length, ...cuts.filter((to) => to < at)), at).trim()) held(); else cut(at);
  }

  /** What is written now is a paragraph of its own, from letter `at`. @param {number} at */
  function cut(at) {
    box.setRangeText('\n', at, at, 'end');
    if (at < head.length + sent.now.length) mark(at, at, 1);
    box.setSelectionRange(at + 1, at + 1);
    cuts = [...cuts.map((to) => to + +(to >= at)), at].sort((a, b) => a - b);
    limit = cuts[cuts.length - 1] + 1;
    note();
    const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

  return {
    touched,
    /** @param {KeyboardEvent} ev */
    key(ev) {
      const { selectionStart: from, selectionEnd: to } = box;
      over &&= from === limit && to === limit; // an arrow moves it
      if ((over || (from < limit && !mine(from, to))) && writes(ev)) {
        const at = to > limit ? to : ev.key === 'Enter' ? limit : free();
        const front = to <= limit && !cuts.length && !!was.trim();
        // Never in front of words the author wasn't at. But Safari sends this key once the letter it composes is in the
        // text: a line break now would leave it among the words on their way. `tidy` puts it in the last line.
        const under = front && !advance && ev.key !== 'Enter' && !composing();
        if (under) cut(box.value.length); else box.setSelectionRange(at, at);
        if (from !== to) held(true);
      }
      if (writes(ev)) choose();
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Enter') enter(ev);
      else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        done = written();
      } else if (/^(Backspace|Delete)$/.test(ev.key) && (limit
        ? ev.key === 'Backspace' && box.selectionStart === limit && box.selectionEnd === limit : !touched())) {
        ev.preventDefault();
        held();
      }
    },
    /** The app said no. @returns {{ words: string, place: [number, number],
     *   lines: import('./clean-text.js').Lines | undefined }} what stays, and where the caret is. `lines`: below the
     *   one line of a heading there are others, which are no words of it. A line break that was pasted in the heading
     *   itself is a space now, as it would have been on a yes */
    refused() {
      const more = written(), text = more ? words() : raw;
      const end = head ? pieces[0].length : cuts[0] ?? text.length, own = text.slice(0, end);
      // Changing the box would cut a letter short that is being composed.
      const lines = !multiline && end < text.length && !(composing() && own.includes('\n'));
      stop();
      const stays = lines ? own.replace(/\n/g, ' ') + text.slice(end) : text;
      const sent = head ? pieces.slice(0, pieces.length - 1 || 1) : [];
      return { words: stays, lines: lines ? linesOf(stays, sent, cuts) : undefined,
        place: more ? [box.selectionStart, box.selectionEnd] : [selectionStart, selectionEnd] };
    },
    /** The app said yes, and a letter that was being composed is finished. What is written since, if anything is.
     * @param {() => void} draw draws the page, which waited for the letter @returns {Promise<Late | null>} */
    async taken(draw) {
      /** Whether a letter was begun, and the author is still there. Given up, it was writing all the same. */
      let begun = false;
      if (composing()) {
        await new Promise((well) => {
          // Another page in its place ends it with a blur only.
          for (const type of ['compositionend', 'blur']) {
            box.addEventListener(type, () => {
              begun ||= type === 'compositionend';
              setTimeout(well);
            }, { once: true, capture: true });
          }
        });
        begun &&= !left; // leaving ends the letter too
        draw();
      }
      tidy();
      const base = head.length, late = begun || touched();
      const [from, to] = [box.selectionStart, box.selectionEnd].map((at) => (at < base ? free() : at) - base);
      stop();
      return !late ? null : { was, text: words().slice(base), from, to, cuts: cuts.map((at) => at - base), done, left,
        box, base, sent,
        line: !advance && pieces.length > 1 && !was.trim() && (box.selectionStart >= base || words() !== head + was) };
    },
  };
}
