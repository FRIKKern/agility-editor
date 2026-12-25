// FOR LOOKING ONLY, NEVER MERGED. What an author sees when the bar speaks out of sight, as JPEG in the CI log.
import { ok } from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { findChrome, startTestChrome } from '../scripts/lib/chrome.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from './chrome-env.mjs';
import { EDITOR, until } from './dev-editor-tab.mjs';
import { devLooks, lookName } from './dev-looks.mjs';
import { longArticle } from './long-article.mjs';

const REST = 'new Promise((done) => setTimeout(done, 500))';
/** A picture of the window in the log, as `PICTURE <name> <n>/<of> <base64>`. Node's own report writes a diagnostic
 * whole; what a test prints itself can be cut in the middle of a line.
 * @param {import('node:test').TestContext} t @param {(method: string, params?: any) => Promise<any>} send
 * @param {string} name */
async function picture(t, send, name) {
  let data = '';
  for (const quality of [60, 45, 30]) {
    ({ data } = await send('Page.captureScreenshot', { format: 'jpeg', quality }));
    if (data.length <= 82000) break; // 60 KB
  }
  const parts = data.match(/.{1,19000}/g) ?? [];
  parts.forEach((part, i) => t.diagnostic(`PICTURE ${name} ${i + 1}/${parts.length} ${part}`));
}
/** As on main: the line has no top layer, so it is never lifted. */
const AS_MAIN = `(() => { const real = HTMLElement.prototype.showPopover;
  Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, get() {
    return this.dataset.slot === 'agility-said-line' ? undefined : real; } }); })()`;

const PANE = `(() => { const top = document.createElement('div'), main = document.querySelector('main');
  document.querySelector('header').hidden = document.querySelector('#publish').hidden = true;
  top.innerHTML = '<button>Back</button><b>My app</b><button>Save</button>';
  top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;block-size:64px;'
    + 'padding-inline:16px;background:#1d3557;color:white';
  document.body.prepend(top);
  Object.assign(document.body.style, { boxSizing: 'border-box', blockSize: '100vh', marginBlock: '0', padding: '0',
    display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden' });
  Object.assign(main.style, { overflow: 'auto', padding: '16px', minWidth: '0' }); })()`;

/** @param {{ say: string, look: string }} what runs in the page: says something, and tells where it is seen */
export function saidPictures({ say, look }) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`pictures: Email open on the own page, ${scheme}`, { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const page = await devLooks(t), { send, evaluate, click } = page;
      /** @type {Parameters<typeof page.open>[0]} */ const at = [390, 'compact', scheme, 32];
      for (const when of ['before', 'after']) {
        const { identifier } = when === 'before'
          ? await send('Page.addScriptToEvaluateOnNewDocument', { source: AS_MAIN }) : { identifier: '' };
        await page.open(at, longArticle(3));
        await click('#more button');
        await click('[data-slot=agility-surface-bar] [value=email]');
        await evaluate(REST);
        await evaluate(say.replace('/editor/', '/src/'));
        await evaluate(REST);
        t.diagnostic(`${when} ${JSON.stringify(await evaluate(look))}`);
        await picture(t, send, `a-email-${lookName(at)}-${when}`);
        if (identifier) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      }
    });
  }

  for (const [name, width, height, size, pane] of /** @type {[string, number, number, number, boolean][]} */ ([
    ['b-scrolled-390-200', 390, 844, 32, false], ['c-pane-390-200', 390, 844, 32, true],
    ['c-pane-1440', 1440, 900, 16, true], ['d-scrolled-1440', 1440, 900, 16, false]])) {
    test(`pictures: an app, ${name}`, { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const server = createServer(paperHandler({}));
      await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
      t.after(() => { server.closeAllConnections(); server.close(); });
      const port = await freePort();
      ok(await startTestChrome(t, port, { mouse: width > 600 }), 'the test owns Chrome');
      const tab = await openTab(port), { evaluate, send } = tab;
      t.after(() => tab.close());
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
      const { port: on } = /** @type {import('node:net').AddressInfo} */ (server.address());
      await send('Page.navigate', { url: `http://127.0.0.1:${on}/` });
      await until(() => evaluate(`document.querySelector('#status')?.dataset.state === 'ready'
        && document.readyState === 'complete'`).catch(() => false), 'Paper', 30000);
      await evaluate(`void (${EDITOR}.section = ${JSON.stringify(longArticle(4))})`);
      if (pane) await evaluate(PANE);
      await evaluate(REST);
      await evaluate(`${pane ? "document.querySelector('main')" : 'window'}.scrollTo(0, 1500)`);
      await evaluate(REST);
      await evaluate(say);
      await evaluate(REST);
      t.diagnostic(JSON.stringify(await evaluate(look)));
      await picture(t, send, name);
    });
  }
}
