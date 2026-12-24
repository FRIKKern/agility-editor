// The author clicked in a text and typed while an app was deciding (one-click.js), and has gone on to something outside
// the page, or is composing a letter in another text. The letters are stored in the text they were typed for, and it
// closes again. The focus is never touched. Letters that can't be stored are told of.
import { placeKept } from '../canvas/caret-at.js';
import { COMPOSING } from '../canvas/composing.js';
import { placeNow } from '../canvas/late-letters.js';
import { canFocusCanvas, selectionFocusTarget } from '../canvas/grid.js';
import { textField } from '../canvas/text-host.js';
import { starterWords } from '../core/starter-words.js';
import { sayLost, sayWords } from './key-note.js';
import { CLOSED, GONE, notWritten, NOT_NOW, NOT_YET, together, writtenLast } from './one-click-said.js';
import { wordsIn } from './others-words.js';

/** @typedef {import('./one-click.js').Press} Press */
/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */
/** @typedef {ReturnType<typeof import('./canvas-writing.js').canvasWriter>} Open */

export const TEXT = '[data-slot="agility-text"]';

/** Whether a click can write in `block`. An old paragraph with its words in `content` opens without them, so a single
 * click doesn't. @param {import('../model/types.js').Block | undefined} block */
export function takesWords(block) {
  const field = textField(block);
  return field === 'heading' || field === 'quote'
    || (field === 'text' && !(block?.text == null && block?.content != null));
}

/** The page is as the app wants it now, so every click in a text that was open has its place in a block, or in a text
 * that is open still, as after a no. @param {Press[]} waiting */
export function settle(waiting) {
  for (const press of waiting) {
    if (!press.box) continue;
    const now = placeNow(press.box, press.at ?? 0, press.words ?? '');
    const id = now.box?.closest('[data-block-id]')?.getAttribute('data-block-id') ?? now.id;
    // Closed by a step of the page, it leaves no word of where it went. A new paragraph had only that place.
    Object.assign(press, { box: now.box, id: id ?? (press.draft || 'id' in now ? '' : press.id),
      words: now.words, at: press.at === undefined || !(id || now.box) ? undefined : now.at });
  }
}

/** Clicks that wait in the text of `press` too were aimed at `words`, as they were before its letters took the place of
 * those between `from` and `to`. @param {Press[]} waiting @param {Press} press @param {string} words
 * @param {number} from @param {number} to @param {boolean} lines */
export function moveOn(waiting, { id, box, letters }, words, from, to, lines) {
  for (const later of waiting) {
    // A new paragraph stands in the block above it, whose own words are others.
    const same = later.box === box || (!later.box && !(box && 'draft' in box.dataset));
    if (later.id !== id || !same) continue;
    const at = later.at = placeKept(later.words, later.at, words, lines);
    if (at === undefined) continue;
    if (at >= from) later.at = Math.max(at, to) + from + letters.length - to;
    later.words = words.slice(0, from) + letters + words.slice(to);
  }
}

/** Whether `press` must wait: for the app or a save, or, when the author is elsewhere, until a letter that is being
 * composed in its text is done. @param {HTMLElement} canvas @param {Controller} ctrl @param {Press} press */
export const mustWait = (canvas, ctrl, { id, box }) => ctrl.busy() || (!canFocusCanvas(canvas) && (!!ctrl.writing
  || !!box?.hasAttribute(COMPOSING)
  || !!selectionFocusTarget(canvas, id, null)?.querySelector(`${TEXT}[${COMPOSING}]`)));

/** What the author must be told. It is said once no click waits: before that, the next text would take it away.
 * @param {HTMLElement} canvas */
export function toTell(canvas) {
  /** @type {import('./one-click-said.js').Said[]} */ let all = [];
  let yet = '';
  return {
    /** @param {import('./one-click-said.js').Said} said */
    add(said) { all.push(said); },
    /** An app that says no is asked again, and that can go on. The letters that wait stand nowhere meanwhile, so they
     * are told of to somebody who has left. @param {Press[]} waiting */
    waits(waiting) {
      if (canFocusCanvas(canvas) || !canvas.querySelector(`${TEXT}:not([data-asks])`)) return;
      const said = together([...all, ...waiting.filter(({ letters }) => letters)
        .map(({ letters }) => notWritten(letters, NOT_YET))]);
      if (said[0] !== yet) sayWords(canvas, ...said);
      yet = said[0];
    },
    done() {
      if (yet) sayWords(canvas, '');
      const lost = all.filter(([, how]) => how.lost), others = all.filter(([, how]) => !how.lost);
      if (lost.length) sayLost(canvas, ...together(lost));
      if (others.length) sayWords(canvas, ...together(others));
      all = [];
      yet = '';
    },
  };
}

/** Puts the letters of `press` in its text, and finishes it. @param {HTMLElement} canvas @param {Controller} ctrl
 * @param {Open} open @param {Press} press @param {Press[]} waiting the clicks after it
 * @returns {import('./one-click-said.js').Said | null} what the author must be told */
export function putLeft(canvas, ctrl, open, press, waiting) {
  const { id, letters } = press, block = ctrl.rawSection?.blocks.find((each) => each.id === id);
  const node = selectionFocusTarget(canvas, id, null), field = textField(block);
  if (!node || !block) return notWritten(letters, GONE);
  if (!field || !takesWords(block) || block.binding != null || ctrl.isReadOnly()) return notWritten(letters, NOT_NOW);
  // Refused, a text is still open with its words. A new paragraph's stands in the block above it.
  const kept = /** @type {HTMLTextAreaElement | null} */ (press.box ?? node.querySelector(TEXT));
  if (kept && 'draft' in kept.dataset && !press.box) return notWritten(letters, CLOSED);
  const lines = field !== 'heading', words = kept ? kept.value : wordsIn(block, field);
  // A template's words are replaced.
  const all = !kept && starterWords(block).has(words.trim());
  const place = all ? 0 : placeKept(press.words, press.at, words, lines);
  const from = place ?? words.length, to = all ? words.length : from, end = from + letters.length;
  if (kept) {
    press.box = kept;
    const { Event } = /** @type {Window & typeof globalThis} */ (canvas.ownerDocument.defaultView);
    kept.setRangeText(letters, from, to, 'end');
    kept.dispatchEvent(new Event('input', { bubbles: true }));
    // Sent again, as when it is left.
    kept.dispatchEvent(new Event('blur'));
  } else if (!open(node, '', 'edit', false, '', { was: words, from: end, to: end, cuts: [], done: true, left: true,
    text: words.slice(0, from) + letters + words.slice(to) })) return notWritten(letters, NOT_NOW);
  moveOn(waiting, press, words, from, to, lines);
  return place === undefined && words.trim() ? writtenLast(letters) : null;
}
