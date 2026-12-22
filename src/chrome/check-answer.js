// Where the answer to Check page goes. The check takes seconds. An author who has done nothing since the press waits
// for it: focus goes to the result, which reads it. One who has scrolled, pressed or typed meanwhile is somewhere else
// on purpose: the page stays where it is, the result's own status region says it, and while the result is out of
// sight a button says it is there. Only pressing that moves the page.
import { createChromeButton } from './button.js';

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
const GAP = 8;
// The button stands at the window's top, below what is there of the header, the editor's bar and the place for words
// about saving (save-place.js): it lies over the article, and over nothing that is pressed or read about the page.
const OVER = 'position: fixed; inset-inline: 1rem; z-index: 2; display: flex; justify-content: center;'
  + ' pointer-events: none';
const KEEP_OFF = '.top, [data-slot=agility-bar], [data-slot=agility-save-place]';

/** @param {Document} doc @param {(write: () => void) => void} toResult writes the result and moves focus to it, in view
 * (standalone-proof.js) */
export function mountCheckAnswer(doc, toResult) {
  const win = /** @type {Window} */ (doc.defaultView);
  const status = /** @type {HTMLElement} */ (doc.getElementById('proof-status'));
  const check = doc.getElementById('check');
  let acted = false, y = 0;
  const act = (/** @type {Event} */ event) => { acted ||= !(/** @type {KeyboardEvent} */ (event).repeat); };
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });

  const over = doc.createElement('div');
  const ready = createChromeButton(doc, 'Show result', () => {
    toResult(() => {});
    over.hidden = true;
  });
  ready.setDisabled(false);
  ready.slot.title = 'The check is done';
  ready.slot.setAttribute('style', 'pointer-events: auto; background-color: var(--ui-background)');
  over.dataset.slot = 'agility-check-ready';
  over.setAttribute('style', OVER);
  over.hidden = true;
  over.append(ready.host);
  doc.querySelector('.top')?.after(over);

  const seen = () => {
    const { left, top } = status.getBoundingClientRect();
    return status.contains(doc.elementFromPoint?.(left + 8, Math.max(top, 0) + 8) ?? null);
  };
  /** Its place in the window. Where the header fills a phone at large text there is none, and it waits, unseen, until
   * the author scrolls: the header says the result itself. */
  function place() {
    const high = over.getBoundingClientRect().height, sheet = doc.querySelector('.inspector');
    const boxes = [...doc.querySelectorAll(KEEP_OFF)].map((node) => node.getBoundingClientRect())
      .filter((box) => box.height).sort((a, b) => a.top - b.top);
    let top = GAP;
    for (const box of boxes) if (box.top < top + high + GAP && box.bottom > top - GAP) top = box.bottom + GAP;
    const pinned = sheet && win.getComputedStyle(sheet).bottom !== 'auto';
    const end = Math.min(win.innerHeight, pinned ? sheet.getBoundingClientRect().top : Infinity) - GAP;
    over.style.top = `${top}px`;
    over.style.visibility = top + high <= end ? '' : 'hidden';
  }
  // It goes once the result is in sight, or is a result no more: a new check, or an edit.
  const settle = () => {
    over.hidden ||= status.getAttribute('tabindex') !== '0' || seen();
    if (!over.hidden) place();
  };
  const follow = () => { if (!over.hidden) settle(); };
  for (const type of ['scroll', 'resize']) win.addEventListener(type, follow, { passive: true });
  if (win.document) {
    const { MutationObserver, ResizeObserver } = /** @type {typeof globalThis} */ (/** @type {unknown} */ (win));
    new MutationObserver(settle).observe(status, { attributes: true, attributeFilter: ['tabindex'] });
    // The bar wraps, a preview opens, words about saving take a second line.
    const sizes = ResizeObserver && new ResizeObserver(follow);
    for (const node of doc.querySelectorAll('.top, main, bp-agility')) sizes?.observe(node);
  }

  return {
    /** Check page was pressed. */
    start() { acted = false; y = win.scrollY; },
    /** The check has ended. @param {() => void} write puts the result in its place */
    show(write) {
      const at = doc.activeElement;
      if (!acted && win.scrollY === y && (!at || at === doc.body || check?.contains(at))) return toResult(write);
      write();
      if (!over.isConnected) return;
      over.hidden = false;
      settle();
    },
  };
}
