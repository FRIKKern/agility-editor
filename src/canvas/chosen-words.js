// The words an address is written for stay marked while the small line has the focus (format-line.js). A browser takes
// its own marking away then, and its Custom Highlight can't reach the words in a textarea. So they are marked from
// above, outside the text: nothing of it is in the page, in what is stored or in what is copied.
const OVER = '.top, .inspector, [data-slot=agility-bar]';

/** @param {Document} doc */
export function chosenWords(doc) {
  const all = doc.createElement('div');
  all.dataset.slot = 'agility-chosen-words';
  all.setAttribute('aria-hidden', 'true');
  // See-through as a whole: where words with marks are drawn twice, they aren't darker.
  all.style.cssText = 'position:fixed;z-index:1;pointer-events:none;opacity:.25;forced-color-adjust:none';
  /** The text was moved, as when the page scrolls. @param {Element} box */
  function follow(box) {
    if (!all.isConnected) return;
    const { left, top } = box.getBoundingClientRect();
    Object.assign(all.style, { left: `${left}px`, top: `${top}px` });
    const over = [...doc.querySelectorAll(OVER)].map((each) => each.getBoundingClientRect());
    for (const part of /** @type {NodeListOf<HTMLElement>} */ (all.querySelectorAll('div'))) {
      const r = part.getBoundingClientRect();
      part.style.visibility = over.some((each) => each.left < r.right && each.right > r.left
        && each.top < r.bottom && each.bottom > r.top) ? 'hidden' : '';
    }
  }
  return {
    follow,
    /** @param {Element} box @param {DOMRect[]} lines where the words stand in the window */
    mark(box, lines) {
      const at = box.getBoundingClientRect();
      all.replaceChildren(...lines.filter(({ width, height }) => width && height).map((line) => {
        const part = doc.createElement('div');
        part.style.cssText = `position:absolute;left:${line.left - at.left}px;top:${line.top - at.top}px;`
          + `width:${line.width}px;height:${line.height}px;background:var(--ui-foreground)`;
        return part;
      }));
      (box.closest('bp-agility') ?? doc.body).append(all);
      follow(box);
    },
    clear() { all.remove(); },
  };
}
