// A tab of Agility's own page, whose server starts again with version numbers of its own, and another tab beside it.
import { deepEqual, equal } from 'node:assert/strict';
import { startDevServer } from '../scripts/dev.mjs';

/** @typedef {import('./own-page-undo.mjs').Tab} Tab */
export const FIRST = '1000';
const ELSEWHERE = /changed somewhere else/;
/** The server starts again, with the page it starts with. @param {Tab} tab @param {any} [check] checks the page */
export const again = (tab, check) => tab.restart(0, () => {},
  startDevServer(0, check, undefined, undefined, undefined, FIRST));
/** Another tab sends this. @param {string} path @param {any} body */
export async function other(path, body) {
  const res = await fetch(path, { method: path === '/api/reset' ? 'POST' : 'PUT', body: JSON.stringify(body) });
  equal(res.status, 200);
  return res.json();
}
/** The change is refused, and the server's page stays as it is. @param {Tab} tab @param {() => void} change */
export async function refused(tab, change) {
  const before = await tab.draft();
  change();
  await tab.says(ELSEWHERE);
  deepEqual(await tab.draft(), before);
}
export const headingOf = async (/** @type {Tab} */ tab) => (await tab.draft()).section.blocks[0].heading;
