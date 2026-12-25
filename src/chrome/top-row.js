// Agility's own page has one row at the window's top. standalone-header.js puts it
// together; here is what keeps it in sight, and which step is next. Wide, Compact and View have the bar under it
// (calm-bar.js), which goes away with the scrolling.
import { halfAtMost, putAbove } from './calm-bar.js';
import { isSoft } from '../canvas/feel.js';
import { caretLine } from './caret-line.js';
import { onceScrolled } from './soft-row.js';

/** Where Publish request takes Check page's place, it waits till no press has come for so long, in ms. */
export const REST = 1000;
/** Check page's button till the result is seen (../element/check-done.js). */
const RESULT = 'Show result';
/** The page itself moves the focus in the row, and scrolls nothing. */
let own = false;

/**
 * Keeps the row at the window's top. What stays takes at most a fifth of the window: on a phone the row with Undo, in a
 * low window with large text a message alone, or nothing. The page's scroll padding is as high, so that no block comes
 * in under it. Only what was asked for, or needs more than the air over the title, takes room at the page's top.
 * @param {{ doc: Document, header: HTMLElement, bar: HTMLElement | null, steps: HTMLElement | null,
 *   said: HTMLElement | null, small: () => boolean }} ctx `steps`: Undo and Redo. `said`: the place for messages.
 *   `small`: whether it is a phone's rows
 */
export function keepRowInView({ doc, header, bar, steps, said, small }) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!win) return;
  let held = 0; // with what hangs
  /** What hangs under the row, in px. */
  const hanging = () => (said?.hasAttribute('data-hang') ? said.offsetHeight : 0);
  let whole = false, pressed = false, seen = win.scrollY, hung = '', rows = 0, over = 0;
  const canvas = /** @type {HTMLElement | null} */ (bar?.parentElement?.querySelector('[data-slot$=canvas]') ?? null);
  const dock = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-preview-dock]'));
  const text = () => win.getComputedStyle(root).fontSize;
  let size = text(), settling = 0;
  /** Text of another size lays the rows out anew within two frames. Till then nothing is held still, not by the browser
   * either: near the page's top it took the author up to it. */
  const settle = () => {
    if (size === (size = text()) || !win.requestAnimationFrame) return;
    settling++;
    root.style.overflowAnchor = 'none';
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
      if (!--settling) root.style.overflowAnchor = '';
    }));
  };
  /** Changes the room over the page. One that is scrolled stands still. @param {() => void} change */
  const still = (change) => {
    const place = () => canvas?.getBoundingClientRect().top ?? 0, was = place();
    change();
    const moved = place() - was;
    if (moved && win.scrollY > 0 && !settling) win.scrollBy({ top: moved, behavior: 'instant' });
  };
  // The bar under the row, once the page has scrolled: only while it is asked for, or says that it changes the page.
  const shown = () => !!bar && (bar.hasAttribute('data-wanted') || bar.contains(doc.activeElement)
    || !!bar.querySelector('[data-open], [data-on]'));
  const refit = bar ? putAbove(bar, { high: () => held, shown, lies: () => small() && !root.hasAttribute('data-room') })
    : () => {};
  // On a phone the bar has room while in sight at the page's top, and never goes under a press. Wide, it always has.
  const again = () => {
    const had = root.hasAttribute('data-room'), on = small() && shown() && (had || win.scrollY <= 0);
    if (on !== had && (on || !pressed)) still(() => {
      root.toggleAttribute('data-room', on);
      refit();
    });
    refit();
    // It stands under what hangs, also where its own sticky doesn't take it there: at the page's top. Nor does it go up
    // from under a press.
    const ends = header.getBoundingClientRect().bottom + hanging(), at = (bar?.getBoundingClientRect().top ?? 0) - over;
    if (shown()) over = Math.max(0, ends - at);
    else if (!pressed) over = 0;
    root.style.setProperty('--over', `${over}px`);
  };
  const fit = () => {
    settle();
    halfAtMost(said, win);
    const { top, height } = header.getBoundingClientRect();
    const pad = parseFloat(win.getComputedStyle(header).paddingTop) || 0;
    const gone = small() && !whole && steps?.getClientRects().length
      ? Math.max(0, Math.floor((steps.getBoundingClientRect().top - top - pad) * 64) / 64) : 0;
    const hangs = hanging();
    const out = whole || (height - gone) * 5 <= win.innerHeight ? gone : hangs ? height : undefined;
    header.style.top = out === undefined ? 'auto' : `${0 - out}px`;
    held = out === undefined ? 0 : height - out + hangs;
    // The words, not what is under them. Over the title the bar's place is air too, but on a phone, or while the bar is
    // there. An open Email or Terminal is over both, and needs the room itself.
    const open = !!dock?.querySelector(':scope > :not([hidden])');
    // It stands ready there where they always hang, and over every page on a phone (--least in writing-page.css), so
    // nothing moves as a line comes or goes.
    const rem = parseFloat(text()) || 16, air = small() ? (win.innerWidth < 22 * rem ? 2.5 : 2) * rem : 0;
    const line = !open ? air : said?.hasAttribute('data-own') ? 1.25 * rem : 0;
    const words = hangs && said ? said.clientHeight - (parseFloat(win.getComputedStyle(said).paddingBottom) || 0) : 0;
    const free = small() && words > air ? 8 : 0;
    const high = Math.max(line, Math.ceil(words + free - (small() || open || shown() ? 0 : bar?.offsetHeight ?? 0)));
    const next = `${high}px ${open}`;
    if (next !== hung) still(() => {
      hung = next;
      root.style.setProperty('--hang', open ? '0px' : `${high}px`);
      if (dock) dock.style.marginBlockStart = open ? `${high}px` : '';
    });
    // A row that comes, as the surfaces' on a phone, never lies on what has the focus, nor a message on the caret's
    // line. Else it lies over the canvas, and nothing moves. A browser's scroll ends within a pixel of what was asked.
    const was = rows, on = doc.activeElement, writes = on?.matches('[data-slot=agility-text]');
    rows = !writes && canvas?.contains(on) && out !== undefined ? height - out : writes && pressed ? was : held;
    if (rows > was && win.scrollY > 0 && on && on !== doc.body && !header.contains(on)) {
      const at = writes ? caretLine(/** @type {any} */ (on)) : on.getBoundingClientRect().top;
      if (at > was - 1 && at < rows) win.scrollBy({ top: at - rows, behavior: 'instant' });
    }
    root.toggleAttribute('data-under', win.scrollY > 0);
    root.toggleAttribute('data-away', win.scrollY > 0 || small());
    again();
  };
  // The browser takes what gets the focus out from under the scroll padding, also what always stands there. So the
  // page goes back. A button out over the top brings the whole row while the focus is in it, or, where that is over a
  // third of the window, the page's top. But when a press brings the window back, what had the focus gets it again,
  // and the row would come down under the press.
  const note = () => { seen = win.scrollY; };
  /** @type {Element | null} */ let had = null;
  win.addEventListener('focus', () => {
    had = doc.activeElement;
    win.setTimeout(() => { had = null; });
  });
  for (const type of ['keydown', 'pointerdown']) doc.addEventListener(type, note, true);
  for (const node of [header, bar]) node?.addEventListener('focusin', ({ target }) => {
    if (target === had) return;
    if (!own && win.scrollY !== seen) win.scrollTo({ top: seen, behavior: 'instant' });
    const over = () => /** @type {Element} */ (target).getBoundingClientRect().top < 0;
    if (!over()) return;
    whole = node === header && header.offsetHeight * 3 <= win.innerHeight;
    fit();
    if (!own && over()) win.scrollTo({ top: 0, behavior: 'instant' });
  });
  header.addEventListener('focusout', ({ relatedTarget }) => {
    if (!whole || header.contains(/** @type {Node | null} */ (relatedTarget))) return;
    whole = false;
    fit();
  });
  for (const type of ['focusin', 'focusout']) bar?.addEventListener(type, (event) => {
    const { relatedTarget: other } = /** @type {FocusEvent} */ (event);
    if (!bar.contains(/** @type {Node | null} */ (other))) win.queueMicrotask(fit);
  });
  doc.addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, () => {
    win.setTimeout(() => { pressed = false; fit(); }, 300); // the click comes after it
  }, true);
  if (bar && win.MutationObserver) {
    new win.MutationObserver(fit).observe(bar, { subtree: true,
      attributeFilter: ['data-wanted', 'data-open', 'data-on'] });
  }
  if (said && win.MutationObserver) new win.MutationObserver(fit).observe(said, {
    attributeFilter: ['data-hang', 'data-own'] });
  const sized = win.ResizeObserver && new win.ResizeObserver(fit);
  for (const node of [header, said?.firstElementChild]) if (node) sized?.observe(node);
  const scrolled = isSoft(doc) ? onceScrolled(win, fit, shown) : fit;
  win.addEventListener('scroll', () => { note(); scrolled(); }, { passive: true });
  win.addEventListener('resize', fit);
  fit();
}

/**
 * The next step: Check page, and Publish request once this version has passed, then the one filled button in the row.
 * Where only one of them has room (`alone`), it is the next one that shows.
 * @param {{ doc: Document, header: HTMLElement, check: HTMLElement | null, group: HTMLElement | null,
 *   alone: () => boolean }} ctx `group`: Publish request's place
 * @returns {() => void} for when `alone` changes
 */
export function showNextStep({ doc, header, check, group, alone }) {
  const button = check?.querySelector('button');
  const publish = /** @type {HTMLElement | null | undefined} */ (group?.querySelector('[data-slot=button]'));
  if (!check || !button || !group || !publish) return () => {};
  // Both words always have one weight: a bolder one is wider in many fonts, and would move the row.
  for (const { style } of [button, publish]) style.fontWeight = '600';
  Object.assign(publish.style, { paddingInline: 'calc(var(--word) - 1px)', position: 'relative' }); // also filled
  let passed = false, since = -Infinity, brought = false, hand = false, early = false;
  const rests = () => performance.now() - since < REST;
  const weigh = () => {
    passed = !publish.hasAttribute('data-disabled');
    button.dataset.variant = 'ghost';
    // It ends at the page's edge as a word, and as a button, and takes the same room.
    publish.style.insetInlineStart = passed ? '' : 'var(--word)';
    publish.dataset.variant = passed ? 'solid' : 'ghost';
    const next = passed && button.textContent !== RESULT ? 'publish' : 'check';
    if (next === 'publish' && header.dataset.next !== next) since = performance.now();
    header.dataset.next = next;
    // Focus never goes with the button that gives way.
    const [gone, to, stays] = next === 'publish' ? [check, publish, group] : [group, button, check];
    const held = gone.contains(doc.activeElement);
    stays.style.display = 'inline-grid';
    gone.style.display = alone() ? 'none' : 'inline-grid';
    if (!alone() || !held) return;
    own = true;
    to.focus({ preventScroll: true });
    own = false;
    brought = next === 'publish';
  };
  group.addEventListener('focusout', () => { brought = false; });
  for (const type of ['pointerdown', 'keydown']) {
    group.addEventListener(type, ({ timeStamp: made }) => {
      hand = type === 'pointerdown';
      if ((early = made - since < REST)) since = Math.max(since, made);
    }, true);
  }
  group.addEventListener('click', (event) => {
    // By key only where the focus was brought here: an author who came by Tab means it, as does the
    // result's own Publish request, which presses it.
    const meant = !hand && !brought;
    hand = false;
    if (!alone() || !(early || rests()) || meant) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) {
    const watch = new Observer(weigh);
    watch.observe(publish, { attributeFilter: ['data-disabled'] });
    watch.observe(button, { childList: true, characterData: true, subtree: true });
  }
  weigh();
  return weigh;
}
