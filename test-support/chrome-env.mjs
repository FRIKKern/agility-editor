// Chrome's port is picked outside the ephemeral range, so nothing started on port 0 takes it first (chrome.mjs).
export { freePort } from '../scripts/lib/chrome.mjs';

/** Points CHROME at `path` for one test and restores the previous value after it. */
export function useChrome(/** @type {import('node:test').TestContext} */ t, /** @type {string} */ path) {
  const previous = process.env.CHROME;
  process.env.CHROME = path;
  t.after(() => {
    if (previous === undefined) delete process.env.CHROME;
    else process.env.CHROME = previous;
  });
}

// CI's Ubuntu Chrome draws sans text wider than a Mac does, so a layout test can fail on CI only. With CI_FONT=1 every
// page the Chrome harnesses open gets Verdana, which matches CI's geometry on a Mac (888.75 px in #413).
// Monospace text (pre, code, kbd, samp) keeps its font: Verdana there would widen a Terminal frame CI draws in mono.
export const CI_FONT_CSS = ':not(pre, pre *, code, code *, kbd, samp){font-family:Verdana !important}';

/**
 * With CI_FONT=1, styles each new document of the tab with CI_FONT_CSS once its DOM is parsed. Call before navigating.
 * @param {(method: string, params?: object) => Promise<unknown>} send
 */
export async function ciFont(send, env = process.env) {
  if (env.CI_FONT !== '1') return false;
  const css = JSON.stringify(CI_FONT_CSS);
  await send('Page.enable'); // without it Chrome never runs the script
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style'); s.textContent = ${css}; document.head.append(s); });` });
  return true;
}
