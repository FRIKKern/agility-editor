// The bar reserves room for messages even when there are none.
// - The first in ORDER that speaks is shown; of answers, the newest.
// - A part with focus is never covered.
// - What stands is shown together, when nothing goes before it.
// - What is covered is `hidden`, and comes back.
// - One live region reads each message once, also one that is covered. The parts are not live.
import { followHands } from '../canvas/hands.js';
import { fitPart, forTouch, write } from './said-fit.js';
import { keepInSight } from './said-in-sight.js';
import { choose } from './said-order.js';
import { VISUALLY_HIDDEN } from './visually-hidden.js';

export { ORDER } from './said-order.js';
/** @typedef {import('./said-order.js').Kind} Kind */
/** @typedef {import('./said-fit.js').Fewer} Fewer */

/** The first of `nodes` has the words. `at`: when they came. `given`: what sayIn wrote, `last`: what stands there.
 * @typedef {{ box: HTMLElement, nodes: HTMLElement[], kind: () => Kind, speaks: () => boolean, fits: boolean,
 *   empty?: () => void, until?: () => number, beside?: boolean, fewer?: Fewer, given?: string, last?: string,
 *   at: number, spoken?: HTMLElement }} Part */
/** @typedef {{ parts: Part[], aloud: HTMLElement, queue: HTMLElement[], tall: number, stood?: boolean, turn: number,
 *   width: number, timers: Set<ReturnType<typeof setTimeout>>, again?: ReturnType<typeof setTimeout>,
 *   hangs?: boolean, frame?: number, stop?: () => void, sight?: ReturnType<typeof keepInSight> }} Place */
/** @type {WeakMap<HTMLElement, Place>} */
const places = new WeakMap();
/** Each bar's line; a page may put it elsewhere (standalone-header.js). @type {WeakMap<Element, HTMLElement>} */
const lines = new WeakMap();

const LINE_SLOT = '[data-slot="agility-said-line"]', BAR = '[data-slot="agility-bar"]';
// Two lines where text is so large that one holds only a few words, as on a phone at 200 %.
const HEIGHT = 'clamp(1.25rem,(20rem - 100vw)*999,2.5rem)';
const HOLD = `flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:${HEIGHT}`;
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);'
  + 'overflow-wrap:anywhere'; // a long link among the words breaks where the window ends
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
  place.sight = keepInSight(line);
  place.stop = () => {
    leave();
    place.sight?.stop();
    words?.disconnect();
    sized?.disconnect();
    if (place.frame !== undefined) win.cancelAnimationFrame?.(place.frame);
    for (const timer of place.timers) clearTimeout(timer);
    place.timers.clear();
    place.queue.length = 0;
    place.aloud.replaceChildren?.();
    place.frame = place.stop = place.sight = undefined;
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
  return timer;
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
  if (!place.stop) return;
  const one = aloud.ownerDocument.createElement('p');
  one.textContent = words;
  if (queue.push(one) === 1) later(place, () => {
    const said = queue.splice(0).filter(node => node.textContent);
    if (!said.length) return;
    aloud.replaceChildren?.(...said);
    later(place, () => { for (const node of said) node.remove(); }, STAY);
  }, GATHER);
  return one;
}

/** @param {HTMLElement} line @param {boolean} [refit] */
function settle(line, refit) {
  const again = places.get(line)?.sight?.lower();
  arrange(line, refit);
  again?.();
}

/** @param {HTMLElement} line @param {boolean} [refit] */
function arrange(line, refit = false) {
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
    if (part.spoken) {
      part.spoken.textContent = '';
      part.spoken.remove();
      part.spoken = undefined;
    }
    if (words && !node.hasAttribute('data-quiet') && !node.hasAttribute('aria-hidden')) {
      const spoken = readOut(place, forTouch(node.ownerDocument, words, part.fewer) || words);
      if (part.fewer?.current) part.spoken = spoken;
    }
  }
  const root = /** @type {Document} */ (line.getRootNode?.() ?? line.ownerDocument), focus = root.activeElement;
  const { first, top, stands, shown, kinds } = choose(parts, focus);
  // What waited comes forward when its time is there, also if nobody does anything.
  if (place.again) {
    clearTimeout(place.again);
    place.timers.delete(place.again);
  }
  const waits = parts.map(({ until }) => until?.() ?? 0).filter(Boolean);
  if (waits.length && place.stop) place.again = later(place, () => settle(line), Math.min(...waits));
  const hold = /** @type {HTMLElement} */ (line.parentElement), bar = /** @type {HTMLElement} */ (hold.parentElement);
  // What stands keeps its room while others speak, unless it hung (said-hang.js).
  if (place.stood) place.tall = hold.matches('[data-hang]:not([data-own])') ? 0 : hold.offsetHeight;
  if (!stands) place.tall = 0;
  place.stood = top === 'stands';
  const kept = !place.stood && place.tall > 0;
  hold.style.minHeight = kept ? `max(${HEIGHT}, min(${place.tall}px, 50dvh))` : HEIGHT;
  // In a page's own row two never have room: they hang under it (said-hang.js), and are fitted to the room there.
  const row = !hold.closest(BAR), hangs = row && shown.size > 1, anew = refit || hangs !== !!place.hangs;
  place.hangs = hangs;
  for (const part of parts) {
    const hide = !shown.has(part), turned = part.box.hidden !== hide;
    part.box.dataset.kind = kinds.get(part);
    if (turned) {
      part.box.hidden = hide;
      part.box.style.cssText = hide ? 'display:none' : SHOWN;
    }
    if (!hide && part.fits && (turned || anew || fresh.has(part))) fitPart(part, hold, row, hangs);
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

/** Puts `nodes` in the place, to be shown when nothing goes before them. The first of them has the words. It may be
 * written to by anyone; `fits`: in little room, its short form stands for it. `speaks`: whether there is something to
 * show, where that is more than words. `empty`: takes away what belongs to a page that is replaced. `until`: in how
 * many ms its kind changes by itself, or 0. `beside`: an answer that stands beside lost words, and never waits.
 * @param {Element | null} editor @param {HTMLElement[]} nodes @param {Kind | (() => Kind)} kind
 * @param {{ fits?: boolean, speaks?: () => boolean, empty?: () => void, until?: () => number, beside?: boolean }} [how]
 * @returns {boolean} whether there is a place */
export function putSaid(editor, nodes, kind, { fits = false, speaks, ...how } = {}) {
  const line = saidPlace(editor), [node] = nodes;
  if (!line) return false;
  const box = line.ownerDocument.createElement('div');
  box.append(...nodes);
  box.hidden = true;
  box.toggleAttribute('data-fits', fits || kind === 'check'); // one line (writing-page.css)
  box.toggleAttribute('data-hint', kind === 'check'); // nobody asked for it (said-hang.js)
  box.style.cssText = 'display:none';
  if (node.hasAttribute('role')) node.setAttribute('aria-live', 'off');
  places.get(line)?.parts.push({ ...how, box, nodes, fits, at: 0, last: '', kind: typeof kind === 'function' ? kind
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
