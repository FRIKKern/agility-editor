// Room for the canvas in a window that is short for its text. 1440 × 900 px at 200 % text is 28em
// tall, as short as 720 × 450 px at 100 %: the header and the editor's bar took 775 of the 900 px, so
// the canvas started near the bottom. Under 40em (40 times the browser's text size, which media
// queries count in) the header does what it does under 600 px: its rows sit closer, and the surface
// status ("Showing the email.") is unseen but still read. Beside the summary at 768 px it left the
// counts a third of the row, five lines tall, and the docked preview under them no room above the
// inspector sheet. Width's tools start folded (viewport-bar.js). The canvas then starts in the
// window's top half; every control stays.
// The page has one stylesheet, so this sets inline styles, as the viewport mount does.

/** A window under 40em tall. */
export const SHORT = '(height < 40em)';
/** Room for Width's tools to sit in the editor's bar: 600 px wide and not short. */
export const ROOMY = '(width >= 600px) and (height >= 40em)';

/** index.html's under-600 px rule for the surface status, as inline styles. */
const UNSEEN = { position: 'absolute', 'inline-size': '1px', overflow: 'hidden', 'clip-path': 'inset(50%)' };

/**
 * Compacts the standalone header while the window is short, and lays it out as before once it is not.
 * @param {Document} doc
 */
export function headerRoom(doc) {
  const header = /** @type {HTMLElement | null} */ (doc.querySelector('.top'));
  const nav = /** @type {HTMLElement | null} */ (header?.querySelector('nav') ?? null);
  const short = doc.defaultView?.matchMedia?.(SHORT);
  if (!header || !nav || !short) return;
  const fit = () => {
    const on = short.matches;
    Object.assign(header.style, { paddingBlock: on ? '0.75rem' : '', rowGap: on ? '0.5rem' : '' });
    nav.style.gap = on ? '0.5rem' : '';
    const status = /** @type {HTMLElement | null} */ (nav.querySelector('[data-slot=agility-surface-status]'));
    for (const [key, value] of Object.entries(UNSEEN)) status?.style.setProperty(key, on ? value : '');
  };
  fit();
  short.addEventListener('change', fit);
}
