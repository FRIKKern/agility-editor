// A step that the host answers takes a while. The author writes on in the box meanwhile (docs/TEXT-OWNER.md, rules 1
// and 2): Enter ends a paragraph there, and what comes after waits in the same box. When the answer is here, the next
// paragraph becomes a step, and the rest goes on in a box of its own. Nothing else is kept: no keys and no steps.
import { COMPOSING } from './composing.js';

/** What was in a box, to go on in another one. `ends`: where paragraphs end, each at a line break. `done`: the author
 * has left it, and it is to be finished.
 * @typedef {{ value: string, start: number, end: number, ends: number[], done: { refocus: boolean } | null,
 *   focus?: boolean }} Kept `focus`: left out, the box takes the caret when its block has it */

/** Where paragraphs end in the box, kept in step with what is written. A line break of another kind (Shift+Enter, a
 * paste) is part of its paragraph. @param {HTMLTextAreaElement} box @param {number[]} [from]
 * @param {boolean} [title] the first one is the article's title, and Enter there leads into the text below */
export function paragraphEnds(box, from = [], title = false) {
  let list = [...from], last = box.value;
  /** Moves the ends with what has been written since. */
  const follow = () => {
    const now = box.value, grown = now.length - last.length, most = Math.min(now.length, last.length);
    let same = 0, after = 0;
    while (same < most && now[same] === last[same]) same++;
    while (after < most - same && now.at(-1 - after) === last.at(-1 - after)) after++;
    if (now !== last) list = list.filter((end) => end < same || end >= last.length - after)
      .map((end) => end < same ? end : end + grown);
    last = now;
  };
  box.addEventListener('input', follow);
  const set = (/** @type {string} */ value, /** @type {number} */ caret) => {
    last = box.value = value;
    box.setSelectionRange(caret, caret);
  };
  return {
    get list() { follow(); return list; },
    /** Ends a paragraph, at the caret when nothing is said. One without words is no paragraph. */
    add(at = box.selectionStart, to = Math.max(at, box.selectionEnd)) {
      follow();
      if (!last.slice((list.findLast((end) => end < at) ?? -1) + 1, at).trim()) return;
      // The next paragraph is there already, without words.
      const blank = !last.slice(at, list.find((end) => end > at)).trim();
      if (at === to && list.includes(at) && (blank || (title && at === list[0]))) return set(last, at + 1);
      const gone = to - at;
      list = [...list.filter((end) => end < at), at, ...list.filter((end) => end >= to).map((end) => end + 1 - gone)];
      set(`${last.slice(0, at)}\n${last.slice(to)}`, at + 1);
    },
    reset(/** @type {string} */ value, /** @type {number} */ caret) { list = []; set(value, caret); },
    /** Leaves out paragraphs without words at the front, and says whether one has been ended. */
    skipBlank() {
      follow();
      while (list.length && !last.slice(0, list[0]).trim()) {
        const [first] = list, caret = Math.max(0, box.selectionStart - first - 1);
        list = list.slice(1).map((end) => end - first - 1);
        set(last.slice(first + 1), caret);
      }
      return list.length > 0;
    },
    /** Puts what was written in another box before or after what stands here.
     * @param {Kept} kept @param {boolean} after */
    join(kept, after) {
      follow();
      const by = after ? last.length : 0, grown = kept.value.length;
      const others = kept.ends.map((end) => end + by);
      list = after ? [...list, ...others] : [...others, ...list.map((end) => end + grown)];
      set(after ? last + kept.value : kept.value + last, kept.start + by);
      box.setSelectionRange(kept.start + by, kept.end + by);
    },
    head: () => last.slice(0, list[0]),
    next: () => last.slice(list[0] + 1, list[1]),
    /** What comes after the first paragraph. @param {Kept} kept @returns {Kept} */
    rest(kept) {
      const from = list[0] + 1, moved = (/** @type {number} */ at) => Math.max(0, at - from);
      return { ...kept, value: last.slice(from), start: moved(kept.start), end: moved(kept.end),
        ends: list.slice(1).map((end) => end - from) };
    },
  };
}

/** What a key does in a box that waits: 'end' a paragraph, or 'leave' the box. The browser has the others, and a line
 * break in the same words too, as in a quote.
 * @param {KeyboardEvent} ev @param {import('./text-box.js').TextEdit} edit */
export function waitingKey(ev, { multiline, paragraph, title }) {
  const enter = ev.key === 'Enter' && !ev.altKey;
  const leaves = ev.key === 'Escape' || (enter && (ev.metaKey || ev.ctrlKey));
  if (!leaves && (!enter || ev.shiftKey || (multiline && !paragraph))) return '';
  ev.preventDefault();
  ev.stopPropagation();
  return ev.repeat ? '' : leaves || !(paragraph || title) ? 'leave' : 'end';
}

/** `take` is called before an answer changes the canvas: what it returns puts the box back afterwards. `join` gives an
 * open box what was written in another one, before or after its own words.
 * @typedef {{ take: () => (() => void) | null, join: (kept: Kept, after: boolean) => void }} OpenText */
/** @type {WeakMap<Element, OpenText>} */ export const openTexts = new WeakMap();

/** Lets an answer change the canvas, and keeps every box the author writes in. An answer waits for a letter that is
 * being composed. @param {HTMLElement} canvas @param {() => void} answer */
export function keepTexts(canvas, answer) {
  const composing = canvas.querySelector(`[${COMPOSING}]`);
  if (composing) {
    const later = () => { setTimeout(() => keepTexts(canvas, answer)); };
    composing.addEventListener('compositionend', later, { once: true });
    return;
  }
  const back = [...canvas.querySelectorAll('[data-slot="agility-text"]')].map((box) => openTexts.get(box)?.take());
  try { answer(); } finally { for (const put of back) put?.(); }
}
