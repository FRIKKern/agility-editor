// For a measurement, never merged (scripts/measure-scroll.mjs). Each frame the page draws while it scrolls, and where
// the label field, Apply and the panel stand in it. What it asks for is asked after the frame is drawn, when nothing
// waits to be laid out.

/** Runs in the page, after press-recorder.mjs. */
function frames() {
  if (window.top !== window) return;
  const page = /** @type {any} */ (window), { ms, px, LABEL } = page.pressKit;
  const APPLY = '.inspector ui-button[aria-label=Apply] [data-slot=button]';
  const topOf = (selector) => px(document.querySelector(selector)?.getBoundingClientRect().top ?? NaN);
  /** Tells every frame until the page is scrolled to `stopAt`, or `after` ms after it left its top, or for `most` ms.
   * A row: when the frame began, when it was drawn, scrollY, the label's top, Apply's top, the panel's height. */
  page.pressPass = (name, { stopAt = -1, after = Infinity, most }) => new Promise((done) => {
    const rows = [], began = performance.now();
    let left = Infinity, over = false;
    performance.mark(`pass ${name}`);
    const turn = (at) => {
      if (over) return;
      requestAnimationFrame(turn);
      setTimeout(() => {
        if (over) return;
        const now = performance.now(), y = px(scrollY);
        rows.push([px(at), ms(), y, topOf(LABEL), topOf(APPLY),
          /** @type {HTMLElement} */ (document.querySelector('.inspector')).offsetHeight]);
        if (y > 0) left = Math.min(left, now);
        over = y <= stopAt || now - left >= after || now - began >= most;
        if (!over) return;
        performance.mark(`end ${name}`);
        done(rows);
      });
    };
    requestAnimationFrame(turn);
  });
}

export const FRAMES = `(${frames})();`;
