// The one place where the page says something about what the author just did. It is the last thing in the bar: beside
// the buttons where there is room, else on a line of its own under them. It has its height also when nothing is said,
// so nothing moves when it speaks, and it lies over no words and no controls. Scrolled past, it stands at the top of
// the window, with the page under it.
import { VISUALLY_HIDDEN } from './visually-hidden.js';

// Two lines where text is so large that one holds only a few words, as on a phone at 200 %.
const HEIGHT = 'clamp(1.25rem,(20rem - 100vw)*999,2.5rem)';
const HOLD = `flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:${HEIGHT}`;
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);';
const TOP = 'position:fixed;top:0;z-index:3;padding-block:var(--said,0);background:var(--ui-background);';

/** Keeps the line in view when its place in the bar has scrolled out at the top, and keeps the room it takes there
 * free for a block that is scrolled to. @param {HTMLElement} hold @param {HTMLElement} line */
function follow(hold, line) {
  const { documentElement: root, defaultView: win } = hold.ownerDocument;
  if (!win?.IntersectionObserver) return;
  // Always, since the page has scrolled by the time the line is known to stand there.
  root.style.scrollPaddingTop = `calc(${HEIGHT} + 12px)`;
  let away = false;
  new win.IntersectionObserver((seen) => {
    const { width, top } = seen[seen.length - 1].boundingClientRect, was = away;
    away = width > 0 && top < 0;
    if (away === was) return;
    line.style.cssText = LINE + (away ? `${TOP}width:${hold.clientWidth}px` : '');
    // The canvas comes after the bar in the page, and would be drawn over it.
    if (hold.parentElement) hold.parentElement.style.zIndex = away ? '3' : '';
  // The window's top is the only edge that counts: a jump from below the window to above it is seen too.
  }, { rootMargin: '0px 0px 1000000px', threshold: [0, 0.5, 1] }).observe(hold);
}

/** Where words go in `editor`, made the first time; null for an editor without a bar.
 * @param {Element | null} editor @returns {HTMLElement | null} */
export function saidPlace(editor) {
  const bar = editor?.querySelector('[data-slot="agility-bar"]');
  if (!bar) return null;
  let line = /** @type {HTMLElement | null} */ (bar.querySelector('[data-slot="agility-said-line"]'));
  if (line) return line;
  const hold = /** @type {HTMLElement} */ (bar.ownerDocument.createElement('div'));
  hold.dataset.slot = 'agility-said';
  hold.style.cssText = HOLD;
  line = /** @type {HTMLElement} */ (bar.ownerDocument.createElement('div'));
  line.dataset.slot = 'agility-said-line';
  line.style.cssText = LINE;
  hold.append(line);
  bar.append(hold);
  follow(hold, line);
  return line;
}

/** Whether the author works by touch, where advice about keys is of no use. @param {Document} doc */
export const byTouch = (doc) => doc.defaultView?.matchMedia?.('(hover: none)').matches ?? false;

/** How to show words where they don't fit whole. `short` says the same in fewer words, and never leaves out what
 * happened or what the author must do. `keys`: the words after what happened are about keys.
 * @typedef {{ short?: string, keys?: boolean }} Fewer */

/** `text` with every quoted name cut to at most `most` letters. @param {string} text @param {number} most */
const cut = (text, most) => text.replace(/“([^”]*)”/g, (whole, /** @type {string} */ name) =>
  name.length > most ? `“${name.slice(0, most).trimEnd()}…”` : whole);

/** Writes `text` in `node`, in the lines its place keeps free. Too long, its names are cut first. Then `short` stands
 * for it. What is still too long takes the lines it needs: nothing else is ever cut. A screen reader gets all of
 * `text`. @param {HTMLElement} node @param {string} text @param {Fewer} [fewer] */
export function writeLine(node, text, { short = '', keys = false } = {}) {
  const doc = node.ownerDocument, win = doc.defaultView;
  const show = (/** @type {string} */ words) => {
    node.textContent = text;
    node.toggleAttribute('data-said', words !== text);
    if (words === text) return;
    // The whole text stays, without room, and the shorter one is drawn by layout.css.
    const whole = doc.createElement('span');
    whole.style.cssText = VISUALLY_HIDDEN;
    whole.textContent = text;
    node.replaceChildren(whole);
    node.dataset.said = words;
  };
  show(text);
  const hold = /** @type {HTMLElement | null} */ (node.closest('[data-slot="agility-said"]'));
  hold?.style.setProperty('--said', hold.textContent ? '6px' : '0px');
  if (!text || !hold || !win || !(node.offsetHeight > 0)) return;
  const free = parseFloat(win.getComputedStyle(hold).minHeight) || 0;
  const fits = (/** @type {string} */ words) => { show(words); return node.offsetHeight <= free + 1; };
  for (const words of short ? keys && byTouch(doc) ? [short] : [text, short] : [text]) {
    if (fits(words)) return;
    let low = 3, high = Math.max(...[...words.matchAll(/“([^”]*)”/g)].map(([, name]) => name.length), 0);
    if (high <= low || !fits(cut(words, low))) continue;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (fits(cut(words, middle))) low = middle;
      else high = middle;
    }
    show(cut(words, low));
    return;
  }
  show(cut(short || text, 24));
}
