// renderPageShape and loadPage never throw, whatever their options are: null, a getter, a proxy whose traps throw
// or a revoked proxy is read as no options, as page-fetch.js reads its settings, and the page is still drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createM1Page } from '../model/m1-page.js';
import { readingOrder } from '../model/place.js';
import { loadPage, renderPageShape } from './page-render.js';

const page = () => {
  const section = createM1Page();
  return { id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [section], fields: [],
    readingOrder: readingOrder(section) };
};
const trap = () => { throw new Error('trap'); };
const hostile = () => new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
  getPrototypeOf: trap });
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const config = { apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
  perspective: 'published' };
const answering = (result) => async () => ({ ok: true, status: 200, json: async () => ({ result }) });

test('options that are not plain data draw the page as no options do', () => {
  const plain = JSON.stringify(renderPageShape(page()));
  assert.equal(JSON.parse(plain).status, 200);
  /** @type {[string, unknown][]} */
  const cases = [['null', null], ['a throwing proxy', hostile()], ['a revoked proxy', revoked()], ['a number', 7],
    ['a string', 'compact']];
  for (const [name, options] of cases) {
    assert.equal(JSON.stringify(renderPageShape(page(), options)), plain, name);
  }
});

test('a getter on the options never runs, and data options are still honoured', () => {
  let ran = false;
  const options = Object.defineProperty({}, 'frame', { enumerable: true, get: () => { ran = true; return 'wide'; } });
  assert.equal(renderPageShape(page(), options).status, 200);
  assert.equal(ran, false);
  const compact = renderPageShape(page(), { frame: 'compact' });
  assert.equal(compact.status, 200);
  assert.equal(compact.css.includes('@container'), false, 'one frame asked for: drawn at every width');
  const footer = renderPageShape(page(), { slots: ['footer'] });
  assert.match('html' in footer ? footer.html : '', /^<main [^>]*>\n<section data-live-empty>[\s\S]*<footer /);
});

test('loadPage resolves, never rejects, on options that are not plain data', async () => {
  for (const options of [null, hostile(), revoked()]) {
    const loaded = await loadPage(/** @type {any} */ ({}), 'home', /** @type {any} */ (options));
    assert.equal(loaded.status, 500);
  }
  const drawn = await loadPage(config, 'home', { fetch: answering(page()), frame: 'compact' });
  assert.equal(drawn.status, 200);
  assert.equal('css' in drawn && drawn.css.includes('@container'), false, 'frame still reaches the renderer');
});
