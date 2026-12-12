// The Tab stop after the canvas: "Go to Check page". After writing a block the next step is often Check page, nine
// Tabs away through the inspector and History. One Tab from the canvas reaches this, and Enter puts focus on Check
// page in the header, so it is two key presses from any block. It is drawn only while it has focus, right under the
// canvas, in its own row: it pushes what follows down and covers nothing. Its styles are inline, as layout.css and
// index.html are full.
import { createChromeButton } from './button.js';

export const CHECK_SKIP_LABEL = 'Go to Check page';
const CHECK = '#check [data-slot=button]';
// Unseen and outside the layout until focused. Placed absolutely, it takes no row in the wide page's grid.
const HIDDEN = {
  display: 'block', position: 'absolute', inlineSize: '1px', blockSize: '1px', overflow: 'hidden',
  clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: '0',
};
// In its own row under the canvas, with room for its ring. Below 1660 px the inspector sheet can sit over the
// window's lower edge, and a Tab's own scroll leaves it there, so focus brings it into view above the sheet's 38dvh.
const SHOWN = {
  display: 'block', position: 'static', inlineSize: 'fit-content', blockSize: 'auto', overflow: 'visible',
  clipPath: 'none', whiteSpace: 'normal', margin: '0.75rem 1rem', scrollMarginBlock: '1rem 38dvh',
};

/**
 * Puts "Go to Check page" right after the editor, before the inspector. It is held, but still a Tab stop, while
 * Check page is held (a save is running or failed).
 * @param {Document} doc @param {Element} editor
 */
export function mountCheckSkip(doc, editor) {
  const check = doc.getElementById('check');
  if (!check) return undefined;
  const { host, slot, setDisabled } = createChromeButton(doc, CHECK_SKIP_LABEL, () => {
    /** @type {HTMLElement | null} */ (doc.querySelector(CHECK))?.focus();
  });
  host.id = 'check-skip';
  host.setAttribute('focusable-when-disabled', '');
  const show = (/** @type {boolean} */ seen) => Object.assign(host.style, seen ? SHOWN : HIDDEN);
  show(false);
  host.addEventListener('focusin', () => {
    show(true);
    host.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
  host.addEventListener('focusout', () => show(false));
  const follow = () => setDisabled(check.hasAttribute('disabled'));
  follow();
  new (doc.defaultView ?? globalThis).MutationObserver(follow).observe(check, { attributeFilter: ['disabled'] });
  editor.after(host);
  return { host, slot };
}
