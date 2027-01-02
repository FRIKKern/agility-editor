// A drag with the mouse that began in the open text and leaves it goes on over the other texts of the same column, and
// what is marked can be copied. The open text stays the one place that is written in. Once the pointer is nearest to
// another text the editor owns the marking (../canvas/across-mark.js): the box goes unseen under a stand-in for its
// words, and keeps them, the focus and the browser's own drag, which goes on if the pointer comes back.
// A key, a cut or a paste does to what is marked as in one text (across-change.js). Where it can't, no letter changes,
// the marking stands and the author is told why. Were it let go, the next letters would be written where the drag
// began, which can be far from where the author looks.
import { letterAt, letterInBox } from '../canvas/caret-at.js';
import {
  canMark, column, leftOut, mark, moved, nearest, putOver, putWords, rangesOver, standIn, unmark,
} from '../canvas/across-mark.js';
import { COMPOSING } from '../canvas/composing.js';
import { changeAcross, pastedLines, seenIn } from './across-change.js';
import { does, LEFT_OUT, NOTHING } from './across-keys.js';
import { sayMarked } from './canvas-said.js';
import { apple } from './edit-hint.js';
import { keySaid, sayKey } from './key-note.js';
import { MODIFIERS } from './key-run.js';
import { pasteWords } from './paste-words.js';

/** @typedef {import('../canvas/across-mark.js').Part} Part */
/** `at`: the letter the button went down before, in `words`, which the box had then. `copy`: the stand-in, while the
 * editor owns the marking. `left`: the pointer has been out of the box. `point`: where it was last, in the window.
 * `far`: the other texts that are marked, the nearest first, and `to` the letter in the last one's words. `down`: they
 * stand below. `ranges`: what is marked. `told`: how many texts a screen reader has heard of. `seen`: the page as the
 * author marked it.
 * @typedef {{ box: HTMLTextAreaElement, id: number, words: string, at?: number, copy?: HTMLElement, left?: boolean,
 *   point?: [number, number], far: string[], to?: { at?: number, words: string }, down: boolean, ranges: Range[],
 *   told: number, seen: import('../canvas/text-edit-types.js').Marking['seen'] }} Press */

const BOX = '[data-slot="agility-text"]';

/** @param {HTMLElement} canvas */
export function selectAcross(canvas) {
  const win = /** @type {any} */ (canvas.ownerDocument.defaultView);
  const mac = apple(win?.navigator?.platform ?? '');
  /** @type {Press | null} */ let press = null;
  /** What is heard while the button is down. @type {AbortController | undefined} */ let drag;
  /** What is heard while the editor owns the marking. @type {AbortController | undefined} */ let holds;

  /** The box is seen again, with what the browser has marked in it. */
  function giveBack() {
    holds?.abort();
    if (!press?.copy) return;
    unmark(canvas);
    press.copy.remove();
    press.copy = undefined;
    press.box.style.opacity = '';
    press.box.readOnly = false;
    if (press.told) sayMarked(canvas, press.told = 0);
    if (keySaid(canvas) === NOTHING[0]) sayKey(canvas, '');
  }
  /** The caret is where the button went down. */
  function end() {
    drag?.abort();
    const { box, copy, at } = press ?? {};
    giveBack();
    press = null;
    if (box && copy && at !== undefined) box.setSelectionRange(at, at);
  }

  /** Marks the letters again, where they stand now. Somebody else may have changed the page since.
   * @returns {boolean} whether anything is marked */
  function draw() {
    if (!press?.copy) return false;
    const { box, copy, far } = press;
    if (!box.isConnected) { end(); return false; }
    if (box.value !== press.words) {
      press.at = moved(press.words, box.value, press.at ?? 0);
      press.words = box.value;
    }
    putOver(copy, box);
    const parts = column(canvas, box, copy), own = /** @type {Part} */ (parts.find((part) => part.own));
    const there = (/** @type {string} */ id) => parts.find((part) => !part.own && part.id === id);
    // The text it ended in is gone: then it ends with the one before it.
    while (far.length && !there(far[far.length - 1])) { far.pop(); press.to = undefined; }
    const last = there(far[far.length - 1]), words = last?.host.textContent ?? '', { to } = press;
    if (to?.at !== undefined && to.words !== words) press.to = { at: moved(to.words, words, to.at), words };
    if (last) press.down = parts.indexOf(last) > parts.indexOf(own);
    const other = last ? { part: last, at: press.to?.at } : { part: own, at: press.down ? box.value.length : 0 };
    press.ranges = rangesOver(parts, { part: own, at: press.at }, other);
    if (!last && press.ranges[0].collapsed) { end(); return false; }
    if (last) {
      const [a, b] = [parts.indexOf(own), parts.indexOf(last)], ids = parts.map(({ id }) => id);
      press.far = press.down ? ids.slice(a + 1, b + 1) : ids.slice(b, a).reverse();
    }
    mark(canvas, press.ranges);
    if (box.readOnly) rest();
    return true;
  }

  /** The marking stands, and nothing reaches the letters under it: the box takes no key, paste or composed letter. It
   * has something marked itself, for without that a browser may not send `copy`. Not while an app is asked: the text
   * that opens on a yes takes over what is marked (late-letters.js), and a letter would take its place. */
  function rest() {
    if (!press?.copy) return;
    const { box, at = 0, down, ranges } = press, end = box.value.length, [from, to] = down ? [at, end] : [0, at];
    box.readOnly = true;
    if ('asks' in box.dataset) box.setSelectionRange(at, at);
    else box.setSelectionRange(from < to ? from : 0, from < to ? to : end);
    if (ranges.length !== press.told) sayMarked(canvas, press.told = ranges.length);
  }

  /** Nothing is done, and the author is told why. @param {Event} ev */
  function no(ev) {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    sayKey(canvas, ...NOTHING);
  }

  /** What is marked goes, and `lines` stand in its place. @param {Event} ev @param {string[]} lines
   * @param {() => boolean} [first] */
  function change(ev, lines, first) {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const send = press && changeAcross(canvas, press, lines, first);
    if (!send) return;
    end();
    send();
  }

  /** @param {KeyboardEvent} ev */
  function key(ev) {
    if (MODIFIERS.has(ev.key) || !draw() || !press) return;
    rest();
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const { box } = press;
      end();
      box.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      return;
    }
    const what = does(ev, mac);
    if (typeof what !== 'string') change(ev, what);
    else if (what === 'no') no(ev);
    else if (what === 'ends') end();
    else if (what) {
      // A browser may send `cut` and `paste` only to a text that takes letters.
      press.box.readOnly = false;
      win.setTimeout(rest);
    }
  }

  /** @param {ClipboardEvent} ev */
  function copy(ev) {
    if (!draw() || !press || !ev.clipboardData) return;
    ev.preventDefault();
    putWords(ev, press.ranges);
    const out = leftOut(canvas, press.ranges, press.box);
    if (out) sayKey(canvas, ...LEFT_OUT[out]);
  }
  /** @param {ClipboardEvent} ev */
  function cut(ev) { if (draw()) change(ev, [''], () => putWords(ev, press?.ranges ?? [])); }
  /** @param {ClipboardEvent} ev */
  function paste(ev) {
    const lines = draw() && pastedLines(pasteWords(ev));
    if (lines) change(ev, lines); else if (press?.copy) no(ev);
  }

  /** From when the editor owns the marking, not from when the button is up: a button let go outside a frame may never
   * be heard. */
  function hold() {
    if (!press) return;
    const { box } = press, { signal } = holds = new win.AbortController(), hear = { signal, capture: true };
    win.addEventListener('pointerdown', (/** @type {PointerEvent} */ ev) => {
      // The browser's own menu has Copy, over what is marked in the box.
      if ((ev.button === 2 || ev.ctrlKey) && ev.composedPath()[0] === box) return;
      end();
    }, hear);
    win.addEventListener('keydown', key, hear);
    win.addEventListener('copy', copy, hear);
    win.addEventListener('cut', cut, hear);
    win.addEventListener('paste', paste, hear);
    box.addEventListener('beforeinput', no, hear);
    // The window is left, and the marking stands.
    box.addEventListener('blur', () => { if (canvas.ownerDocument.hasFocus?.() !== false) end(); }, hear);
    // The page is drawn again, or the box has another width, before the browser paints.
    const again = new win.MutationObserver(draw), attributeFilter = ['title', 'data-asks'];
    again.observe(canvas, { childList: true, subtree: true, attributeFilter });
    const sized = win.ResizeObserver && new win.ResizeObserver(draw);
    sized?.observe(box);
    signal.addEventListener('abort', () => { again.disconnect(); sized?.disconnect(); });
  }

  /** Marks from the press to where the pointer is, also when it is the page that moved under it. */
  function follow() {
    if (!press?.point) return;
    const { box, point: [x, y], at = 0 } = press;
    if (!box.isConnected) { end(); return; }
    if (!press.left) {
      // The browser ends a letter that is being composed, and marks in the box until then.
      if (box.hasAttribute(COMPOSING) || !box.value) return;
      const { top, bottom } = box.getBoundingClientRect();
      if (y >= top && y <= bottom) return;
    }
    const parts = column(canvas, box, press.copy ?? box), to = nearest(parts, y);
    if (to.own) {
      giveBack();
      if (!press.left) return;
      // Chrome and Safari end their own drag once the pointer was held, so the letters in the box are marked here.
      const back = letterInBox(box, x, y) ?? at;
      box.setSelectionRange(Math.min(at, back), Math.max(at, back), back < at ? 'backward' : 'forward');
      return;
    }
    if (!press.copy) {
      press.copy = standIn(box);
      press.left = true;
      press.words = box.value;
      hold();
      box.style.opacity = '0';
      // The pointer is the text's until the button is up, also outside the window.
      try { box.setPointerCapture(press.id); } catch { /* the browser's own drag has it */ }
    }
    press.far = [to.id];
    press.to = { at: letterAt(to.host, x, y), words: to.host.textContent ?? '' };
    if (draw()) press.seen = seenIn(box, press.far, press.down);
  }

  /** @param {PointerEvent} ev */
  function move(ev) {
    if (!press || ev.pointerId !== press.id) return;
    // The button came up where the page didn't hear of it: the marking stands as it was.
    if (!ev.buttons) { up(ev); return; }
    if (press.at === undefined) {
      const { selectionStart: from, selectionEnd: to } = press.box;
      // The first move comes before the browser marks anything: the caret is where the button went down. If letters are
      // marked, it went down on them, and the browser carries them away.
      if (from !== to) { end(); return; }
      press.at = from;
    }
    press.point = [ev.clientX, ev.clientY];
    follow();
  }

  /** @param {PointerEvent} ev */
  function up(ev) {
    if (!press || ev.pointerId !== press.id) return;
    drag?.abort();
    if (press.copy) rest(); else press = null;
  }

  canvas.addEventListener('pointerdown', (ev) => {
    const box = /** @type {HTMLTextAreaElement} */ (ev.target);
    if (!box.matches(BOX) || ev.pointerType !== 'mouse' || ev.isPrimary === false || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey || !canMark(canvas)) return;
    end();
    press = { box, id: ev.pointerId, words: box.value, far: [], down: true, ranges: [], told: 0, seen: { ids: '' } };
    const hear = { signal: (drag = new win.AbortController()).signal, capture: true };
    win.addEventListener('pointermove', move, hear);
    win.addEventListener('scroll', follow, hear);
    win.addEventListener('pointerup', up, hear);
    win.addEventListener('pointercancel', end, hear);
    // A double click marks whole words, and its drag is the browser's own.
    box.addEventListener('mousedown', ({ detail }) => { if (detail > 1) end(); }, hear);
  });
}
