// A Tab onto a control outside the window lets the browser centre it. Beside the inspector column (1660 px and wider)
// Tab from Delete block goes to Field name in the details, and the page jumped about 550 px to centre it. Here the
// control is first brought just into view (`nearest`), before the browser scrolls: then it needs no more scroll.
// Below the column the bottom sheet can be pinned, and a control at the window's lower edge would sit under it, so
// the browser's own scroll stays there. The inspector column and the canvas scroll their own controls.

/** @param {Document} doc */
export function mountTabNearest(doc) {
  const win = doc.defaultView;
  if (!win) return;
  let tabbing = false;
  doc.addEventListener('keydown', (event) => { tabbing = event.key === 'Tab'; }, true);
  doc.addEventListener('keyup', () => { tabbing = false; }, true);
  doc.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!tabbing || !(target instanceof win.HTMLElement)) return;
    tabbing = false;
    const main = target.closest('main');
    if (!main || target.closest('.inspector, bp-agility') || win.getComputedStyle(main).display !== 'grid') return;
    const { top, bottom } = target.getBoundingClientRect();
    if (top >= 0 && bottom <= win.innerHeight) return;
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
}
