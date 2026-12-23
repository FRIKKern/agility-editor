// One dev server and one owned Chrome for a dev-* file that walks the starting page in several looks: a width, a
// scheme and a text size. Each look loads a fresh or supplied page. Teardown stops everything it starts, even
// when the test fails or times out. With AGILITY_EVIDENCE_DIR set, `shot` saves <name>-<look>.png there.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { startDevServer } from '../scripts/dev.mjs';
import { startTestChrome, stopOwnedChrome } from '../scripts/lib/chrome.mjs';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { ciFont } from './chrome-env.mjs';

/** What fades has faded. */
const AT_REST = `Promise.all(document.getAnimations().filter((one) => one instanceof CSSTransition)
  .map((one) => one.finished.catch(() => {}))).then(() => true)`;
export const EDITOR = 'document.querySelector("bp-agility")';
/** Phone at 200 % text and desktop, light and dark: [width, frame, scheme, font size]. */
/** @type {[number, string, 'light' | 'dark', number][]} */
export const LOOKS = [[390, 'compact', 'light', 32], [390, 'compact', 'dark', 32], [1440, 'wide', 'light', 16],
  [1440, 'wide', 'dark', 16]];
/** A look's name in test titles and shots: "390-200-dark", "1440-light". */
export const lookName = (/** @type {(typeof LOOKS)[number]} */ [width, , scheme, font]) =>
  `${width}${font === 32 ? '-200' : ''}-${scheme}`;

/** @param {import('node:test').TestContext} t @param {() => object} [start] the page the server opens with
 * @param {boolean} [mouse] whether there is one: Chrome without a window says that there is only touch */
export async function devLooks(t, start, mouse = false) {
  const port = await freePort();
  assert.ok(port > 18000 && port !== 8792 && port !== 8793);
  const server = await startDevServer(0, undefined, undefined, undefined, start);
  /** @type {number | undefined} */ let pid;
  /** @type {Awaited<ReturnType<typeof openTab>> | undefined} */ let tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port, { mouse });
  assert.ok(pid, 'the test owns Chrome');
  tab = await openTab(port);
  const { evaluate, send } = tab;
  await ciFont(send);
  // A failed save asks "Leave page?" on the next navigation; a look never waits on that prompt.
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',
    { source: "addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true)" });
  /** @param {string} condition */
  const wait = async (condition, ms = 15000) => {
    for (const end = Date.now() + ms; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      assert.ok(Date.now() < end, `${condition} never held`);
    }
  };
  const still = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  /** Waits for the save an edit started: a new revision, and the editor editable again. */
  const saved = async (/** @type {string} */ was) => wait(`${EDITOR}.rev !== '${was}' && !${EDITOR}.readOnly`);
  const draft = async () => (await fetch(new URL('/api/draft', server.url))).json();
  let look = '';
  /** @param {(typeof LOOKS)[number]} at @param {ReturnType<typeof createM1Page> | null} [section] null: the page the
   * server has */
  const open = async (at, section = createM1Page()) => {
    const [width, frame, scheme, font] = at;
    look = lookName(at);
    await send('Page.navigate', { url: 'about:blank' });
    await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 900, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    const body = JSON.stringify({ section, fields: [] });
    if (section) assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
    assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false && ${EDITOR}.frame === '${frame}'`);
    await evaluate('document.fonts.ready.then(() => true)');
  };
  const shot = async (/** @type {string} */ name) => {
    await still();
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    await evaluate(AT_REST);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}-${look}.png`), Buffer.from(data, 'base64'));
  };
  const sideways = () => evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth');
  return { ...tab, server, wait, still, saved, draft, open, shot, sideways };
}
