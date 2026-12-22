// After a reload the browser puts the author back where they were, by itself: it did so while the page was still empty,
// so there was nowhere to go but the top. Here the canvas keeps the height it had until it is drawn again, and the
// browser finds its way. Nothing in this file scrolls the page.
// A picture above has no height until it arrives. Meanwhile the browser would hold on to whatever stands in the window
// too early (scroll anchoring) and end up elsewhere, so it lets go until the pictures are there, or until the author
// does something: from then on what they look at stays put.

const KEY = 'agility-canvas-height';
const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];

/** Call before the page is loaded: the browser looks for its place as it loads. @param {Document} doc
 * @param {HTMLElement} editor */
export function keepPlace(doc, editor) {
  const win = doc.defaultView;
  if (!win?.performance?.getEntriesByType) return;
  /** @type {{ wide: number, high: number } | null} */ let was = null;
  // A browser can refuse the page its storage: then it opens at the top.
  try { was = JSON.parse(win.sessionStorage.getItem(KEY) ?? 'null'); } catch { /* as a first visit */ }
  win.addEventListener('pagehide', () => {
    try {
      win.sessionStorage.setItem(KEY, JSON.stringify({ wide: win.innerWidth, high: editor.offsetHeight }));
    } catch { /* as above */ }
  });
  const [visit] = /** @type {PerformanceNavigationTiming[]} */ (win.performance.getEntriesByType('navigation'));
  // An address with a # names its own place, and another width gives the page another height.
  if (!was || was.wide !== win.innerWidth || win.location.hash || !/^(reload|back_forward)$/.test(visit?.type)) return;
  const root = doc.documentElement.style;
  const anchor = () => {
    root.removeProperty('overflow-anchor');
    for (const type of ACTS) win.removeEventListener(type, anchor, true);
  };
  editor.style.minBlockSize = `${was.high}px`;
  root.setProperty('overflow-anchor', 'none');
  for (const type of ACTS) win.addEventListener(type, anchor, { capture: true, passive: true });
  const drawn = () => {
    if (!editor.querySelector('[data-slot=agility-block]')) return;
    if ([...editor.querySelectorAll('img')].some(({ complete }) => !complete)) return;
    redrawn.disconnect();
    for (const type of ['load', 'error']) editor.removeEventListener(type, drawn, true);
    editor.style.minBlockSize = '';
    anchor();
  };
  const redrawn = new win.MutationObserver(drawn);
  redrawn.observe(editor, { childList: true, subtree: true });
  for (const type of ['load', 'error']) editor.addEventListener(type, drawn, true);
}
