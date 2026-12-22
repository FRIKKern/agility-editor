// The one place where the page says something: how saving went, what the author just did, and what else there is to
// know. It is the last thing in the bar: beside the buttons where there is room, else on a line of its own under them.
// It has its height also when nothing is said, so nothing moves when it speaks. Scrolled past, it stands at the top of
// the window, with the page under it. One thing is shown at a time: the first in ORDER that has something to say. What
// it covers comes back when it is done. A screen reader hears each of them.
import { VISUALLY_HIDDEN } from './visually-hidden.js';

/** What went wrong; moves and choices; the page as a whole, such as that Undo starts over; "Saving…" and "Saved.";
 * whether the page is checked. @typedef {'error' | 'note' | 'page' | 'saving' | 'check'} Kind */
/** @type {Kind[]} */
export const ORDER = ['error', 'note', 'page', 'saving', 'check'];

/** `kind` may change with the words. `refit` writes the words again for another width. `fits`: for words somebody else
 * writes, so they are fitted when they change.
 * @typedef {{ box: HTMLElement, nodes: HTMLElement[], kind: () => Kind, refit?: () => void, fits: boolean,
 *   last?: string | null }} Part */
/** @type {WeakMap<HTMLElement, Part[]>} */
const parts = new WeakMap();

// Two lines where text is so large that one holds only a few words, as on a phone at 200 %.
const HEIGHT = 'clamp(1.25rem,(20rem - 100vw)*999,2.5rem)';
const HOLD = `flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:${HEIGHT}`;
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);';
const TOP = 'position:fixed;top:0;z-index:3;padding-block:var(--said,0);background:var(--ui-background);';
const SHOWN = 'display:flex;flex-wrap:wrap;align-items:center;gap:0.25rem 0.75rem;min-width:0';

/** Keeps the line in view when its place in the bar has scrolled out at the top, and keeps the room it takes there
 * free for a block that is scrolled to. @param {HTMLElement} hold @param {HTMLElement} line */
function follow(hold, line) {
  const { documentElement: root, defaultView: win } = hold.ownerDocument;
  if (!win?.IntersectionObserver) return;
  // Always, since the page has scrolled by the time the line is known to stand there.
  root.style.scrollPaddingTop = `calc(${HEIGHT} + 12px)`;
  let away = false;
  new win.IntersectionObserver((seen) => {
    const { width, top, height } = seen[seen.length - 1].boundingClientRect, was = away;
    away = width > 0 && top < 0;
    if (away === was) return;
    // The place keeps its height, so the page doesn't jump as the line leaves it.
    hold.style.height = away ? `${height}px` : '';
    line.style.cssText = LINE + (away ? `${TOP}width:${hold.clientWidth}px` : '');
    // The canvas comes after the bar in the page, and would be drawn over it.
    if (hold.parentElement) hold.parentElement.style.zIndex = away ? '3' : '';
  // The window's top is the only edge that counts: a jump from below the window to above it is seen too.
  }, { rootMargin: '0px 0px 1000000px', threshold: [0, 0.5, 1] }).observe(hold);
}

/** Where words go in `editor`, made the first time; null for an editor without a bar.
 * @param {Element | null} editor @returns {HTMLElement | null} */
export function saidPlace(editor) {
  const bar = /** @type {HTMLElement | null} */ (editor?.querySelector?.('[data-slot="agility-bar"]') ?? null);
  if (!bar) return null;
  let line = /** @type {HTMLElement | null} */ (bar.querySelector('[data-slot="agility-said-line"]'));
  if (line) return line;
  const doc = bar.ownerDocument, win = doc.defaultView, hold = doc.createElement('div');
  hold.dataset.slot = 'agility-said';
  hold.style.cssText = HOLD;
  line = doc.createElement('div');
  line.dataset.slot = 'agility-said-line';
  line.style.cssText = LINE;
  hold.append(line);
  bar.append(hold);
  // The buttons stay together when the place needs a row of its own.
  bar.style.justifyContent = 'flex-start';
  follow(hold, line);
  const made = line;
  parts.set(made, []);
  if (win?.MutationObserver) {
    new win.MutationObserver(() => settle(made)).observe(made,
      { subtree: true, childList: true, characterData: true, attributeFilter: ['hidden', 'data-saving'] });
  }
  // Another width has other room. The words are the same, so a screen reader need not hear them again.
  win?.addEventListener?.('resize', () => { settle(made); for (const part of parts.get(made) ?? []) part.refit?.(); });
  return made;
}

const speaks = (/** @type {Part} */ { nodes }) => nodes.some((node) => node.textContent
  && !node.querySelector?.('button'));

/** Shows the first in order that has something to say. @param {HTMLElement} line */
function settle(line) {
  const all = parts.get(line) ?? [], hold = line.parentElement, bar = hold?.parentElement;
  const now = all.filter(speaks).sort((a, b) => ORDER.indexOf(a.kind()) - ORDER.indexOf(b.kind()))[0];
  hold?.style.setProperty('--said', now ? '6px' : '0px');
  for (const part of all) {
    const shown = part === now, was = part.box.style.cssText;
    part.box.style.cssText = shown ? SHOWN : `position:absolute;${VISUALLY_HIDDEN}`;
    // A button that isn't seen takes no focus.
    for (const node of part.nodes) if (node.localName === 'ui-button') node.style.visibility = shown ? '' : 'hidden';
    const words = part.nodes[0].textContent;
    const fresh = part.fits && part.last !== words;
    if (!shown || !(fresh || (was && was !== part.box.style.cssText))) continue;
    part.last = words;
    part.refit?.();
  }
  if (!hold || !bar) return;
  // What is never shortened, as an error, can need more room than the buttons beside it. On its own row it leaves them
  // where they are.
  hold.style.flexBasis = '20rem';
  const beside = Math.max(0, ...[...bar.children ?? []].map((node) => node === hold ? 0
    : /** @type {HTMLElement} */ (node).offsetHeight));
  if (now && !now.refit && line.offsetHeight > beside) hold.style.flexBasis = '100%';
}

/** Puts `nodes` in the place, to be shown when nothing before them in ORDER has words. The first of them has the words.
 * @param {Element | null} editor @param {HTMLElement[]} nodes @param {Kind | (() => Kind)} kind
 * @param {{ refit?: () => void, fits?: boolean }} [how] @returns {boolean} whether there is a place */
export function putSaid(editor, nodes, kind, { refit, fits = false } = {}) {
  const line = saidPlace(editor);
  if (!line) return false;
  const box = line.ownerDocument.createElement('div');
  box.append(...nodes);
  parts.get(line)?.push({ box, nodes, kind: typeof kind === 'function' ? kind : () => kind, refit, fits });
  line.append(box);
  settle(line);
  return true;
}

/** Whether the author works by touch, where advice about keys is of no use. @param {Document} doc */
export const byTouch = (doc) => doc.defaultView?.matchMedia?.('(hover: none)').matches ?? false;

/** How to show words. `shown`: what stands on the screen, where that is less than what is read out. `short` says the
 * same in fewer words, for little room, and never leaves out what happened or what the author must do. `keys`: the
 * words after what happened are about keys. @typedef {{ shown?: string, short?: string, keys?: boolean }} Fewer */

/** `text` with every quoted name cut to at most `most` words. @param {string} text @param {number} most */
const cut = (text, most) => text.replace(/“([^”]*)”/g, (whole, /** @type {string} */ name) => {
  const words = name.split(' ');
  return words.length > most ? `“${words.slice(0, most).join(' ').replace(/[.,:;…]+$/, '')}…”` : whole;
});

/** Writes `text` in `node`, in the lines its place keeps free. Too long, its names lose whole words first. Then `short`
 * stands for it. What is still too long takes the lines it needs: nothing else is ever cut. A screen reader gets all
 * of `text`. @param {HTMLElement} node @param {string} text @param {Fewer} [fewer] */
export function writeLine(node, text, { shown = text, short = '', keys = false } = {}) {
  const doc = node.ownerDocument, win = doc.defaultView;
  const show = (/** @type {string} */ words) => {
    if (words === (node.dataset.said ?? node.textContent) && node.textContent === text) return;
    node.textContent = text;
    node.toggleAttribute('data-said', words !== text);
    if (words === text) return;
    // The whole text stays, without room, and the shorter one is drawn by layout.css.
    const whole = doc.createElement('span');
    whole.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
    whole.textContent = text;
    node.replaceChildren(whole);
    node.dataset.said = words;
  };
  show(text);
  const hold = /** @type {HTMLElement | null} */ (node.closest('[data-slot="agility-said"]'));
  const line = /** @type {HTMLElement | null} */ (node.closest('[data-slot="agility-said-line"]'));
  if (line) settle(line);
  if (!text || !hold || !win || !(node.offsetHeight > 0)) return;
  const free = parseFloat(win.getComputedStyle(hold).minHeight) || 0;
  const fits = (/** @type {string} */ words) => { show(words); return node.offsetHeight <= free + 1; };
  for (const words of short ? keys && byTouch(doc) ? [short] : [shown, short] : [shown]) {
    if (fits(words)) return;
    const names = [...words.matchAll(/“([^”]*)”/g)].map(([, name]) => name.split(' ').length);
    for (let most = Math.max(0, ...names) - 1; most > 0; most--) if (fits(cut(words, most))) return;
  }
  show(cut(short || shown, 5));
}
