// In the row at the top of Agility's own page a message has one line (writing-page.css), and little room is no reason
// to make the row higher. So it is cut short there, and a press on it opens the whole of it, beside where it stands.
// A screen reader has the whole of it from the page (said-place.js, said-fit.js).
import { keepsCaret } from '../canvas/end-text.js';

const WHOLE = 'Show the whole message';
/** Higher than this, in rem, a button has gone under the words it belongs to. */
const ROW = 2.5;

/** @param {{ doc: Document, said: HTMLElement }} ctx `said`: the place for messages */
export function offerWhole({ doc, said }) {
  const win = doc.defaultView, line = said.firstElementChild;
  if (!win?.MutationObserver || !line) return;
  const open = doc.createElement('button'), whole = doc.createElement('div');
  Object.assign(open, { type: 'button', title: WHOLE, hidden: true });
  open.dataset.slot = 'agility-said-open';
  open.setAttribute('aria-label', WHOLE);
  open.style.cssText = 'position:absolute;inset:-4px;border:0;background:none;cursor:pointer';
  // The browser opens it, and shuts it with Esc, a press elsewhere or the next one here.
  whole.setAttribute('popover', 'auto');
  whole.dataset.slot = 'agility-said-whole';
  whole.style.cssText = 'position:fixed;margin:0;box-sizing:border-box;max-inline-size:min(28rem, 100vw - 32px);'
    + 'padding:0.75rem 1rem;border:1px solid var(--ui-input);background:var(--ui-background);'
    + 'color:var(--ui-foreground);font-size:0.875rem;line-height:1.25rem';
  /** @type {any} */ (open).popoverTargetElement = whole;
  open.addEventListener('mousedown', keepsCaret);
  said.append(open, whole);
  /** @type {HTMLElement} */ (line).style.gridTemplateColumns = 'minmax(0, 1fr)';

  const words = () => /** @type {HTMLElement[]} */ ([...line.querySelectorAll('[data-fits] > p')])
    .filter((node) => node.textContent && node.getClientRects().length);
  /** What is offered with the words, as Undo reset, isn't cut: both hang under the row when they need more room. */
  const hang = () => {
    const offers = [...line.querySelectorAll('[data-fits]:not([hidden])')]
      .filter((box) => box.querySelector('ui-button:not([hidden])'));
    const rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    said.removeAttribute('data-hang');
    said.toggleAttribute('data-hang', !said.hasAttribute('data-own')
      && offers.some((box) => box.getBoundingClientRect().height > ROW * rem));
    return offers.length > 0;
  };
  let was = '';
  const look = () => {
    const offers = hang();
    const all = words(), wide = all.some((node) => node.scrollWidth > node.clientWidth);
    const now = all.map((node) => node.textContent).join(' ');
    if (now !== was && whole.matches(':popover-open')) /** @type {any} */ (whole).hidePopover();
    was = now;
    // On a phone, or hung under the row, nothing is cut.
    const cut = all.length > 0 && !offers && !said.hasAttribute('data-own') && (wide || all.some(({ dataset }) => dataset.said));
    if (open.hidden === cut) open.hidden = !cut;
    // The keyboard stops here only where a word is out of sight, not at a sentence that says the same in fewer.
    open.tabIndex = wide ? 0 : -1;
  };
  whole.addEventListener('beforetoggle', (event) => {
    if (/** @type {any} */ (event).newState !== 'open') return;
    whole.textContent = words().map((node) => node.textContent).join(' ');
    const { left, bottom } = said.getBoundingClientRect();
    whole.style.inset = `${Math.round(bottom + 8)}px auto auto ${Math.max(16, Math.round(left - 16))}px`;
  });
  new win.MutationObserver(look).observe(line, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'data-said'] });
  if (win.ResizeObserver) new win.ResizeObserver(look).observe(said);
}
