// A picture that doesn't come, in the case of a press on a panel control right after a save: the case says what the
// page had, what was stored, and what became of the requests for the picture (test-support/text-owner-picture.mjs).
import { deepEqual, equal, match, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { pictures, shown } from '../test-support/text-owner-picture.mjs';
import { soon } from '../test-support/text-owner-order.mjs';

/** A page with this in it, and what the server has stored. @param {string} html @param {any[]} blocks */
function page(html, blocks) {
  const { window } = new JSDOM(html, { runScripts: 'outside-only' });
  // A browser hands its values over as JSON.
  return { window, evaluate: async (/** @type {string} */ code) => JSON.parse(JSON.stringify(window.eval(code))),
    server: { stored: async () => ({ blocks }) } };
}
const missed = async (/** @type {any} */ a, /** @type {any} */ host, when = {}) => {
  /** @type {any} */ let error;
  await rejects(shown(a, host, when, 100), (/** @type {any} */ is) => { error = is; return true; });
  equal(error.message, 'Timed out waiting for the picture');
  return error.saw;
};

test('it says which picture the page has, what is stored, and what became of each request', async () => {
  const host = await pictures();
  try {
    await (await fetch(host.src)).text();
    host.hold();
    const stop = new AbortController(), cut = fetch(host.src, { signal: stop.signal }).catch(() => {});
    ok(await soon(() => host.asked === 1));
    stop.abort();
    await cut;
    const waits = fetch(host.src).then((res) => res.text());
    ok(await soon(() => host.asked === 2 && host.told().last[1].end !== 'no answer yet'));
    const a = page('<img src="/old.svg" style="display: none">', [{ id: 'p1' }, { id: 'photo', src: host.src }]);
    // jsdom loads no pictures. In a browser one that failed is complete.
    Object.defineProperty(a.window.document.images[0], 'complete', { value: true });
    const { requests, ...saw } = await missed(a, host, { round: 3 });
    deepEqual(saw, { round: 3, wanted: host.src, stored: host.src,
      images: [{ src: '/old.svg', width: 0, complete: true, hidden: true }] });
    equal(requests.count, 3);
    deepEqual(requests.last.map(({ held, end }) => [held, end]),
      [[false, 'answered 200'], [true, 'cut off before its answer'], [true, 'no answer yet']]);
    ok(requests.last.every(({ msAgo }) => msAgo >= 0));
    host.letGo();
    match(await waits, /^<svg/);
    ok(await soon(() => host.told().last[2].end === 'answered 200'));
  } finally { host.close(); }
});

test('only the last six requests are told of, and how many there were', async () => {
  const host = await pictures();
  try {
    for (let i = 0; i < 8; i++) await (await fetch(host.src)).text();
    equal(host.told().count, 8);
    equal(host.told().last.length, 6);
  } finally { host.close(); }
});

test('a page or a server that gives no answer never hides that the picture did not come', async () => {
  const host = { src: 'http://127.0.0.1:1/picture.svg', told: () => ({ count: 0, last: [] }) };
  let asked = 0;
  const saw = await missed({ evaluate: async (/** @type {string} */ code) => {
    if (code.endsWith('> 0')) return asked++ < 0;
    throw new Error('the tab is gone');
  }, server: { stored: async () => { throw new Error('closed'); } } }, host);
  equal(saw.images, 'can\'t be asked: the tab is gone');
  equal(saw.stored, 'can\'t be asked: closed');
  equal((await missed(page('', [{ id: 'photo' }]), host)).stored, 'no picture');
});

test('a picture that is there is not waited for', async () => {
  const src = 'http://127.0.0.1:1/picture.svg', a = page(`<img src="${src}">`, []);
  Object.defineProperty(a.window.document.images[0], 'naturalWidth', { value: 800 });
  await shown(a, { src, told: () => { throw new Error('not asked for'); } }, {}, 100);
});
