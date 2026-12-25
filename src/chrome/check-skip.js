// The first Tab stop after the canvas: "Go to Check page", at the top of the inspector. After writing a block the
// next step is often Check page, nine Tabs away through the inspector and History. One Tab from the canvas reaches
// this, and Enter puts focus on Check page in the header, so it is two key presses from any block.
// It is drawn only while it has focus, in its own row at the inspector's top: beside the canvas from 1660 px, in the
// sheet over the window's lower edge below that. So focus on it never scrolls the page away from the block, and it
// pushes the inspector's rows down rather than cover them. Its styles are inline, as layout.css and index.html are
// full.
import { createChromeButton } from './button.js';

export const CHECK_SKIP_LABEL = 'Go to Check page';
const CHECK = '#check [data-slot=button]';
// Unseen and outside the layout until focused: placed absolutely, it takes no room in the inspector's row. While the
// inspector itself is away (panel-away.js) this is still there, for Tab and for a screen reader.
const HIDDEN = {
  display: 'block', position: 'absolute', flex: '', inlineSize: '1px', blockSize: '1px', overflow: 'hidden',
  clipPath: 'inset(50%)', whiteSpace: 'nowrap', visibility: 'visible',
};
// A row of its own, the whole width, so the panels wrap under it.
const SHOWN = {
  display: 'block', position: 'static', flex: '0 0 100%', inlineSize: 'auto', blockSize: 'auto', overflow: 'visible',
  clipPath: 'none', whiteSpace: 'normal',
};

/**
 * Puts "Go to Check page" first in the inspector, which follows the editor. Call it once the block inspector has
 * joined. It is held, but still a Tab stop, while Check page is held (a save is running or failed). A press on it then
 * is one on Check page, which says why it waits and leads to what comes first (publish-why.js). It begins no check.
 * A page that is stored elsewhere has no check to go to, and gets no such button (standalone-shell.js).
 * @param {Document} doc @param {Element} inspector
 */
export function mountCheckSkip(doc, inspector) {
  const check = doc.getElementById('check');
  if (!check || check.hasAttribute('data-no-check')) return undefined;
  const { host, slot, setDisabled } = createChromeButton(doc, CHECK_SKIP_LABEL, () => {
    /** @type {HTMLElement | null} */ (doc.querySelector(CHECK))?.focus();
  });
  slot.addEventListener('click', () => {
    if (check.hasAttribute('disabled')) /** @type {HTMLElement | null} */ (doc.querySelector(CHECK))?.click();
  });
  // Enter that is still held down when the focus gets to Check page is no press on it.
  check.addEventListener('keydown', (event) => {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  }, true);
  host.id = 'check-skip';
  host.setAttribute('focusable-when-disabled', '');
  const show = (/** @type {boolean} */ seen) => Object.assign(host.style, seen ? SHOWN : HIDDEN);
  show(false);
  host.addEventListener('focusin', () => show(true));
  host.addEventListener('focusout', () => show(false));
  const follow = () => setDisabled(check.hasAttribute('disabled'));
  follow();
  new (doc.defaultView ?? globalThis).MutationObserver(follow).observe(check, { attributeFilter: ['disabled'] });
  inspector.prepend(host);
  return { host, slot };
}
