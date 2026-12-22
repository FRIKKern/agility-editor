// View holds the preview widths, Grid guides and Canvas text, and is shut until the author presses it. A test that
// uses one of them opens it first, as the author does.
import { setTimeout as pause } from 'node:timers/promises';

export const VIEW = '[data-slot=agility-viewport-bar] > ui-button[aria-label^=View] [data-slot=button]';
const width = (/** @type {number} */ px) =>
  `[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${px}"]`;

/** @param {{ evaluate: (code: string) => Promise<any>, click: (selector: string) => Promise<unknown> }} tab */
export async function openView({ evaluate, click }) {
  const open = `document.querySelector(${JSON.stringify(VIEW)}).getAttribute('aria-expanded') === 'true'`;
  if (await evaluate(open)) return;
  await click(VIEW);
  for (let i = 0; i < 100 && !(await evaluate(open)); i++) await pause(20);
  if (!(await evaluate(open))) throw new Error('View did not open');
}

/** Picks a preview width, then presses View again so its tools don't lie over the canvas.
 * @param {Parameters<typeof openView>[0]} tab @param {number} px */
export async function pickWidth(tab, px) {
  await openView(tab);
  await tab.click(width(px));
  for (let i = 0; i < 100 && !(await tab.evaluate(`!!document.querySelector('[data-viewport="${px}"]:not([hidden])')`));
    i++) await pause(20);
  await tab.click(VIEW);
}
