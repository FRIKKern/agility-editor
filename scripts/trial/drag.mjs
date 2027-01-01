// The trial of a drag from the open text out over the drawn paragraphs, in Chrome, Firefox and Safari with the mouse of
// WebDriver. Ends red if a case fails, or a browser did not run. Pictures and numbers: drag-trial-out/.
//   node scripts/trial/drag.mjs [Chrome|Firefox|Safari]...
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolveAsset } from '../lib/barkui-serve.mjs';
import { drag, FRAMED, ON, OUT, plain } from './cases.mjs';
import { CASES, PHOTO } from './page.mjs';
import { BROWSERS, startBrowser } from './webdriver.mjs';

// The dev server needs the locked packages. In CI they are installed here, as the repository's own run does it.
if (process.env.CI && !existsSync('node_modules')) {
  const done = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { stdio: 'inherit' });
  if (done.status !== 0) throw new Error(`npm ci ended with ${done.status ?? done.error?.message}`);
}
const TSC = ['node_modules/typescript/bin/tsc', '-p', 'jsconfig.json'];
const types = spawnSync(process.execPath, TSC, { stdio: 'inherit' });
if (types.status !== 0) throw new Error(`tsc ended with ${types.status ?? types.error?.message}`);
const { startDevServer } = await import('../dev.mjs');

/** @typedef {import('./cases.mjs').Browser} Browser */

/** A browser that takes longer is stopped, and what it did not get to has not passed. */
const MOST_MS = 260_000;
/** In one run Chrome's click for "up over two" gave no caret. Here the two first cases are run this many times more. */
const AGAIN = 10;
const PIER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 110" width="640" height="110">'
  + '<rect width="640" height="110" fill="#9cc3d5"/><rect y="64" width="640" height="14" fill="#6b4f3a"/></svg>';
const INNER = `<!doctype html><title>The app in a frame</title><body style="margin:0;background:#ddd">
<iframe id="app" src="${ON}" style="border:0;width:86vw;height:100vh;display:block"></iframe>`;

/** @param {string} name @param {string} origin */
async function tryBrowser(name, origin) {
  /** @type {any} */ const result = { name, version: 'did not run', cases: [], wrong: [] }, began = Date.now();
  /** @type {Browser | undefined} */ let browser;
  const note = (/** @type {string} */ what, /** @type {any} */ one) => {
    result.cases.push({ what, ...one });
    if (one.wrong.length) result.wrong.push(what);
    const { wrong, picture: _, ...numbers } = one;
    console.log(`${name} · ${what}: ${wrong.length ? `NO: ${wrong.join('; ')}` : 'ok'} ${JSON.stringify(numbers)}`);
  };
  try {
    browser = await startBrowser(name);
    result.version = browser.version;
    await browser.window(1280, 900);
    /** @type {[string, () => Promise<any>][]} */
    const runs = CASES.map((one) => [one.name, () => drag(/** @type {Browser} */ (browser), name, origin, one)]);
    runs.push(['click, drag in a line, on and off', () => plain(/** @type {Browser} */ (browser), name, origin)]);
    if (name === 'Chrome') for (let n = 1; n <= AGAIN; n++) for (const one of CASES.slice(0, 2)) {
      const again = { ...one, name: `${one.name} again ${n}` };
      runs.push([again.name, () => drag(/** @type {Browser} */ (browser), name, origin, again)]);
    }
    result.runs = runs.length;
    for (const [what, run] of runs) {
      try {
        if (Date.now() - began > MOST_MS) throw new Error(`did not run: ${MOST_MS / 1000} s were used`);
        note(what, await run());
      } catch (error) {
        note(what, { wrong: [String(error.message)] });
        await browser.letGo().catch(() => {});
      }
    }
  } catch (error) {
    result.wrong.push('the browser');
    result.why = String(error.message);
  } finally { await browser?.stop().catch(() => {}); }
  return result;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BROWSERS);
await mkdir(OUT, { recursive: true });
const server = await startDevServer(0, undefined, (assets, path) => path === FRAMED
  ? { type: 'text/html; charset=utf-8', body: Buffer.from(INNER) } : path === PHOTO
    ? { type: 'image/svg+xml', body: Buffer.from(PIER) } : resolveAsset(assets, path));
/** @type {any[]} */ const results = [];
try { for (const name of names) results.push(await tryBrowser(name, server.url)); } finally { await server.close(); }
const lines = results.map(({ name, version, runs, cases, wrong, why }) => {
  const yes = !wrong.length && cases.length === runs;
  const shown = cases.find((/** @type {any} */ one) => one.picture && Boolean(one.wrong.length) !== yes)?.picture;
  return `${name} (${version}): ${yes ? 'YES' : `NO, ${why ?? wrong.join(', ')}`}. Picture: ${shown ?? 'none'}`;
});
// What this can't tell, said each time the answer is read.
const UNKNOWN = `Not known from this: WebDriver's mouse is not a hand's. Its moves are few and exact, and are put
into the browser past the system: no tremble, no trackpad, no 60 to 120 moves a second. Time is counted from when the
page hears of a move. It can't leave the window: "outside the page" is outside a frame the app stands in, not past the
window's edge or over another app. Safari makes its own mouse events for the one window WebDriver drives, so the
system's hold on a pressed mouse, and its scrolling at the edge, were not tried there. The one case that
scrolls moves the page by script, not by a wheel or by the browser at its edge. Chrome ran without a window on the
screen.`;
await writeFile(`${OUT}/results.json`, JSON.stringify({ results, lines }, null, 1));
await writeFile(`${OUT}/answer.txt`, `${lines.join('\n')}\n\n${UNKNOWN}\n`);
console.log(`\n${UNKNOWN}\n\n${lines.join('\n')}`);
process.exitCode = lines.length && lines.every((line) => line.includes('): YES')) ? 0 : 1;
