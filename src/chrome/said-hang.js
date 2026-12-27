// In the row at the top of Agility's own page a message has the room between Redo and what stands to the right. What
// has no room there, and everything on a phone, hangs whole under the row (writing-page.css): in the air over the
// title, or, once the page has scrolled, over the text. It moves nothing and is never cut.
// But a hint nobody asked for, as how to begin or "Page not checked yet", doesn't hang from the row: there it would lie
// over the text for as long as it stands, and take the presses meant for it. It may take two lines beside the buttons,
// and without room for those it isn't drawn.

/** As high as the row's buttons, in rem. What is higher makes the row higher. */
const ROW = 2.25;
const high = (/** @type {Document} */ doc) => ROW
  * (parseFloat(doc.defaultView?.getComputedStyle(doc.documentElement).fontSize ?? '') || 16) + 1;

/** In one line, or in at most two as high as the buttons: over the style sheet, which keeps the row's words on one.
 * @param {HTMLElement} words @param {1 | 2} lines @returns {boolean} whether all of it has room so */
export function hintFits(words, lines) {
  words.style.setProperty('white-space', lines > 1 ? 'pre-line' : 'nowrap', 'important');
  Object.assign(words.style, { lineHeight: lines > 1 ? '1.25' : '', overflowWrap: 'normal' }); // never half a word
  return words.scrollWidth <= words.clientWidth && words.offsetHeight <= high(words.ownerDocument);
}

/** `data-own` on the place: it stands under the row whatever it says. `data-hang`: something hangs there now, "offers"
 * where a button comes with it.
 * @param {{ doc: Document, said: HTMLElement }} ctx `said`: the place for messages */
export function hangWhatIsLong({ doc, said }) {
  const win = doc.defaultView, line = /** @type {HTMLElement | null} */ (said.firstElementChild);
  if (!win?.MutationObserver || !line) return;
  line.style.gridTemplateColumns = 'minmax(0, 1fr)';
  const look = () => {
    said.removeAttribute('data-hang');
    line.style.visibility = '';
    const boxes = [...line.children].filter((box) => !(/** @type {HTMLElement} */ (box)).hidden);
    if (!boxes.some((box) => box.textContent?.trim())) return;
    const own = said.hasAttribute('data-own'), words = boxes.flatMap((box) => [...box.querySelectorAll('p')]);
    if (boxes.every((box) => box.hasAttribute('data-hint'))) {
      if (own) for (const { style } of words) {
        style.removeProperty('white-space');
        style.lineHeight = style.overflowWrap = '';
      } else {
        const whole = words.every((node) => (!node.textContent?.includes('\n') && hintFits(node, 1))
          || hintFits(node, 2));
        if (!whole) line.style.visibility = 'hidden';
        return;
      }
    }
    if (own || line.offsetHeight > high(doc) || words.some((node) => node.scrollWidth > node.clientWidth)) {
      said.dataset.hang = boxes.some((box) => box.querySelector('ui-button:not([hidden])')) ? 'offers' : '';
    }
  };
  // The panel writes what already stands there in every frame of a scroll. Taken off and put back each time,
  // `data-hang` gave the whole page new styles (`:has` in writing-page.css). So only what is new is looked at.
  // `data-kind`: what stands has larger letters than an answer.
  const watch = new win.MutationObserver((all) => {
    if (all.some(({ type, target, attributeName, oldValue }) => type !== 'attributes'
      || /** @type {Element} */ (target).getAttribute(attributeName ?? '') !== oldValue)) look();
  });
  watch.observe(line, { subtree: true, childList: true, characterData: true, attributeOldValue: true,
    attributeFilter: ['hidden', 'data-said', 'data-kind'] });
  watch.observe(said, { attributeOldValue: true, attributeFilter: ['data-own'] });
  if (win.ResizeObserver) new win.ResizeObserver(look).observe(said);
  look();
}
