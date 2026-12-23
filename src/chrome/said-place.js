// The one place where the page says something: how saving went, what the author just did, and what else there is to
// know. It is the last thing in the bar: beside the buttons where there is room, else on a line of its own under them.
// It keeps its height when nothing is said, so nothing moves when it speaks.
// - The first in ORDER that has something to say is shown; of answers to what the author did, the newest.
// - What is in use is never covered: a part with focus in it stays.
// - What stands until something is done is shown together, when nothing goes before it.
// - What is covered is `hidden`, buttons and all, and comes back.
// - One live region reads each message once, also one that is covered. The parts themselves are not live.
import { followHands } from '../canvas/hands.js';
import { later, readOut } from './said-aloud.js';
import { fitWords, forTouch, shortOf, write } from './said-fit.js';
import { layRow } from './said-row.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** What went wrong, as a save that failed; what is wrong in a closed form; the answer to what the author just did
 * (moves, choices, Undo, Reset, Retry save); what stands, such as what must be fixed or that Undo starts over;
 * "Saving…"; whether the page is checked.
 * @typedef {'error' | 'fault' | 'answer' | 'stands' | 'saving' | 'check'} Kind */
/** @typedef {import('./said-fit.js').Fewer} Fewer */
/** @type {Kind[]} */
export const ORDER = ['error', 'fault', 'answer', 'stands', 'saving', 'check'];

/** The first of `nodes` has the words. `at`: when they came. `given`: what sayIn wrote, `last`: what stands there.
 * @typedef {{ box: HTMLElement, nodes: HTMLElement[], kind: () => Kind, speaks: () => boolean, fits: boolean,
 *   yields?: boolean, empty?: () => void, fewer?: Fewer, given?: string, last?: string, at: number }} Part */
/** @typedef {{ parts: Part[], aloud: HTMLElement, queue: string[], tall: number, stood?: boolean, turn: number,
 *   width: number, timers: Set<ReturnType<typeof setTimeout>>, frame?: number, stop?: () => void }} Place */
/** @type {WeakMap<HTMLElement, Place>} */
const places = new WeakMap();

const LINE_SLOT = '[data-slot="agility-said-line"]';
// Two lines where text is so large that one holds only a few words, as on a phone at 200 %.
const HEIGHT = 'clamp(1.25rem,(20rem - 100vw)*999,2.5rem)';
const HOLD = `flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:${HEIGHT}`;
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);';
const SHOWN = 'display:flex;flex-wrap:wrap;align-items:center;gap:0.25rem 0.75rem;min-width:0';

/** Where words go in `editor`, made the first time; null for an editor without a bar.
 * @param {Element | null} editor @returns {HTMLElement | null} */
export function saidPlace(editor) {
  const bar = /** @type {HTMLElement | null} */ (editor?.querySelector?.('[data-slot="agility-bar"]') ?? null);
  if (!bar) return null;
  const found = /** @type {HTMLElement | null} */ (bar.querySelector(LINE_SLOT));
  if (found) {
    look(bar, found);
    return found;
  }
  const doc = bar.ownerDocument;
  const [hold, line, aloud] = ['', '-line', '-aloud'].map((name) => {
    const made = doc.createElement('div');
    made.dataset.slot = `agility-said${name}`;
    return made;
  });
  hold.style.cssText = HOLD;
  line.style.cssText = LINE;
  aloud.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
  aloud.setAttribute('role', 'status');
  hold.append(line, aloud);
  bar.append(hold);
  // The buttons stay together when the place needs a row of its own.
  bar.style.justifyContent = 'flex-start';
  places.set(line, { parts: [], aloud, queue: [], tall: 0, turn: 0, width: 0, timers: new Set() });
  // Once focus has left a part, it may be covered. While it goes from one button to the next it is nowhere.
  line.addEventListener('focusout', () => {
    const place = places.get(line);
    if (place?.stop) later(place, () => settle(line), 0);
  });
  look(bar, line);
  return line;
}

/** Follows what is written in the place, and how wide it is: another width has other room.
 * @param {HTMLElement} bar @param {HTMLElement} line */
function look(bar, line) {
  const place = places.get(line), win = bar.ownerDocument.defaultView;
  if (!place || place.stop || !win || !bar.isConnected) return;
  const words = win.MutationObserver && new win.MutationObserver(() => settle(line));
  words?.observe(line, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'data-saving'] });
  const sized = win.ResizeObserver && new win.ResizeObserver(() => {
    if (place.frame === undefined) place.frame = win.requestAnimationFrame?.(() => {
      place.frame = undefined;
      if (bar.clientWidth === place.width) return;
      place.width = bar.clientWidth;
      settle(line, true);
    });
  });
  sized?.observe(bar);
  const leave = followHands(bar.ownerDocument, () => settle(line, true));
  place.stop = () => {
    leave();
    words?.disconnect();
    sized?.disconnect();
    if (place.frame !== undefined) win.cancelAnimationFrame?.(place.frame);
    for (const timer of place.timers) clearTimeout(timer);
    place.timers.clear();
    place.queue.length = 0;
    place.aloud.replaceChildren?.();
    place.frame = place.stop = undefined;
  };
  // What was written while nobody looked.
  settle(line);
}

/** The editor is taken down, and all of this stops. Put back, it starts again when something is said or chosen.
 * @param {Element | null} editor */
export function stopSaid(editor) {
  places.get(/** @type {HTMLElement} */ (editor?.querySelector(LINE_SLOT)))?.stop?.();
}

/** Shows what `node` says at once, for whoever moves focus to it. @param {HTMLElement} node */
export function settleSaid(node) {
  const line = /** @type {HTMLElement | null | undefined} */ (node.closest?.(LINE_SLOT));
  if (line) settle(line);
}

/** @param {HTMLElement} line @param {boolean} [refit] */
function settle(line, refit = false) {
  const place = places.get(line);
  if (!place) return;
  const { parts } = place, fresh = new Set();
  for (const part of parts) {
    const [node] = part.nodes, words = node.textContent ?? '';
    if (words === part.last) continue;
    // Words that somebody else wrote have the short form they were written with.
    if (part.given !== words) {
      part.fewer = part.given = undefined;
      node.removeAttribute('data-said');
    }
    part.last = words;
    part.at = ++place.turn;
    fresh.add(part);
    if (words && !node.hasAttribute('data-quiet') && !node.hasAttribute('aria-hidden')) {
      readOut(place, forTouch(node.ownerDocument, words, part.fewer) || words);
    }
  }
  const root = /** @type {Document} */ (line.getRootNode?.() ?? line.ownerDocument), focus = root.activeElement;
  const kinds = new Map(parts.map((part) => [part, part.kind()])), rank = (/** @type {Part} */ part) =>
    ORDER.indexOf(/** @type {Kind} */ (kinds.get(part)));
  const speaking = parts.filter((part) => part.speaks());
  // What yields has something else to show for it, and lets every newer message go before it.
  const last = (/** @type {Part} */ part) => Number(!!part.yields && speaking.some(({ at }) => at > part.at));
  const now = speaking.sort((a, b) => last(a) - last(b) || rank(a) - rank(b) || b.at - a.at);
  const first = now[0], top = first && kinds.get(first);
  // What an answer offers, as Undo reset, may be the way out of the error.
  const offers = (/** @type {Part} */ { nodes }) => nodes.some(({ localName, hidden }) => localName === 'ui-button'
    && !hidden);
  const shown = new Set(parts.filter((part) => part === first || (focus && part.box.contains(focus))
    || (now.includes(part) && ((top === 'stands' && kinds.get(part) === 'stands')
      || (top === 'error' && kinds.get(part) === 'answer' && offers(part))))));
  const hold = /** @type {HTMLElement} */ (line.parentElement), bar = /** @type {HTMLElement} */ (hold.parentElement);
  const stands = now.some((part) => kinds.get(part) === 'stands');
  // What stands keeps the room it was seen in while something else speaks, so the page stays still.
  // A button with a row of its own under the words is not a part of that room (said-row.js).
  if (place.stood) place.tall = (hold.style.display ? line : hold).offsetHeight;
  if (!stands) place.tall = 0;
  place.stood = top === 'stands';
  const kept = !place.stood && place.tall > 0;
  hold.style.minHeight = kept ? `max(${HEIGHT}, min(${place.tall}px, 50dvh))` : HEIGHT;
  for (const part of parts) {
    const hide = !shown.has(part), turned = part.box.hidden !== hide;
    if (turned) {
      part.box.hidden = hide;
      part.box.style.cssText = hide ? 'display:none' : SHOWN;
    }
    if (part.fits && (turned || refit || fresh.has(part))) fit(part, hold);
  }
  layRow(hold);
  if (kept && first?.fits) return;
  // What is never shortened, or stands together, can need more room than the buttons beside it: a row of its own.
  hold.style.flexBasis = '20rem';
  if (!first || (first.fits && shown.size === 1)) return;
  const beside = Math.max(0, ...[...bar.children ?? []].map((node) => node === hold ? 0
    : /** @type {HTMLElement} */ (node).offsetHeight));
  if (line.offsetHeight > beside) hold.style.flexBasis = '100%';
}

/** Where the part isn't drawn there is no room to fit, but its words still follow the hands: a text may point at
 * them. @param {Part} part @param {HTMLElement} hold */
function fit(part, hold) {
  const { nodes: [node], fewer, given, last } = part;
  if (!last) return;
  if (!(node.offsetHeight > 0)) {
    const full = given ?? last, words = forTouch(node.ownerDocument, full, fewer) || full;
    if (words !== last) write(node, words);
    part.last = words;
    return;
  }
  const free = parseFloat(hold.ownerDocument.defaultView?.getComputedStyle(hold).minHeight ?? '') || 0;
  fitWords(node, given ?? last, fewer ?? { short: shortOf(last) }, free);
  part.last = node.textContent ?? '';
}

/** Puts `nodes` in the place, to be shown when nothing goes before them. The first of them has the words. It may be
 * written to by anyone; `fits`: in little room, its short form stands for it. `speaks`: whether there is something to
 * show, where that is more than words. `empty`: takes away what belongs to a page that is replaced.
 * @param {Element | null} editor @param {HTMLElement[]} nodes @param {Kind | (() => Kind)} kind
 * @param {{ fits?: boolean, yields?: boolean, speaks?: () => boolean, empty?: () => void }} [how]
 * @returns {boolean} whether there is a place */
export function putSaid(editor, nodes, kind, { fits = false, yields, speaks, empty } = {}) {
  const line = saidPlace(editor), [node] = nodes;
  if (!line) return false;
  const box = line.ownerDocument.createElement('div');
  box.append(...nodes);
  box.hidden = true;
  box.style.cssText = 'display:none';
  if (node.hasAttribute('role')) node.setAttribute('aria-live', 'off');
  places.get(line)?.parts.push({ box, nodes, fits, yields, empty, at: 0, last: '',
    kind: typeof kind === 'function' ? kind : () => kind, speaks: speaks ?? (() => !!node.textContent) });
  line.append(box);
  settle(line);
  return true;
}

/** Says `text` in `node`, which stands in the place, also when it says that already. Outside a place it only writes it.
 * @param {HTMLElement} node @param {string} text @param {Fewer} [fewer] */
export function sayIn(node, text, fewer = {}) {
  const line = /** @type {HTMLElement | null} */ (node.closest?.(LINE_SLOT) ?? null);
  const part = line && places.get(line)?.parts.find(({ nodes }) => nodes[0] === node);
  write(node, part ? text : forTouch(node.ownerDocument, text, fewer) || text);
  if (!part) return;
  Object.assign(part, { fewer, given: text, last: text && undefined });
  settle(/** @type {HTMLElement} */ (line));
}

/** Another page has been put in: what was said of the one before goes. @param {Element | null} editor */
export function emptySaid(editor) {
  const line = saidPlace(editor);
  if (!line) return;
  for (const { empty } of places.get(line)?.parts ?? []) empty?.();
  settle(line);
}
