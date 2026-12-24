// Agility's own page has one row at the window's top, also while the page scrolls: the name, + Block, Undo and Redo,
// what the page says, the surfaces, More, and the next step. standalone-header.js puts it together; here is what keeps
// it in sight, and which step is the next one. Wide, Compact and View have the bar under it (calm-bar.js), which goes
// away with the scrolling.
import { halfAtMost, putAbove } from './calm-bar.js';

/** Once the check has passed, Publish request may take Check page's place. For so long a press there does nothing: it
 * was meant for what stood there. In ms. */
export const REST = 1000;
/** Check page's button while the author hasn't seen the result (../element/check-done.js). */
const RESULT = 'Show result';

/**
 * Keeps the row at the window's top. What stays takes at most a fifth of the window: on a phone the row with Undo, in a
 * low window with large text a message alone, or nothing. The page's scroll padding is as high as what stays, so that
 * no block comes in under it. Only what was asked for, or needs more than the air over the title, takes room at the
 * page's top; nothing moves a page that is scrolled.
 * @param {{ doc: Document, header: HTMLElement, bar: HTMLElement | null, steps: HTMLElement | null,
 *   said: HTMLElement | null, small: () => boolean }} ctx `steps`: Undo and Redo. `said`: the place for messages.
 *   `small`: whether it is a phone's rows
 */
export function keepRowInView({ doc, header, bar, steps, said, small }) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!win) return;
  let held = 0; // with what hangs under the row
  /** How much hangs under the row, in px. */
  const hanging = () => (said?.hasAttribute('data-hang') ? said.offsetHeight : 0);
  let whole = false, pressed = false, seen = win.scrollY, hung = '', rows = 0, over = 0;
  const canvas = /** @type {HTMLElement | null} */ (bar?.parentElement?.querySelector('[data-slot$=canvas]') ?? null);
  const dock = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-preview-dock]'));
  /** Changes the room over the page. One that is scrolled stands still. @param {() => void} change */
  const still = (change) => {
    const place = () => canvas?.getBoundingClientRect().top ?? 0, was = place();
    change();
    const moved = place() - was;
    if (moved && win.scrollY > 0) win.scrollBy({ top: moved, behavior: 'instant' });
  };
  // The bar under the row, once the page has scrolled: only while it is asked for, or says that it changes the page.
  const shown = () => !!bar && (bar.hasAttribute('data-wanted') || bar.contains(doc.activeElement)
    || !!bar.querySelector('[data-open], [data-on]'));
  const refit = bar ? putAbove(bar, { high: () => held, shown, lies: () => small() && !root.hasAttribute('data-room') })
    : () => {};
  // On a phone the bar has room while it is in sight at the page's top (writing-page.css). It never goes under a press.
  const again = () => {
    const had = root.hasAttribute('data-room'), on = shown() && (had || win.scrollY <= 0);
    if (on !== had && (on || !pressed)) still(() => root.toggleAttribute('data-room', on));
    refit();
    // It stands under what hangs, also where its own sticky doesn't take it there: at the page's top. Nor does it go up
    // from under a press.
    const ends = header.getBoundingClientRect().bottom + hanging(), at = (bar?.getBoundingClientRect().top ?? 0) - over;
    if (shown()) over = Math.max(0, ends - at);
    else if (!pressed) over = 0;
    root.style.setProperty('--over', `${over}px`);
  };
  const fit = () => {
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
    // And there it stands ready where they always hang, so that nothing moves as one line comes and goes.
    const rem = parseFloat(win.getComputedStyle(root).fontSize) || 16;
    const line = open && said?.hasAttribute('data-own') ? 1.25 * rem : 0;
    const words = hangs && said ? said.clientHeight - (parseFloat(win.getComputedStyle(said).paddingBottom) || 0) : 0;
    // On a phone what needs more than the air there (--least in writing-page.css) has 8 px under it too.
    const free = small() && words > (win.innerWidth < 22 * rem ? 2.5 : 2) * rem ? 8 : 0;
    const high = Math.max(line, Math.ceil(words + free - (small() || open || shown() ? 0 : bar?.offsetHeight ?? 0)));
    const next = `${high}px ${open}`;
    if (next !== hung) still(() => {
      hung = next;
      root.style.setProperty('--hang', open ? '0px' : `${high}px`);
      if (dock) dock.style.marginBlockStart = open ? `${high}px` : '';
    });
    // A row that comes, as the surfaces' on a phone, never lies on what has the focus. Nor does a message, but on the
    // canvas: there it lies over the text for as long as it is said, and nothing moves. A browser's scroll ends within
    // a pixel of where it was asked to.
    const was = rows, on = doc.activeElement, at = on?.getBoundingClientRect().top ?? 0;
    rows = canvas?.contains(on) && out !== undefined ? height - out : held;
    if (rows > was && win.scrollY > 0 && on !== doc.body && !header.contains(on) && at > was - 1 && at < rows) {
      win.scrollBy({ top: at - rows, behavior: 'instant' });
    }
    root.toggleAttribute('data-under', win.scrollY > 0);
    root.toggleAttribute('data-away', win.scrollY > 0 || small());
    again();
  };
  // The browser takes what gets the focus out from under the page's scroll padding, also what always stands there. So
  // the page goes back to where it was. A button that is out over the top brings the whole row for as long as the focus
  // is in it, or, where that has no room, the page's top.
  const note = () => { seen = win.scrollY; };
  for (const type of ['keydown', 'pointerdown']) doc.addEventListener(type, note, true);
  for (const node of [header, bar]) node?.addEventListener('focusin', ({ target }) => {
    if (win.scrollY !== seen) win.scrollTo({ top: seen, behavior: 'instant' });
    const over = () => /** @type {Element} */ (target).getBoundingClientRect().top < 0;
    if (!over()) return;
    whole = node === header && header.offsetHeight * 2 <= win.innerHeight;
    fit();
    if (over()) win.scrollTo({ top: 0, behavior: 'instant' });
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
  win.addEventListener('scroll', () => { note(); fit(); }, { passive: true });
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
  // The next step is the heavier word. Each has the room it takes then, so nothing moves.
  for (const [place, slot] of [[check, button], [group, publish]]) {
    const room = doc.createElement('span');
    room.setAttribute('aria-hidden', 'true');
    room.textContent = slot.textContent;
    room.style.cssText = 'grid-area:1/1;block-size:0;visibility:hidden;font:600 0.875rem/1 var(--ui-font-sans);'
      + 'padding-inline:var(--word)';
    place.style.justifyItems = 'end';
    place.append(room);
  }
  publish.style.paddingInline = 'calc(var(--word) - 1px)'; // also filled
  let passed = false, since = -Infinity, brought = false, hand = false;
  const weigh = () => {
    passed = !publish.hasAttribute('data-disabled');
    button.dataset.variant = 'ghost';
    // It ends at the page's edge as a word, and as a button.
    Object.assign(publish.style, { fontWeight: passed ? '600' : '', marginInlineEnd: passed ? '' : 'var(--out)' });
    publish.dataset.variant = passed ? 'solid' : 'ghost';
    const next = passed && button.textContent !== RESULT ? 'publish' : 'check';
    button.style.fontWeight = next === 'publish' || (passed && !alone()) ? '' : '600';
    if (next === 'publish' && header.dataset.next !== next) since = performance.now();
    header.dataset.next = next;
    // Focus never goes with the button that gives way.
    const [gone, to, stays] = next === 'publish' ? [check, publish, group] : [group, button, check];
    const held = gone.contains(doc.activeElement);
    stays.style.display = 'inline-grid';
    gone.style.display = alone() ? 'none' : 'inline-grid';
    if (!alone() || !held) return;
    to.focus({ preventScroll: true });
    brought = next === 'publish';
  };
  group.addEventListener('focusout', () => { brought = false; });
  for (const type of ['pointerdown', 'keydown']) {
    group.addEventListener(type, () => { hand = type === 'pointerdown'; }, true);
  }
  group.addEventListener('click', (event) => {
    // By key only where the focus was brought here: an author who came by Tab means it, and so does one who presses the
    // result's own Publish request, which presses this one (publish-place.js).
    const meant = !hand && !brought;
    hand = false;
    if (!alone() || performance.now() - since >= REST || meant) return;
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
