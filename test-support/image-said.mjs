// The page tries the web address of a chosen picture again, and says when it doesn't load, as soon as the network has
// given up. That takes as long as it takes. Where the words have no room in the row at the top they hang under it, and
// an open Email or Terminal goes down to make room. So a test that then presses in the preview waits for them first.
import { LOAD_ERROR } from '../src/chrome/image-file.js';

const FIELD = '[data-slot=agility-block-inspector] ui-field:has([name=src])';
// The panel's form has the words first. Shut, it lets the row say them.
const SAID = `(() => {
  const has = (node) => !!node?.textContent.includes(${JSON.stringify(LOAD_ERROR)});
  const problem = [...document.querySelectorAll('${FIELD} [role=alert]')].find(has);
  const row = [...document.querySelectorAll('[data-slot=agility-said-line] p')].find(has);
  return { chosen: document.querySelector('bp-agility').selected.join(), panel: !!problem,
    seen: !!problem?.checkVisibility() || !!row?.checkVisibility(),
    row: document.querySelector('[data-slot=agility-said-line]')?.textContent.trim().slice(0, 120) };
})()`;

/** Waits until the page says, where it is seen, that the chosen picture doesn't load.
 * @param {{ evaluate: (expression: string) => Promise<any> }} tab @param {number} [timeoutMs] */
export async function imageSaid({ evaluate }, timeoutMs = 15000) {
  for (const end = Date.now() + timeoutMs; ;) {
    const now = await evaluate(SAID);
    if (now.panel && now.seen) return;
    if (Date.now() >= end) {
      throw new Error(`Waited ${timeoutMs} ms for the page to say that the chosen picture doesn't load: ${
        JSON.stringify(now)}`);
    }
    await evaluate('new Promise((done) => requestAnimationFrame(() => done()))');
  }
}
