// Agility's own page has one row at the window's top, also while the page scrolls: the name, + Block, Undo and Redo,
// what the page says, the surfaces, More, and the next step. standalone-header.js puts it together; here is what keeps
// it in sight, and which step is the next one. Wide, Compact and View have the bar under it (calm-bar.js), which goes
// away with the scrolling.
import { halfAtMost, putAbove } from './calm-bar.js';

/** After the check has passed, Publish request may stand where Check page was. For so long a press there does nothing:
 * it was meant for Check page. In ms. */
export const REST = 1000;
/** Check page's button while the author hasn't seen the result (../element/check-done.js). */
const RESULT = 'Show result';

/**
 * Keeps the row at the window's top. What stays takes at most a fifth of the window: on a phone the row with Undo and
 * what is under it, in a low window with large text the line of messages alone, or nothing. The page's scroll padding
 * is as high as what stays, so that no block comes in under it.
 * @param {{ doc: Document, header: HTMLElement, bar: HTMLElement | null, steps: HTMLElement | null,
 *   said: HTMLElement | null, small: () => boolean }} ctx `steps`: Undo and Redo. `said`: the place for messages.
 *   `small`: whether it is a phone's rows
 */
export function keepRowInView({ doc, header, bar, steps, said, small }) {
  const win = doc.defaultView, root = doc.documentElement;
  if (!win) return;
  let held = 0; // with what hangs under the row
  // The bar under the row, once the page has scrolled: only while it is asked for, or says that it changes the page.
  const shown = () => !!bar && (bar.hasAttribute('data-wanted') || bar.contains(doc.activeElement)
    || !!bar.querySelector('[data-open], [data-on]'));
  const again = bar ? putAbove(bar, { high: () => held, shown, lies: small }) : () => {};
  const fit = () => {
    halfAtMost(said, win);
    const { top, height } = header.getBoundingClientRect();
    const pad = parseFloat(win.getComputedStyle(header).paddingTop) || 0;
    const from = (/** @type {HTMLElement | null} */ node, over = pad) => !node?.getClientRects().length ? 0
      : Math.max(0, Math.floor((node.getBoundingClientRect().top - top - over) * 64) / 64);
    const outs = small() ? [from(steps)] : [0];
    // Messages with a row of their own stay in sight, however many lines they take.
    const own = steps && said && from(said) >= from(steps) + steps.offsetHeight ? from(said, 2) : undefined;
    const out = outs.find((over) => (height - over) * 5 <= win.innerHeight) ?? own;
    header.style.top = out === undefined ? 'auto' : `${0 - out}px`;
    const hangs = said && win.getComputedStyle(said).position === 'absolute' ? said.offsetHeight : 0;
    held = out === undefined ? 0 : height - out + hangs;
    root.toggleAttribute('data-under', win.scrollY > 0);
    root.toggleAttribute('data-away', win.scrollY > 0 || small());
    again();
  };
  // A button that went out over the top comes back with the keyboard's focus: the page scrolls up to the whole row.
  header.addEventListener('focusin', ({ target }) => {
    if (/** @type {Element} */ (target).getBoundingClientRect().top < 0) {
      win.scrollTo({ top: 0, behavior: 'instant' });
    }
  });
  for (const type of ['focusin', 'focusout']) bar?.addEventListener(type, again);
  if (bar && win.MutationObserver) {
    new win.MutationObserver(again).observe(bar, { subtree: true,
      attributeFilter: ['data-wanted', 'data-open', 'data-on'] });
  }
  const sized = win.ResizeObserver && new win.ResizeObserver(fit);
  for (const node of [header, said?.firstElementChild]) if (node) sized?.observe(node);
  win.addEventListener('scroll', fit, { passive: true });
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
  let passed = false, since = -Infinity;
  const weigh = () => {
    const was = passed;
    passed = !publish.hasAttribute('data-disabled');
    if (passed && !was) since = performance.now();
    button.dataset.variant = 'ghost';
    button.style.fontWeight = passed ? '' : '600';
    // It ends at the page's edge as a word, and as a button.
    Object.assign(publish.style, { fontWeight: passed ? '600' : '', marginInlineEnd: passed ? '' : 'var(--out)' });
    publish.dataset.variant = passed ? 'solid' : 'ghost';
    const next = passed && button.textContent !== RESULT ? 'publish' : 'check';
    header.dataset.next = next;
    // Focus never goes with the button that gives way.
    const [gone, to, stays] = next === 'publish' ? [check, publish, group] : [group, button, check];
    const held = gone.contains(doc.activeElement);
    stays.style.display = 'inline-grid';
    gone.style.display = alone() ? 'none' : 'inline-grid';
    if (alone() && held) to.focus({ preventScroll: true });
  };
  group.addEventListener('click', (event) => {
    if (!alone() || performance.now() - since >= REST) return;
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
