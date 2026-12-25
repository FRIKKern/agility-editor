// Whether the author has scrolled the page away from the chosen block. A save's answer brings the block back when the
// page moved under it, and leaves the page alone when the author moved the page (block-inspector-row.js).
import { GHOST } from './inspector-low.js';

/** The room kept above a block brought in by its top, for its focus ring. */
export const RING = 16;

/** How long the page can stand still within one scroll of the author's, and while the scroll bar is held, in ms. */
const PAUSE = 200, ON_BAR = 2000;
const SCROLLS = /^( |Page(Up|Down)|Home|End|Arrow(Up|Down))$/;

/** Whether the page scrolls by the author's hand: a wheel, a finger, a scroll key or the scroll bar, until it has stood
 * still for a moment or something is pressed. Every other scroll is taken for the editor's or the browser's own, also
 * one of the author's that isn't known here, as by Find in page: the block then comes back.
 * @param {Window & typeof globalThis} win
 * @param {() => void} dropped runs when the phone takes a block, or its size handle, out of the author's hand, or the
 * window is left while it is there. Not at a drop: block-inspector-row.js hears of that itself
 * @returns {() => boolean} */
function byHand(win, dropped) {
  let on = false, pans = false, carried = false, pause = PAUSE, turn = 0;
  const stop = () => {
    on = false;
    turn++;
  };
  const goes = (ms = pause) => {
    on = true;
    pause = ms;
    const mine = ++turn, done = () => { if (mine === turn) on = false; };
    // A frame tells of its scroll first, so one that waited while the page was busy still counts.
    win.setTimeout(() => { if (win.requestAnimationFrame) win.requestAnimationFrame(done); else done(); }, pause);
  };
  const hear = (/** @type {string} */ type, /** @type {(event: any) => void} */ run, capture = true) =>
    win.addEventListener(type, run, { capture, passive: true });
  hear('wheel', () => goes(PAUSE));
  hear('pointerdown', ({ target, clientX }) => {
    const root = win.document.documentElement;
    pans = carried = false;
    stop();
    if (target === root && clientX >= root.clientWidth) goes(ON_BAR);
  });
  const drop = () => {
    if (!win.document.querySelector(GHOST)) return;
    carried = true;
    dropped();
  };
  // The window can be left first, and the block is let go then (pointer.js).
  hear('blur', ({ target }) => { if (target === win) drop(); });
  // The browser takes a finger that scrolls the page from it, and says so once. The phone says the same when it takes
  // one that carries a block, as for a call: that one scrolls nothing by itself.
  hear('pointercancel', ({ pointerType }) => {
    drop();
    if (carried || pointerType === 'mouse') return;
    pans = true;
    goes(PAUSE);
  });
  hear('touchmove', () => { if (pans) goes(PAUSE); });
  hear('keydown', stop);
  // Last of all: a key that the editor took scrolls nothing by itself.
  hear('keydown', ({ key, target, defaultPrevented }) => {
    if (!defaultPrevented && SCROLLS.test(key) && target.matches?.('body, [data-slot=agility-block]')) goes(PAUSE);
  }, false);
  hear('scroll', () => { if (on) goes(); }, false);
  return () => on;
}

/** The chosen block, where it stands in the window, and the room it has there.
 * @param {Window & typeof globalThis} win @param {{ selected: string[] } & HTMLElement} editor
 * @param {HTMLElement} aside the inspector
 * @param {boolean} [written] after a write: "Saving…" moves nothing, as on a phone it hangs over the text */
export function placeOf(win, editor, aside, written = false) {
  const [id, other] = editor.selected;
  if (!id || other) return;
  const node = /** @type {HTMLElement | undefined} */ ([...editor.querySelectorAll('[data-slot=agility-block]')]
    .find((block) => block instanceof win.HTMLElement && block.dataset.blockId === id));
  if (!node) return;
  const style = win.getComputedStyle(aside);
  const { top, bottom } = node.getBoundingClientRect();
  const sheet = style.position === 'sticky' && style.bottom !== 'auto';
  const end = sheet ? aside.getBoundingClientRect().top : win.innerHeight;
  // The bar's line of words can stand at the top of the window (said-place.js).
  const said = written ? win.document.querySelector('[data-slot=agility-said][data-hang]')?.clientHeight ?? 0 : 0;
  const from = (parseFloat(win.getComputedStyle(win.document.documentElement).scrollPaddingTop) || 0) - said;
  return { node, top, bottom, sheet, end, from };
}

/** Whether a block is out of the place it is brought to: whole in its room, or by its top when it is taller.
 * @param {ReturnType<typeof placeOf>} place */
function out(place) {
  if (!place) return false;
  const { top, bottom, end, from } = place;
  if (top >= from && bottom <= end) return false;
  return bottom - top + RING <= end - from || Math.abs(top - from - RING) > 1;
}

/** @param {Window & typeof globalThis} win @param {() => ReturnType<typeof placeOf>} place */
export function scrolledAway(win, place) {
  let away = false;
  /** Where the page stood when the block was last brought in, or the page last told of a scroll. That comes a frame
   * late, and says nothing new of a scroll that brought the block in. */
  let seen = win.scrollY;
  /** @type {(unlessHeld?: boolean) => void} */ let settle = () => {};
  const look = () => {
    // A sheet that grew at the page's end gives the room back as the page scrolls up. Measured before that, the block
    // would be under it. Under a press in it, it stands still until the click (inspector-sheet-press.js).
    settle(true);
    away = out(place());
  };
  /** The block was chosen, brought in or given a key: it's what the author is at, wherever it stands. */
  const here = () => {
    away = false;
    seen = win.scrollY;
  };
  const theirs = byHand(win, here);
  return {
    here,
    away() {
      // Not told of yet. The sheet hasn't heard either, so it's looked at again then.
      if (win.scrollY !== seen && (theirs() || away)) look();
      return away;
    },
    /** @param {(unlessHeld?: boolean) => void} fit sizes the sheet now. Its own listener comes first
     * (inspector-sheet-room.js). */
    follow(fit) {
      settle = fit;
      win.addEventListener('scroll', () => {
        if (win.scrollY === seen) return;
        // Another scroll never takes the author away from the block, but it can bring them back to it.
        if (theirs() || away) look();
        seen = win.scrollY;
      }, { passive: true });
    },
  };
}
