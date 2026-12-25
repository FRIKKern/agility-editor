// The Paper app when a file it needs is lost, and what the text-owner cases say of a page that never opens. No browser:
// the same with a real one is scripts/dev-paper-opening.test.mjs.
import { deepEqual, equal, match } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { front, listen } from '../test-support/text-owner-front.mjs';
import { books } from '../test-support/text-owner-opening.mjs';

const PAGE = readFileSync(new URL('../examples/paper-consumer/index.html', import.meta.url), 'utf8');
const LOST = 'The editor didn’t open. Reload this page to try again.';

/** The page as it stands before app.js has run. @param {import('node:test').TestContext} t */
function page(t) {
  const { window } = new JSDOM(PAGE, { runScripts: 'dangerously' });
  t.after(() => window.close());
  const status = window.document.querySelector('#status');
  return { window, status, now: () => [status.textContent, status.dataset.state] };
}

test('Paper says so when app.js or a file it needs is lost', (t) => {
  const { window, now } = page(t);
  deepEqual(now(), ['Opening…', undefined]);
  window.document.querySelector('script[type=module][src="/app.js"]').dispatchEvent(new window.Event('error'));
  deepEqual(now(), [LOST, 'error']);
});

test('Paper says so when a file it needs stops with an error', (t) => {
  const { window, now } = page(t);
  window.dispatchEvent(new window.ErrorEvent('error', { error: new Error('No.') }));
  deepEqual(now(), [LOST, 'error']);
});

test('Paper goes on opening when something else is lost, and is not spoken over once it has opened', (t) => {
  const { window, status, now } = page(t);
  window.document.head.append(window.document.createElement('link'));
  window.document.querySelector('link').dispatchEvent(new window.Event('error'));
  // Chrome's word that a size was seen too late: no script stopped.
  window.dispatchEvent(new window.ErrorEvent('error', { message: 'ResizeObserver loop' }));
  deepEqual(now(), ['Opening…', undefined]);
  status.dataset.state = 'ready';
  status.textContent = 'In memory · Ready';
  window.dispatchEvent(new window.ErrorEvent('error', { error: new Error('No.') }));
  deepEqual(now(), ['In memory · Ready', 'ready']);
});

/** A front over a server that cuts /half.js halfway. @param {import('node:test').TestContext} t */
async function served(t) {
  const behind = createServer((req, res) => {
    res.writeHead(200, { 'content-length': '2000' });
    if (req.url !== '/half.js') return void res.end('x'.repeat(2000));
    res.write('x'.repeat(1000), () => setTimeout(() => req.socket.destroy(), 20));
  });
  const port = await listen(behind);
  const gate = await front(() => `http://127.0.0.1:${port}/`, { section: { blocks: [] }, fields: [] }, () => {});
  t.after(() => { gate.close(); behind.closeAllConnections(); behind.close(); });
  /** How the answer ends: 'whole', 'cut', or 'none' when nothing has come in a second. */
  const ask = (/** @type {string} */ path) => new Promise((/** @type {(how: string) => void} */ done) => {
    const asked = get(new URL(path, gate.url), { agent: false }, (answer) => {
      answer.on('error', () => done('cut')).on('end', () => done('whole')).resume();
    }).on('error', () => done('cut'));
    setTimeout(() => done('none'), 1000).unref();
    t.after(() => { asked.destroy(); });
  });
  return { gate, ask };
}

test('the front says which files a page never got, until the page is opened again', { timeout: 10000 }, async (t) => {
  const { gate, ask } = await served(t);
  gate.broken({ lost: ['/lost.js'], held: ['/held.js'] });
  deepEqual([await ask('/'), await ask('/app.js')], ['whole', 'whole']);
  equal(gate.missing(), 'answered all it was asked for');
  deepEqual([await ask('/lost.js'), await ask('/held.js')], ['cut', 'none']);
  equal(gate.missing(), 'not answered: /held.js; broken: /lost.js (cut by the case)');
  equal(await ask('/'), 'whole');
  equal(gate.missing(), 'answered all it was asked for');
});

test('an answer that breaks halfway ends, and is not waited for', { timeout: 10000 }, async (t) => {
  const { gate, ask } = await served(t);
  equal(await ask('/half.js'), 'cut');
  // The front hears that the connection has closed a moment after the one who asked.
  for (let i = 0; i < 100 && gate.missing().startsWith('not answered'); i++) await sleep(20);
  match(gate.missing(), /^broken: \/half\.js \(halfway, E?[A-Z_]+\)$/);
});

test('the browser’s side tells a lost file, one without an answer, half a one and a script that stops apart', () => {
  const book = books('main');
  const ask = (/** @type {string} */ requestId, /** @type {string} */ path, more = {}) => {
    const params = { requestId, request: { url: `http://127.0.0.1:1${path}` }, ...more };
    book.note({ method: 'Network.requestWillBeSent', params });
  };
  const says = (/** @type {string} */ method, /** @type {string} */ requestId, more = {}) =>
    book.note({ method: `Network.${method}`, params: { requestId, ...more } });
  ask('0', '/old.js');
  ask('1', '/', { type: 'Document', frameId: 'main' });
  says('responseReceived', '1');
  says('loadingFinished', '1');
  match(book.words(), /^1 files came, the last news 0\.\d s ago$/, 'the page before this one is forgotten');
  for (const [id, path] of [['2', '/lost.js'], ['3', '/none.js'], ['4', '/half.js']]) ask(id, path);
  says('loadingFailed', '2', { errorText: 'net::ERR_NETWORK_CHANGED' });
  says('responseReceived', '4');
  book.note({ method: 'Runtime.exceptionThrown',
    params: { exceptionDetails: { text: 'Uncaught', exception: { description: 'Error: No.\n    at x' } } } });
  equal(book.words().replace(/^.*? ago; /, ''),
    'lost: /lost.js net::ERR_NETWORK_CHANGED; no answer: /none.js; half an answer: /half.js; threw: Error: No.');
});
