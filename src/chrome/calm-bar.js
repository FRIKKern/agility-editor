// One row, one height: the editor's bar as an author sees it all day. Wide or Compact, Undo and Redo, View, then room
// for what the page has to say. It stays at the top of the window while the page scrolls and while a block is moved.
// index.html and layout.css are at their byte budgets, so the styles are inline, as visually-hidden.js does it.
import { isSoft } from '../canvas/feel.js';
import { saidPlace } from './said-place.js';

/** A BarkUI button's height, which every control in a row shares. */
export const ROW_HEIGHT = 'calc(var(--ui-spacing, 0.25rem)*9)';
// UI SDK draws popover triggers smaller than BarkUI buttons. The header and the bar give theirs the button's size.
export const TRIGGER = {
  height: ROW_HEIGHT, paddingInline: 'calc(var(--ui-spacing)*3.5)',
  gap: 'calc(var(--ui-spacing)*2)', fontSize: '0.875rem', lineHeight: '1',
};
/** The header's and the bar's side padding: 12 px in a window under 600 px, else 16 px, so both start on one line. */
export const EDGE = 'clamp(12px, (100vw - 599px)*1000, 16px)';
// Agility's own page colours the bar as its sheet, and draws the line only over text (writing-page.css).
const GROUND = 'var(--bar-ground, var(--ui-background))', LINE = '1px solid var(--bar-line, var(--ui-border))';

/** A switch or a toolbar as high as the buttons beside it: its frame counts in the height.
 * @param {HTMLElement | null | undefined} node */
export function rowHeight(node) {
  if (node) Object.assign(node.style, { boxSizing: 'border-box', minBlockSize: ROW_HEIGHT, alignItems: 'center' });
}

/** Read out, never drawn: what another control on the screen already shows. */
export const UNSEEN = 'position:absolute;margin:0;inline-size:1px;overflow:hidden;clip-path:inset(50%);'
  + 'white-space:nowrap';

/** How much of the window's top is taken by what stays there, for what works out a scroll itself, in px.
 * @param {Window} win */
export const topRoom = (win) => parseFloat(win.getComputedStyle(win.document.documentElement).scrollPaddingTop) || 0;

/** What a page of its own has over the bar (top-row.js): how much of the window's top it takes, whether the bar is in
 * sight under it, and whether the bar lies over the page there, with no room of its own.
 * @typedef {{ high: () => number, shown: () => boolean, lies: () => boolean }} Above */
/** @type {WeakMap<Element, Above>} */ const above = new WeakMap();
/** @type {WeakMap<Element, () => void>} */ const fits = new WeakMap();
/** @param {Element} bar @param {Above} page @returns {() => void} for when any of it changes */
export function putAbove(bar, page) {
  above.set(bar, page);
  return () => fits.get(bar)?.();
}

/** Several messages that stand at one time, at large text on a phone: at most half the window is theirs. Past that the
 * place scrolls inside itself, with room for a button's ring. Tab and the arrow keys scroll it.
 * @param {HTMLElement | null} said @param {Window} win */
export function halfAtMost(said, win) {
  const line = /** @type {HTMLElement | null | undefined} */ (said?.firstElementChild);
  if (!said || !line) return;
  const most = win.innerHeight / 2, full = line.offsetHeight > most - 16;
  Object.assign(said.style, full ? { maxBlockSize: `${Math.floor(most)}px`, overflowY: 'auto', padding: '8px',
    marginInline: '-8px' } : { maxBlockSize: '', overflowY: '', padding: '', marginInline: '' });
}

/**
 * Keeps the bar at the window's top while its canvas scrolls under it. Sticky does it, unless the canvas is wider than
 * the editor, which then scrolls sideways and so catches the bar's sticky: there it is fixed for as long as the
 * editor's top is above the window's, with its room kept. At large text on a phone, where the rows would take more than
 * a fifth of the window, the buttons scroll away as before and only the line of messages under them stays.
 * The page's scroll padding is as high as what stays, so a block brought into view never lands under it, and
 * --agility-bar-height says that height to what works out a scroll itself.
 * @param {HTMLElement} editor @param {HTMLElement} bar @returns {{ fit: () => void, destroy: () => void }}
 */
export function keepBarInView(editor, bar) {
  const doc = editor.ownerDocument, win = doc.defaultView, root = doc.documentElement;
  const pad = 'calc(var(--pad)*-1)';
  Object.assign(bar.style, { zIndex: '2', background: GROUND, borderBottom: LINE,
    margin: pad, padding: `calc(var(--u)*1.5) ${EDGE}`, rowGap: 'calc(var(--u)/2)' });
  // Two lines of words beside the buttons are 4 px higher than they, and lie half over the bar's own edges.
  saidPlace(editor);
  const said = /** @type {HTMLElement | null} */ (bar.querySelector('[data-slot=agility-said]'));
  if (said) said.style.marginBlock = '-2px';
  const line = said?.firstElementChild;
  let fixed = false;
  /** Whether the words stand beside a button, as in a low, wide window. The place reaches 2 px over its row. */
  const beside = () => {
    const top = said.getBoundingClientRect().top + 3;
    return [...bar.querySelectorAll('button, [data-slot=button]')].some((node) => !said.contains(node)
      && !node.closest('ui-popover-content') && node.getBoundingClientRect().bottom > top);
  };
  const fit = () => {
    halfAtMost(said, win);
    const page = above.get(bar), from = page?.high() ?? 0;
    const high = bar.getBoundingClientRect().height;
    // How much of the bar is let out over the window's top: all above the line of messages, so that no edge of a
    // button is left there, or nothing. In the browser's own steps, so the line is never cut by a part of a pixel.
    const out = high * 5 <= win.innerHeight || !said || beside() ? 0
      : Math.max(0, Math.floor((said.getBoundingClientRect().top - bar.getBoundingClientRect().top) * 64) / 64);
    const stays = high > 0 && (out > 0 || high * 5 <= win.innerHeight);
    const box = editor.getBoundingClientRect(), scrolls = editor.style.overflowX === 'auto';
    // On a phone it lies over the page at all times: with no room to take back, what is under it is right from the
    // first frame, before the bar has its height.
    const lies = !!page?.lies(), next = lies || (stays && scrolls && box.top < from - out && box.bottom > from + high
      - out);
    // In a box that scrolls, sticky counts from inside its padding, so there the bar gives the padding back.
    bar.style.insetBlockStart = stays && (next || !scrolls) ? `${from - out}px` : 'auto';
    // The room of a bar taken out of the page, also when a message makes it higher.
    editor.style.paddingBlockStart = next ? `${lies ? 0 : high}px` : '';
    if (next !== fixed) {
      bar.style.margin = next ? '0' : pad;
      bar.style.position = next ? 'fixed' : 'sticky';
      fixed = next;
    }
    Object.assign(bar.style, { insetInlineStart: next ? `${box.left}px` : scrolls ? pad : '0',
      inlineSize: next ? `${editor.clientWidth}px` : '', boxSizing: next ? 'border-box' : '' });
    // With 4 px for a ring round what gets the focus under a page's row.
    const room = `${Math.ceil(from + (stays && (page?.shown() ?? true) ? high - out : 0)) + (from && 4)}px`;
    root.style.scrollPaddingTop = room;
    editor.style.setProperty('--agility-bar-height', room);
  };
  // A button let out over the top comes back with the keyboard's focus: the page scrolls up to the whole bar.
  const back = (/** @type {Event} */ { target }) => {
    if (/** @type {Element} */ (target).getBoundingClientRect().top < 0) {
      win.scrollBy({ top: Math.min(0, editor.getBoundingClientRect().top), behavior: 'instant' });
    }
  };
  bar.addEventListener('focusin', back);
  const Observer = win?.ResizeObserver, sized = Observer && new Observer(fit);
  for (const node of [bar, editor, line]) if (node) sized?.observe(node);
  // Under a page's calm row (soft-row.js) the bar is away while the page scrolls, and nothing is measured for it.
  const scrolled = () => {
    const page = above.get(bar);
    if (!page || !isSoft(doc) || page.shown() || editor.style.overflowX === 'auto') fit();
  };
  win.addEventListener('scroll', scrolled, { passive: true });
  win.addEventListener('resize', fit);
  fits.set(bar, fit);
  fit();
  return { fit, destroy() {
    fits.delete(bar);
    sized?.disconnect();
    bar.removeEventListener('focusin', back);
    win.removeEventListener('scroll', scrolled);
    win.removeEventListener('resize', fit);
    root.style.scrollPaddingTop = '';
    editor.style.removeProperty('--agility-bar-height');
  } };
}
