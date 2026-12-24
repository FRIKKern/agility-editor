// Whether the author has scrolled the page away from the chosen block. A save's answer brings the block back when the
// page moved under it, and leaves the page alone when the author moved the page (block-inspector-row.js).

/** The room kept above a block brought in by its top, for its focus ring. */
export const RING = 16;

/** The chosen block, where it stands in the window, and the room it has there.
 * @param {Window & typeof globalThis} win @param {{ selected: string[] } & HTMLElement} editor
 * @param {HTMLElement} aside the inspector */
export function placeOf(win, editor, aside) {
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
  const from = parseFloat(win.getComputedStyle(win.document.documentElement).scrollPaddingTop) || 0;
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
  /** Where the page stood when this was last looked at. The event of a scroll comes a frame late, and one that was
   * known of by then says nothing new. */
  let seen = win.scrollY;
  let settle = () => {};
  const look = () => {
    if (win.scrollY === seen) return;
    // A sheet that grew at the page's end gives the room back as the page scrolls up. Measured before that, the block
    // would be under it.
    settle();
    seen = win.scrollY;
    away = out(place());
  };
  return {
    /** The block was chosen, brought in or given a key: it's what the author is at, wherever it stands. */
    here() {
      away = false;
      seen = win.scrollY;
    },
    away() {
      look();
      return away;
    },
    /** @param {() => void} fit sizes the sheet now. Its own listener comes first (inspector-sheet-room.js). */
    follow(fit) {
      settle = fit;
      win.addEventListener('scroll', look, { passive: true });
    },
  };
}
