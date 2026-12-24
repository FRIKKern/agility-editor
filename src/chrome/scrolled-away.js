// Whether the author has scrolled the page away from the chosen block. A save's answer brings the block back when the
// page moved under it, and leaves the page alone when the author moved the page (block-inspector-row.js).

/** The room kept above a block brought in by its top, for its focus ring. */
export const RING = 16;

const BROUGHT = 'agility:brought';
/** Told by what scrolls the page to a block, after it did: that scroll is the editor's own, not the author's.
 * @param {Element | null | undefined} node the editor, or something in it */
export function brought(node) {
  const Kind = node?.ownerDocument.defaultView?.Event ?? Event;
  node?.dispatchEvent(new Kind(BROUGHT));
}

/** Scrolls the page down to bring the chosen block clear of what lies over it.
 * @param {Element} editor @param {number} top how far */
export function scrollToClear(editor, top) {
  if (!(top > 0)) return;
  editor.ownerDocument.defaultView?.scrollBy({ top, behavior: 'instant' });
  brought(editor);
}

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

/** @param {Window & typeof globalThis} win @param {HTMLElement} editor
 * @param {() => ReturnType<typeof placeOf>} place */
export function scrolledAway(win, editor, place) {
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
  editor.addEventListener(BROUGHT, here, true);
  return {
    here,
    away() {
      // Not told of yet. The sheet hasn't heard either, so it's looked at again then.
      if (win.scrollY !== seen) look();
      return away;
    },
    /** @param {(unlessHeld?: boolean) => void} fit sizes the sheet now. Its own listener comes first
     * (inspector-sheet-room.js). */
    follow(fit) {
      settle = fit;
      win.addEventListener('scroll', () => {
        if (win.scrollY === seen) return;
        look();
        seen = win.scrollY;
      }, { passive: true });
    },
  };
}
