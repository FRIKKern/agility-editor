// Agility's own page as a sheet to write on: the sheet fills the window, the tools are words on it, and one button at a
// time is filled, the next step. The look is writing-page.css; here is only what a style sheet can't know. An app
// that embeds the editor gets none of it.

/** Turns the look on, before anything is mounted.
 * @param {Document} doc */
export function layTheSheet(doc) {
  const root = doc.documentElement;
  root.dataset.sheet = '';
  // For the pictures only, until one of the two is chosen: ?top=one keeps the editor's bar away while nobody wants it.
  if (new URLSearchParams(doc.defaultView?.location.search).get('top') === 'one') root.dataset.top = 'one';
}

/** @param {Document} doc @param {HTMLElement} editor */
export function mountWritingPage(doc, editor) {
  const win = doc.defaultView, root = doc.documentElement;
  const header = /** @type {HTMLElement | null} */ (doc.querySelector('.top'));
  const bar = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-bar]'));
  if (!win || !header || !bar) return;
  const [check, publish] = ['#check', '[data-slot=agility-publish]'].map((part) =>
    /** @type {HTMLElement | null} */ (doc.querySelector(`${part} [data-slot=button]`)));
  // The next step alone is filled: Check page, and Publish request once this version has passed.
  const weigh = () => {
    const passed = !!publish && !publish.hasAttribute('data-disabled');
    if (check) check.dataset.variant = passed ? 'ghost' : 'solid';
    if (publish) publish.dataset.variant = passed ? 'solid' : 'ghost';
  };
  if (publish && win.MutationObserver) {
    new win.MutationObserver(weigh).observe(publish, { attributeFilter: ['data-disabled'] });
  }
  weigh();
  // The line under the bar, only while the page runs under it.
  const under = () => { bar.toggleAttribute('data-under', win.scrollY > 0 && bar.getBoundingClientRect().top <= 0); };
  win.addEventListener('scroll', under, { passive: true });
  // The sheet goes to the bottom of the window, whatever the header takes.
  const lay = () => {
    root.style.setProperty('--sheet-top', `${header.offsetHeight}px`);
    under();
  };
  if (win.ResizeObserver) new win.ResizeObserver(lay).observe(header);
  lay();
  // With one row at the top: the bar is wanted when the mouse comes near where it stands.
  const near = (/** @type {PointerEvent} */ event) => {
    const { top, bottom } = bar.getBoundingClientRect(), y = event.clientY;
    bar.toggleAttribute('data-wanted', event.pointerType === 'mouse' && y >= Math.min(0, top) && y <= bottom + 16);
  };
  if (root.dataset.top === 'one') {
    const mouse = win.matchMedia?.('(hover: hover)');
    const hands = () => { root.toggleAttribute('data-mouse', !!mouse?.matches); };
    mouse?.addEventListener('change', hands);
    hands();
    doc.addEventListener('pointermove', near, { passive: true });
    root.addEventListener('pointerleave', () => { bar.removeAttribute('data-wanted'); });
  }
}
