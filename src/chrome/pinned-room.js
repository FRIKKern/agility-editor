// How much of the window's top the pinned tools cover, asked in this one place by everything that brings something in
// at the top: the browser's own scrolling (scroll-padding), the inspector sheet's lifts, the chosen block, keyboard
// focus and the key note. While the strip is hidden the answer is 0, and nothing makes room for it.

/** A focus ring with some ground round it: what is brought in under the strip keeps this clear. */
const RING = 8;
const PAD = 'scroll-padding-block-start';

/** The room taken at the window's top now, in px, with a ring's ground under it; 0 while nothing is pinned.
 * @param {Document} doc */
export const pinnedRoom = (doc) => parseFloat(doc.documentElement?.style?.getPropertyValue?.(PAD) ?? '') || 0;

/** Only the strip itself says this, as it shows and hides. @param {Document} doc @param {number} high 0: hidden */
export function setRoom(doc, high) {
  const pad = high ? `${high + RING}px` : '', { style } = doc.documentElement;
  if (style.getPropertyValue(PAD) !== pad) style.setProperty(PAD, pad);
}

/**
 * The press going on now. A release can happen where the page never hears of it (outside the window, in another
 * window, under a context menu), so any later sign that no button is down ends it too. Only a first finger or the
 * main button presses.
 * @param {Window} win
 */
export function trackPress(win) {
  /** @type {Node | null} */ let target = null;
  /** @type {(() => void)[]} */ const ended = [];
  const end = () => {
    if (!target) return;
    target = null;
    for (const run of ended) run();
  };
  win.addEventListener('pointerdown', (event) => {
    end();
    if (event.button === 0 && event.isPrimary !== false) target = /** @type {Node} */ (event.target);
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'contextmenu', 'keydown']) win.addEventListener(type, end, true);
  win.addEventListener('pointermove', ({ buttons }) => { if (!(buttons & 1)) end(); },
    { capture: true, passive: true });
  win.addEventListener('blur', end); // the window's own: a field's blur reaches only a capture listener
  return { get target() { return target; }, onEnd: (/** @type {() => void} */ run) => { ended.push(run); } };
}

/**
 * Brings what takes focus out from under the strip, before that frame is drawn and once per arrival: never after the
 * author's own scroll. What is too tall for the room between the strip and the inspector sheet, a chosen block or a
 * long result, starts just below the strip; only an open text is left alone, since it follows its caret. What was
 * pressed is already in the author's sight, so it moves only when it is a block too tall, or when the page moved it
 * itself (keepSelectedClear in block-inspector-row.js brings a block in as the press ends, and again once a save
 * lands).
 * @param {Document} doc @param {Window & typeof globalThis} win @param {HTMLElement} editor
 * @param {Element | null | undefined} inspector @param {ReturnType<typeof trackPress>} press
 * @param {(target: Element | null) => number} place puts the strip where this scroll wants it, and says how far right
 *   it covers for `target`: 0 for a control it holds itself
 */
export function keepClear(doc, win, editor, inspector, press, place) {
  let y = win.scrollY, pressedAt = y;
  /** @type {unknown} */ let last;
  const clear = (/** @type {boolean} */ asked) => {
    const target = doc.activeElement, right = place(target), from = pinnedRoom(doc);
    if (!from || !target?.closest('main') || target.closest('ui-popover-content')) return;
    const { top, bottom, left } = target.getBoundingClientRect();
    if (top >= from || bottom <= 0 || left >= right) return;
    const sheet = inspector && !inspector.contains(target) && win.getComputedStyle(inspector).bottom !== 'auto'
      ? inspector.getBoundingClientRect().top : Infinity;
    const tall = bottom - top > Math.min(win.innerHeight, sheet) - from;
    if (!asked && !(tall && target.matches('[data-slot=agility-block]'))) return;
    if (tall && target.matches('textarea, :read-write, [data-slot=agility-text]')) return;
    win.scrollBy({ top: Math.floor(top - from), behavior: 'instant' });
    place(target);
  };
  // The next frame: the page's own moves, asked for before this, run first.
  const queue = (asked = true) => win.requestAnimationFrame(() => clear(asked));
  doc.addEventListener('focusin', ({ target }) => {
    const node = /** @type {HTMLElement} */ (target), at = node.dataset?.blockId ?? node;
    const again = at === last;
    last = at;
    if (!press.target && !again) queue();
  });
  editor.addEventListener('bp-agility:ops', () => queue());
  win.addEventListener('scroll', () => { y = win.scrollY; }, { passive: true });
  win.addEventListener('pointerdown', () => { pressedAt = win.scrollY; }, true);
  press.onEnd(() => win.requestAnimationFrame(() => clear(win.scrollY !== pressedAt)));
  // A save has landed (save-lock.js): scrollY is ahead of the last scroll event only if the page moved in this turn.
  const busy = ['readonly', 'draft-saving'];
  new win.MutationObserver(() => {
    if (!busy.some((name) => editor.hasAttribute(name)) && win.scrollY !== y) queue();
  }).observe(editor, { attributes: true, attributeFilter: busy });
}
