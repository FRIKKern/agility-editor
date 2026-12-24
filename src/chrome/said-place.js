// The one place where the page says something: how saving went, what the author just did, what else to know.
// It is last in the bar, beside the buttons or under them, and has its height also when nothing is said.
// - The first in ORDER that speaks is shown; of answers, the newest.
// - A part with focus is never covered.
// - What stands is shown together, when nothing goes before it.
// - What is covered is `hidden`, and comes back.
// - One live region reads each message once, also one that is covered. The parts are not live.
import { followHands } from '../canvas/hands.js';
import { fitWords, forTouch, shortOf, write } from './said-fit.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** What went wrong, as a failed save; what is wrong in a closed form; the answer to what the author just did (moves,
 * Undo, Reset); what stands, as what must be fixed or that Undo starts over; "Saving…"; whether the page is checked.
 * @typedef {'error' | 'fault' | 'answer' | 'stands' | 'saving' | 'check'} Kind */
/** @typedef {import('./said-fit.js').Fewer} Fewer */
/** @type {Kind[]} */
export const ORDER = ['error', 'fault', 'answer', 'stands', 'saving', 'check'];

/** The first of `nodes` has the words. `at`: when they came. `given`: what sayIn wrote, `last`: what stands there.
 * @typedef {{ box: HTMLElement, nodes: HTMLElement[], kind: () => Kind, speaks: () => boolean, fits: boolean,
 *   empty?: () => void, fewer?: Fewer, given?: string, last?: string, at: number }} Part */
/** @typedef {{ parts: Part[], aloud: HTMLElement, queue: string[], tall: number, stood?: boolean, turn: number,
 *   width: number, timers: Set<ReturnType<typeof setTimeout>>, frame?: number, stop?: () => void }} Place */
/** @type {WeakMap<HTMLElement, Place>} */
const places = new WeakMap();
/** Each bar's line; a page may put it elsewhere (standalone-header.js). @type {WeakMap<Element, HTMLElement>} */
const lines = new WeakMap();

const LINE_SLOT = '[data-slot="agility-said-line"]', BAR = '[data-slot="agility-bar"]';
// Two lines where text is so large that one holds only a few words, as on a phone at 200 %.
const HEIGHT = 'clamp(1.25rem,(20rem - 100vw)*999,2.5rem)';
const HOLD = `flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:${HEIGHT}`;
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);';
const SHOWN = 'display:flex;flex-wrap:wrap;align-items:center;gap:0.25rem 0.75rem;min-width:0';
/** How long to gather what is said at one time, and how long it stays for a screen reader, in ms. */
const GATHER = 50, STAY = 2000;

/** Where words go in `editor`, made the first time; null without a bar.
 * @param {Element | null} editor @returns {HTMLElement | null} */
export function saidPlace(editor) {
  const bar = /** @type {HTMLElement | null} */ (editor?.querySelector?.(BAR) ?? null);
  if (!bar) return null;
  const found = lines.get(bar);
  if (found) {
    look(bar, found);
    return found;
  }
  const doc = bar.ownerDocument, win = doc.defaultView;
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
  lines.set(bar, line);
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

/** Follows what is written in the place, and how wide it is.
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

/** @param {Place} place @param {() => void} run @param {number} ms */
function later(place, run, ms) {
  const timer = setTimeout(() => {
    place.timers.delete(timer);
    run();
  }, ms);
  place.timers.add(timer);
}

/** The editor is taken down, and this stops. Put back, it starts when something is said.
 * @param {Element | null} editor */
export function stopSaid(editor) {
  places.get(lines.get(editor?.querySelector(BAR)))?.stop?.();
}

/** Shows what `node` says at once. @param {HTMLElement} node */
export function settleSaid(node) {
  const line = /** @type {HTMLElement | null | undefined} */ (node.closest?.(LINE_SLOT));
  if (line) settle(line);
}

/** Reads `words` out, once. New elements are read also when they say the same as before.
 * @param {Place} place @param {string} words */
function readOut(place, words) {
  const { aloud, queue } = place;
  if (!place.stop || queue.push(words) > 1) return;
  later(place, () => {
    const said = queue.splice(0).map((text) => {
      const one = aloud.ownerDocument.createElement('p');
      one.textContent = text;
      return one;
    });
    aloud.replaceChildren?.(...said);
    later(place, () => { for (const one of said) one.remove(); }, STAY);
  }, GATHER);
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
  const now = parts.filter((part) => part.speaks()).sort((a, b) => rank(a) - rank(b) || b.at - a.at);
  const first = now[0], top = first && kinds.get(first);
  // What an answer offers, as Undo reset, may be the way out of the error.
  const offers = (/** @type {Part} */ { nodes }) => nodes.some(({ localName, hidden }) => localName === 'ui-button'
    && !hidden);
  const shown = new Set(parts.filter((part) => part === first || (focus && part.box.contains(focus))
    || (now.includes(part) && ((top === 'stands' && kinds.get(part) === 'stands')
      || (top === 'error' && kinds.get(part) === 'answer' && offers(part))))));
  const hold = /** @type {HTMLElement} */ (line.parentElement), bar = /** @type {HTMLElement} */ (hold.parentElement);
  const stands = now.some((part) => kinds.get(part) === 'stands');
  // What stands keeps its room while others speak, unless it hung (said-hang.js).
  if (place.stood) place.tall = hold.matches('[data-hang]:not([data-own])') ? 0 : hold.offsetHeight;
  if (!stands) place.tall = 0;
  place.stood = top === 'stands';
  const kept = !place.stood && place.tall > 0;
  hold.style.minHeight = kept ? `max(${HEIGHT}, min(${place.tall}px, 50dvh))` : HEIGHT;
  for (const part of parts) {
    const hide = !shown.has(part), turned = part.box.hidden !== hide;
    part.box.dataset.kind = kinds.get(part);
    if (turned) {
      part.box.hidden = hide;
      part.box.style.cssText = hide ? 'display:none' : SHOWN;
    }
    if (!hide && part.fits && (turned || refit || fresh.has(part))) fit(part, hold);
  }
  if (kept && first?.fits) return;
  // What is never shortened, or stands together, can need more room than the buttons beside it. On its own row it
  // leaves them where they are.
  hold.style.flexBasis = '20rem';
  if (!first || (first.fits && shown.size === 1)) return;
  const beside = Math.max(0, ...[...bar.children ?? []].map((node) => node === hold ? 0
    : /** @type {HTMLElement} */ (node).offsetHeight));
  if (line.offsetHeight > beside) hold.style.flexBasis = '100%';
}

/** @param {Part} part @param {HTMLElement} hold */
function fit(part, hold) {
  const { nodes: [node], fewer, given, last } = part;
  hold.removeAttribute('data-hang'); // said-hang.js
  if (!last || !(node.offsetHeight > 0)) return;
  const free = parseFloat(hold.ownerDocument.defaultView?.getComputedStyle(hold).minHeight ?? '') || 0;
  fitWords(node, given ?? last, fewer ?? { short: shortOf(last) }, free);
  part.last = node.textContent ?? '';
}

/** Puts `nodes` in the place, to be shown when nothing goes before them. The first of them has the words. It may be
 * written to by anyone; `fits`: in little room, its short form stands for it. `speaks`: whether there is something to
 * show, where that is more than words. `empty`: takes away what belongs to a page that is replaced.
 * @param {Element | null} editor @param {HTMLElement[]} nodes @param {Kind | (() => Kind)} kind
 * @param {{ fits?: boolean, speaks?: () => boolean, empty?: () => void }} [how] @returns {boolean} whether there is a
 * place */
export function putSaid(editor, nodes, kind, { fits = false, speaks, empty } = {}) {
  const line = saidPlace(editor), [node] = nodes;
  if (!line) return false;
  const box = line.ownerDocument.createElement('div');
  box.append(...nodes);
  box.hidden = true;
  box.toggleAttribute('data-fits', fits || kind === 'check'); // one line (writing-page.css)
  box.style.cssText = 'display:none';
  if (node.hasAttribute('role')) node.setAttribute('aria-live', 'off');
  places.get(line)?.parts.push({ box, nodes, fits, empty, at: 0, last: '', kind: typeof kind === 'function' ? kind
    : () => kind, speaks: speaks ?? (() => !!node.textContent) });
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

/** Another page is put in: what was said of the one before goes. @param {Element | null} editor */
export function emptySaid(editor) {
  const line = saidPlace(editor);
  if (!line) return;
  for (const { empty } of places.get(line)?.parts ?? []) empty?.();
  settle(line);
}
