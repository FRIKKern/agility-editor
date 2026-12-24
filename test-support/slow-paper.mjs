// The Paper app (examples/paper-consumer) in a real Chrome, as it is given to people who mount the editor in an app
// of their own, over a fake Barkpark. For slow-save.mjs.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { startTestChrome } from '../scripts/lib/chrome.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from './chrome-env.mjs';
import { until } from './dev-editor-tab.mjs';
import { service } from './field-flow-service.mjs';
import { storyPage } from './save-answers.mjs';

const ENV = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
const STATUS = `document.querySelector('#status')`;

/** @param {import('node:test').TestContext} t @param {(section: any) => void} edit changes the page before it opens */
export async function openPaper(t, edit) {
  const start = storyPage();
  edit(start.sections[0]);
  start.readingOrder = start.sections[0].blocks.map(({ id }) => id);
  const backend = service(start);
  let how = '';
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method !== 'POST' || !how) return backend.options.request(url, init);
    await sleep(600);
    // As Barkpark refuses a page that was changed elsewhere: its own number, and the version that is there now. A host
    // on the way may leave that version out.
    if (how.startsWith('409')) return Response.json({ error: { code: 'precondition_failed',
      details: { expected: 'a', ...how === '409' && { actual: 'b' } } } }, { status: 412 });
    return Response.json({ error: { message: 'No room' } }, { status: Number(how) });
  };
  const answer = paperHandler(ENV, /** @type {any} */ (request));
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || how !== 'lost') return answer(req, res);
    await sleep(600);
    req.socket.destroy();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  /** @type {Awaited<ReturnType<typeof openTab>> | undefined} */ let tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), sleep(2000, undefined, { ref: false })]); }
    finally { server.closeAllConnections(); server.close(); }
  });
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  tab = await openTab(port, { timeoutMs: 4000 });
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const { port: at } = /** @type {import('node:net').AddressInfo} */ (server.address());
  assert.equal((await send('Page.navigate', { url: `http://127.0.0.1:${at}/` })).errorText, undefined);
  const ready = () => until(() => evaluate(`document.readyState === 'complete' && ${STATUS}?.dataset.state === 'ready'`)
    .catch(() => false), 'the Paper app');
  await ready();
  return {
    ...tab, ready, path: '/config',
    draft: async () => ({ section: backend.page.sections[0] }),
    saving: () => evaluate(`${STATUS}.dataset.state === 'pending'`),
    resting: () => evaluate(`!['pending', 'dirty'].includes(${STATUS}.dataset.state)`),
    /** As on Agility's own page (slow-save.mjs). */
    refuse: async (/** @type {string} */ next) => { how = next; },
    /** What the app says of a save that didn't succeed. */
    said: () => evaluate(`!${STATUS}.hasAttribute('data-not-saved') ? ''
      : ${STATUS}.textContent.includes('Copy your words') ? 'conflict'
      : /changed elsewhere.* Press Save to try again, or copy your words/.test(${STATUS}.textContent)
      ? 'conflict, or try again' : 'failed'`),
  };
}
