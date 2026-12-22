// The panel's form, opened from its line as an author does it, for tests about what is in the form. `openTab` and
// `openEditor` here are the usual ones, for an author who keeps the form open: Details is pressed as a block is chosen.
import { openTab as open } from '../src/element/chrome-harness.mjs';
import { openEditor as openPage } from './dev-editor-tab.mjs';

export const DETAILS = '[data-slot=agility-line-actions] ui-button[aria-label=Details] [data-slot=button]';
/** The row at the panel's foot: its line under the page, Apply's row in the column beside it. */
export const FOOT = '.inspector[data-line] [data-slot=agility-line-actions], '
  + '.inspector:not([data-line]) [data-slot=agility-block-actions]';
/** Runs in the page, once a block is chosen: opens the form if it is closed. Beside the page it is always open. */
export const OPEN_DETAILS = `(() => {
  const button = document.querySelector('${DETAILS}');
  if (button?.checkVisibility() && button.getAttribute('aria-expanded') !== 'true') button.click();
  return true;
})()`;

// After everything that listens for the choice has heard it.
const KEEP = `window.formKeptOpen ??= document.addEventListener('bp-agility:select',
  () => queueMicrotask(() => ${OPEN_DETAILS}), true) ?? true`;

/** Keeps the form open in this page and those the tab loads after it.
 * @template {{ send: (method: string, params?: object) => Promise<any>, evaluate: (code: string) => Promise<any> }} T
 * @param {T} tab @returns {Promise<T>} */
export async function keepFormOpen(tab) {
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: KEEP });
  await tab.evaluate(KEEP);
  return tab;
}
/** @param {Parameters<typeof open>} args */
export const openTab = async (...args) => keepFormOpen(await open(...args));
/** @param {Parameters<typeof openPage>} args */
export const openEditor = async (...args) => keepFormOpen(await openPage(...args));

/** Puts the caret in a field of the form, opened first.
 * @param {any} author text-owner-author.mjs @param {string} find */
export async function field(author, find) {
  await author.evaluate(OPEN_DETAILS);
  await author.field(find);
}

/** Presses Layout, which is in the form on a phone. @param {any} author text-owner-author.mjs */
export async function layout(author) {
  await author.evaluate(OPEN_DETAILS);
  await author.pressOn(`document.querySelector('[data-slot=agility-place-toggle] [data-slot=button]')`);
}
