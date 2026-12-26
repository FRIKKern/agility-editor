// How high the bar's line is where it is shown over the page (said-in-sight.js). It has a most, and scrolls inside
// itself where its words need more. Where the top and the bottom of what the author sees would both have it over what
// they write in, or over a button with the focus, it is only as high as there is room beside that.

/** @typedef {import('./seen-part.js').Box} Box */
const PRESSED = 'ui-button, button, a[href]';

/** @param {HTMLElement} line @param {number} air round it, in px */
export function sizeOf(line, air) {
  let cap = 0, height = 0, tight = 0; // `tight`: its most beside what is written, else 0
  const presses = (/** @type {string} */ how) => {
    for (const node of /** @type {NodeListOf<HTMLElement>} */ (line.querySelectorAll(PRESSED))) {
      node.style.pointerEvents = how;
    }
  };
  const size = (/** @type {number} */ most) => {
    line.style.maxHeight = `${most}px`;
    // Presses go through it, but for its own buttons, or where it must be scrolled.
    const full = line.scrollHeight > most;
    Object.assign(line.style, { overflow: full ? 'auto' : 'visible', pointerEvents: full ? 'auto' : 'none' });
  };
  return {
    /** It goes back to its place. */
    free() {
      tight = 0;
      presses('');
    },
    /** @param {number} most in px @returns {{ width: number, height: number }} what it takes at that most. It is not
     * made higher for that: it would lose how far the author has scrolled it. */
    within(most) {
      cap = most;
      size(tight || cap);
      presses('auto');
      const box = line.getBoundingClientRect();
      height = tight ? Math.min(line.scrollHeight, cap) : box.height;
      return { width: box.width, height };
    },
    /** Where it goes. Without room for a line beside `box` it is one line, at the end it is at, and `over` the box.
     * @param {Box | null} box what it would cover at both ends @param {number} head its top at the top
     * @param {number} foot and at the bottom @param {boolean} low whether it is at the bottom */
    beside(box, head, foot, low) {
      const was = tight, end = foot + height;
      let over = false;
      tight = 0;
      if (box) {
        const above = box.top - air - head, below = end - air - box.bottom;
        const letter = line.ownerDocument.defaultView?.getComputedStyle(line).fontSize ?? '';
        const one = (parseFloat(letter) || 14) * 20 / 14; // a line is 20 px for letters of 14 (said-place.js)
        tight = Math.max(above, below, one);
        over = Math.max(above, below) < one;
        if (!over) low = below > above;
      }
      if (tight !== was) size(tight || cap);
      return { low, over, top: !low ? head : tight ? end - Math.min(tight, height) : foot };
    },
  };
}
