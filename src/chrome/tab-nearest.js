// A Tab onto a control outside the window lets the browser centre it. Beside the inspector column (1660 px and wider)
// Tab from Delete block goes to Field name in the details, and the page jumped well past it to centre it. Here the
// page goes back to where it was when Tab went down, and the control is brought just into view (`nearest`).
// Below the column the bottom sheet can be pinned, and a control at the window's lower edge would sit under it, so
// the browser's own scroll stays there. The inspector column and the canvas scroll their own controls. What stays at
// the window's top, as the row on Agility's own page, covers a control as the edge itself does.
import { topRoom } from './calm-bar.js';

/** @param {Document} doc */
export function mountTabNearest(doc) {
  const win = doc.defaultView;
  if (!win) return;
  /** @type {[number, number] | null} where the page was when Tab went down */
  let from = null;
  doc.addEventListener('keydown', (event) => { from = event.key === 'Tab' ? [win.scrollX, win.scrollY] : null; }, true);
  doc.addEventListener('keyup', () => { from = null; }, true);
  doc.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!from || !(target instanceof win.HTMLElement)) return;
    const [x, y] = from;
    from = null;
    const main = target.closest('main');
    if (!main || target.closest('.inspector, bp-agility') || win.getComputedStyle(main).display !== 'grid') return;
    // The browser may have scrolled already: start again from where the page was.
    if (win.scrollX !== x || win.scrollY !== y) win.scrollTo({ left: x, top: y, behavior: 'instant' });
    const { top, bottom } = target.getBoundingClientRect();
    if (top >= topRoom(win) && bottom <= win.innerHeight) return;
    // With room for its ring, as the Proof result has.
    const margin = target.style.scrollMarginBlock;
    target.style.scrollMarginBlock = '1rem';
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    target.style.scrollMarginBlock = margin;
  });
}
