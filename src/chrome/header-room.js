// Room for the canvas in a window that is short for its text. 1440 × 900 px at 200 % text is 28em
// tall, as short as 720 × 450 px at 100 %: the header and the editor's bar took 775 of the 900 px, so
// the canvas started near the bottom. Under 40em (40 times the browser's text size, which media
// queries count in) the header does what it does under 600 px: no tagline, and its rows sit closer.
// View's tools start folded (viewport-bar.js). The canvas then starts in the window's top half. The
// tagline is the only words that go; every control stays.
// The page has one stylesheet, so this sets inline styles, as the viewport mount does.

/** A window under 40em tall. */
export const SHORT = '(height < 40em)';
/** Room for View's tools to sit in the editor's bar: 600 px wide and not short. */
export const ROOMY = '(width >= 600px) and (height >= 40em)';

/**
 * Compacts the standalone header while the window is short, and lays it out as before once it is not.
 * @param {Document} doc
 */
export function headerRoom(doc) {
  const header = /** @type {HTMLElement | null} */ (doc.querySelector('.top'));
  const nav = /** @type {HTMLElement | null} */ (header?.querySelector('nav') ?? null);
  const tagline = /** @type {HTMLElement | null} */ (header?.querySelector(':scope > div > p') ?? null);
  const short = doc.defaultView?.matchMedia?.(SHORT);
  if (!header || !nav || !short) return;
  const fit = () => {
    const on = short.matches;
    Object.assign(header.style, { paddingBlock: on ? '0.75rem' : '', rowGap: on ? '0.5rem' : '' });
    nav.style.gap = on ? '0.5rem' : '';
    if (tagline) tagline.style.display = on ? 'none' : '';
  };
  fit();
  short.addEventListener('change', fit);
}
