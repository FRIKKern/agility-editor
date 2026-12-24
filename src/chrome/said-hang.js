// In the row at the top of Agility's own page a message has the room between Redo and what stands to the right. What
// has no room there, and everything on a phone, hangs whole under the row (writing-page.css): in the air over the
// title, or, once the page has scrolled, over the text. It moves nothing and is never cut.

/** As high as the row's buttons, in rem. What is higher makes the row higher. */
const ROW = 2.25;

/** `data-own` on the place: it stands under the row whatever it says. `data-hang`: something hangs there now, "offers"
 * where a button comes with it.
 * @param {{ doc: Document, said: HTMLElement }} ctx `said`: the place for messages */
export function hangWhatIsLong({ doc, said }) {
  const win = doc.defaultView, line = /** @type {HTMLElement | null} */ (said.firstElementChild);
  if (!win?.MutationObserver || !line) return;
  line.style.gridTemplateColumns = 'minmax(0, 1fr)';
  const look = () => {
    said.removeAttribute('data-hang');
    const boxes = [...line.children].filter((box) => !(/** @type {HTMLElement} */ (box)).hidden);
    if (!boxes.some((box) => box.textContent?.trim())) return;
    const rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    const long = said.hasAttribute('data-own') || line.offsetHeight > ROW * rem + 1
      || boxes.some((box) => [...box.querySelectorAll('p')].some((node) => node.scrollWidth > node.clientWidth));
    if (long) said.dataset.hang = boxes.some((box) => box.querySelector('ui-button:not([hidden])')) ? 'offers' : '';
  };
  const watch = new win.MutationObserver(look);
  watch.observe(line, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'data-said'] });
  watch.observe(said, { attributeFilter: ['data-own'] });
  if (win.ResizeObserver) new win.ResizeObserver(look).observe(said);
  look();
}
