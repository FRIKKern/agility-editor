// The second kind of box for an open text (decision 0018): a paragraph with bold, italic or links. It has the members a
// textarea has, so the code round it reads either. The runs are the truth, never what the browser makes of the DOM:
// each change is made in the runs, and they are drawn. Only while a letter is being composed is the DOM the browser's;
// its words are read once the letter is done. What keys, pastes and the clipboard do is in formatted-input.js.
import { joinRuns } from '../model/paragraph-runs.js';
import { boxText, marksAt, putRuns, revise } from '../ops/paragraph-edit.js';
import { deepActiveElement } from './canvas-focus.js';
import { alike } from './changed-words.js';
import { drawing, read } from './formatted-draw.js';
import { wordsOf } from './written-steps.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** @typedef {Omit<Run, 'text'>} Marks */
/** `runs`: the words with their marks, with a letter that isn't finished. `typing`: the marks of what is written there
 * next, and `next` those the author has chosen for it. `put`: a change, as one step; `type` is what a browser calls it,
 * and the page hears `input` unless there is none. `enter`: words or runs, as if written there. `settle`:
 * reads a letter that is finished. `renew`: others' words. `range`: these letters in the DOM. `at`: which letter a
 * place in the DOM is.
 * @typedef {ReturnType<typeof wordsOfBox>} Words */
/** @type {WeakMap<Element, Words>} */ const all = new WeakMap();
/** What the box holds beside the words; undefined for a textarea. @param {Element | null | undefined} box */
export const formatted = (box) => box ? all.get(box) : undefined;

/** @param {Document} doc @param {import('./written-steps.js').Steps} steps the first of them is what the box opens on
 * @returns {HTMLTextAreaElement} what the code round it takes for one */
export function formattedBox(doc, steps) {
  const box = doc.createElement('div');
  box.setAttribute('contenteditable', 'true');
  box.setAttribute('role', 'textbox');
  box.setAttribute('aria-multiline', 'true');
  const words = wordsOfBox(box, steps);
  all.set(box, words);
  let placeholder = '';
  const place = (/** @type {number} */ i) => ({ get: () => words.place()[i],
    set: (/** @type {number} */ at) => {
      const [from, to] = words.place();
      words.select(i ? Math.min(from, at) : at, i ? at : Math.max(to, at));
    } });
  return /** @type {any} */ (Object.defineProperties(box, {
    value: { get: () => words.value, set: words.replace },
    selectionStart: place(0), selectionEnd: place(1),
    selectionDirection: { get: () => words.place()[2] ? 'backward' : 'forward' },
    setSelectionRange: { value: (/** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ how) =>
      words.select(from, to, how === 'backward') },
    select: { value: () => words.select(0, words.value.length) },
    setRangeText: { value: words.setRangeText },
    // A browser puts the caret first in it, a textarea's stays where it was. It can do so after it has told of the focus.
    focus: { value: (/** @type {FocusOptions} */ how) => {
      const [from, to, back] = words.place();
      Object.getPrototypeOf(box).focus.call(box, how);
      words.select(from, to, back);
    } },
    placeholder: { get: () => placeholder, set(text) { placeholder = text; words.draw(); } },
    rows: { value: 2, writable: true },
    readOnly: { get: () => box.hasAttribute('aria-readonly'),
      set(on) { if (on) box.setAttribute('aria-readonly', 'true'); else box.removeAttribute('aria-readonly'); } },
  }));
}

/** @param {HTMLElement} box @param {import('./written-steps.js').Steps} steps */
function wordsOfBox(box, steps) {
  const doc = box.ownerDocument, { at, point, paint } = drawing(box), draw = () => paint(runs);
  let { runs, from, to } = steps.now, back = false;
  /** @type {{ at: number, marks: Marks } | null} */ let next = null;
  /** A letter that is being composed, in place of what was selected; `ended`: the browser may still put it in.
   * @type {{ from: number, to: number, marks: Marks, ended: boolean } | null} */ let letter = null;

  /** What is selected, in the DOM while the selection is in it: it can be elsewhere when the author is in the line.
   * @returns {[number, number, boolean]} */
  function place() {
    const root = /** @type {any} */ (box.getRootNode()), sel = root.getSelection?.() ?? doc.getSelection();
    const shadow = root !== doc && sel?.getComposedRanges?.({ shadowRoots: [root] })[0];
    const [a, i, b, j] = shadow
      ? [shadow.startContainer, shadow.startOffset, shadow.endContainer, shadow.endOffset]
      : [sel?.anchorNode, sel?.anchorOffset, sel?.focusNode, sel?.focusOffset];
    if (a && b && box.contains(a) && box.contains(b)) {
      const [one, other] = [at(a, i), at(b, j)];
      back = other < one;
      [from, to] = back ? [other, one] : [one, other];
    }
    return [from, to, back];
  }
  /** @param {number} start @param {number} [end] @param {boolean} [backward] */
  function select(start, end = start, backward = false) {
    const most = value().length;
    to = Math.min(Math.max(0, end), most);
    from = Math.min(Math.max(0, start), to);
    back = backward && from < to;
    if (deepActiveElement(box) !== box) return;
    const [one, other] = [point(from, from < to), point(to)], ends = back ? [...other, ...one] : [...one, ...other];
    const root = /** @type {any} */ (box.getRootNode()), sel = root.getSelection?.() ?? doc.getSelection();
    sel?.setBaseAndExtent(...ends);
  }

  const typing = (start = place()[0], end = place()[1]) =>
    next && next.at === start && start === end ? next.marks : marksAt(runs, start, end);

  /** The runs with the words the browser has put in by itself. @returns {Run[]} */
  function seen() {
    const was = wordsOf(runs), now = read(box);
    if (was === now) return runs;
    if (letter) {
      const { from: start, to: end, marks } = letter, rest = was.length - end;
      if (now.length >= start + rest && now.startsWith(was.slice(0, start)) && now.endsWith(was.slice(end))) {
        return putRuns(runs, start, end, [{ ...marks, text: now.slice(start, now.length - rest) }]);
      }
    }
    return revise(runs, was, now, alike(was, now, place()[1] - now.length + was.length), typing);
  }
  const value = () => letter ? read(box) : wordsOf(runs);

  /** @param {Run[]} now @param {number} start what is selected after it @param {number} end
   * @param {{ kind?: string, was?: number, type?: string, data?: string | null }} [how] `was`: the caret before it */
  function put(now, start, end, { kind, was, type, data = null } = {}) {
    runs = joinRuns(now).filter(({ text }) => text);
    draw();
    select(start, end);
    steps.note({ runs, from, to }, kind, was);
    if (type !== undefined) tell(type, data);
  }
  /** @param {string} inputType @param {string | null} data */
  function tell(inputType, data) {
    const { InputEvent } = /** @type {Window & typeof globalThis} */ (doc.defaultView);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }));
  }
  /** Puts words or runs in place of what is between, and the caret after them. Words get the marks of the place, and so
   * does what is written right after them.
   * @param {string | Run[]} what @param {number} start @param {number} end
   * @param {Parameters<typeof put>[3]} [how] */
  function enter(what, start, end, how) {
    settle();
    const marks = typing(start, end), plain = typeof what === 'string';
    const more = plain ? [{ ...marks, text: boxText(what) }] : what, last = start + wordsOf(more).length;
    const [a, b] = place();
    steps.before(a, b);
    next = plain && what ? { at: last, marks } : null;
    put(putRuns(runs, start, end, more), last, last, { was: a === b ? a : -1, ...how });
  }
  /** What the browser has done by itself is taken over, as a letter that is finished. */
  function settle() {
    if (letter && !letter.ended) return;
    const now = seen(), [a, b] = place(), marks = letter?.marks;
    letter = null;
    if (now === runs) return;
    if (marks) next = { at: b, marks };
    put(now, a, b);
  }

  box.addEventListener('compositionstart', () => {
    settle();
    const [start, end] = place();
    steps.before(start, end);
    letter = { from: start, to: end, marks: typing(start, end), ended: false };
  });
  box.addEventListener('compositionend', () => {
    if (letter) letter.ended = true;
    // Some browsers put the finished letter in after this.
    setTimeout(settle);
  });
  // The caret is where it was, also when the box had no focus when it was put there.
  box.addEventListener('focus', () => select(from, to, back));
  draw();

  return {
    steps, at, place, select, draw, typing, put, enter, settle, tell,
    get runs() { return letter ? seen() : runs; },
    get value() { return value(); },
    get composing() { return !!letter && !letter.ended; },
    set next(/** @type {Marks | null} */ marks) { next = marks && { at: place()[0], marks }; },
    /** The caret has gone: what was chosen for the next letter there is over. */
    moved() { if (next && !letter && (place()[0] !== next.at || place()[1] !== next.at)) next = null; },
    /** @param {string} text as a textarea takes it: the caret goes last, and nobody is told. What stood here a moment
     * ago has the marks it had */
    replace(text) {
      text = boxText(text);
      letter = null;
      const near = steps.recent.map((old) => {
        const was = wordsOf(old), { head, tail } = alike(was, text);
        return { old, was, same: { head, tail }, much: head + tail - was.length };
      }).reduce((best, each) => each.much > best.much ? each : best);
      next = null;
      if (text === wordsOf(runs)) { draw(); return; }
      put(steps.runsOf(text) ?? revise(near.old, near.was, text, near.same, (a, b) => marksAt(near.old, a, b)),
        text.length, text.length);
    },
    /** @param {string} text @param {number} [start] @param {number} [end] @param {string} [mode] */
    setRangeText(text, start = place()[0], end = place()[1], mode = 'preserve') {
      const [a, b] = place(), more = boxText(text).length - (end - start);
      enter(text, start, end, { kind: 'type' });
      const now = (/** @type {number} */ n) => n <= start ? n : n >= end ? n + more : start;
      if (mode !== 'end') select(now(a), now(b));
    },
    /** @param {Run[]} now @param {number} start @param {number} end */
    renew(now, start, end) {
      next = letter = null;
      runs = joinRuns(now);
      draw();
      select(start, end);
      steps.renew({ runs, from, to });
    },
    /** @param {'undo' | 'redo'} side @returns {boolean} whether there was a step */
    step(side) {
      settle();
      const state = steps.step(side);
      if (!state) return false;
      next = null;
      ({ runs } = state);
      draw();
      select(state.from, state.to);
      tell(side === 'undo' ? 'historyUndo' : 'historyRedo', null);
      return true;
    },
    /** @param {number} start @param {number} end */
    range(start, end) {
      const range = doc.createRange();
      range.setStart(...point(start, start < end));
      range.setEnd(...point(end));
      return range;
    },
  };
}
