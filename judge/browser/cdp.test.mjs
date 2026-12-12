// The judge's tab opener refuses on a machine marked no-browser, before it fetches anything from a DevTools port.
// Both markers are faked (scripts/lib/chrome.test.mjs does the same), so this passes on any machine.
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { files } from '../../scripts/lib/files.mjs';
import { NO_BROWSER_MARKERS } from '../../scripts/lib/no-browser.mjs';
import { openPage } from './cdp.mjs';

const root = new URL('../../', import.meta.url).pathname;

test('openPage refuses on a marked machine before it opens a tab on a Chrome already there', async (t) => {
  const real = fs.existsSync;
  const exists = t.mock.method(fs, 'existsSync', (p) => NO_BROWSER_MARKERS.includes(p) || real(p));
  syncBuiltinESMExports();
  t.after(() => { exists.mock.restore(); syncBuiltinESMExports(); });
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('fetch reached on a marked machine'); });
  await assert.rejects(openPage(1), (/** @type {any} */ e) => e.code === 'FLEET_NO_BROWSER'
    && /^Nettleseren startes ikke her/.test(e.message));
  assert.equal(fetch.mock.callCount(), 0);
});

// A new DevTools tab is a window on a Chrome that may not be ours. Files outside judge/ have their own fence.
test('every judge/ file that opens a DevTools tab calls the no-browser guard', () => {
  const read = (/** @type {string} */ f) => readFileSync(root + f, 'utf8');
  const openers = files(root).filter((f) => /^judge\/.*\.m?js$/.test(f) && f !== 'judge/browser/cdp.test.mjs'
    && read(f).includes('/json/new'));
  assert.ok(openers.includes('judge/browser/cdp.mjs'), 'the fence found no tab opener, so it fences nothing');
  assert.deepEqual(openers.filter((f) => !read(f).includes('assertBrowserAllowed(')), []);
});
