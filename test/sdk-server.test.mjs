import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { barkparkDraft } from '@agility/editor/barkpark';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

const host = '127.0.0.1:4174';
const origin = 'http://' + host;
function local(handler) {
  return async (url, { method = 'GET', headers = {}, body } = {}) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      socket: { localPort: 4174 }, method, url: String(url).slice(origin.length),
      headers: { host, ...Object.fromEntries(new Headers(headers)) },
    });
    let status, response, responseHeaders;
    await handler(req, {
      writeHead(code, fields) { status = code; responseHeaders = fields; },
      end(data) { response = new Response(data, { status, headers: responseHeaders }); },
    });
    return response;
  };
}

test('Paper loads the public app and stylesheet without a build or listening socket', async t => {
  const request = local(paperHandler({}));
  const html = await (await request(origin + '/')).text();
  const { window } = new JSDOM(html, { url: origin });
  t.after(() => window.close());
  const { document, customElements, DOMParser, HTMLElement, Event, CustomEvent, location } = window;
  const { imports } = JSON.parse(document.querySelector('[type=importmap]').textContent);
  for (const path of ['/', '/app.js', imports['@agility/editor'], imports['@agility/editor/css'], '/barkui/boot.js']) {
    const get = await request(origin + path);
    const head = await request(origin + path, { method: 'HEAD' });
    assert.equal(get.status, 200, path);
    assert.equal(head.status, 200, path);
    assert.deepEqual([...head.headers], [...get.headers]);
    assert.equal(await head.text(), '');
  }
  const app = await (await request(origin + '/app.js')).text();
  assert.deepEqual([...app.matchAll(/from '([^']+)'/g)].map(match => match[1]), ['@agility/editor']);
  Object.assign(globalThis, { document, customElements, DOMParser, HTMLElement, Event, CustomEvent, location });
  const template = document.body.cloneNode(true);
  let route = request;
  t.mock.method(globalThis, 'fetch', (path, init) => route(new URL(path, origin).href, init));
  await import('../examples/paper-consumer/app.js');
  assert.match(document.querySelector('[role=status]').textContent, /Ready/);
  const editor = document.querySelector('bp-agility');
  assert.equal(editor.querySelector('p a').textContent, 'the coast');
  assert.deepEqual(editor.selected, ['intro']);
  assert.equal(document.querySelector('#save').disabled, false);

  for (const [width, frame] of [[1440, 'wide'], [390, 'compact']]) {
    await t.test('Paper autosaves and retries a rejected edit at ' + width, { timeout: 8000 }, async () => {
      document.body.replaceWith(template.cloneNode(true));
      // jsdom has no layout. Supply the available width at mount and check the real viewport controller.
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true, get() { return this.localName === 'bp-agility' ? width : 0; },
      });
      const backend = service();
      const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
        BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
      let duringSave;
      route = local(paperHandler(env, async (url, init) => {
        if (init.method === 'POST') duringSave?.();
        return backend.options.request(url, init);
      }));
      await import('../examples/paper-consumer/app.js?width=' + width);
      const status = document.querySelector('#status');
      const mounted = document.querySelector('bp-agility');
      assert.equal(status.dataset.state, 'ready', status.textContent);
      assert.equal(mounted.frame, frame);
      const state = next => new Promise(accept => {
        const observer = new window.MutationObserver(() => {
          if (status.dataset.state === next) { observer.disconnect(); accept(); }
        });
        observer.observe(status, { attributes: true });
      });
      const lead = () => document.querySelector('[aria-label="Lead paragraph"] [data-slot=button]').click();
      duringSave = () => { duringSave = null; lead(); };
      lead();
      assert.equal(status.dataset.state, 'dirty');
      assert.ok(document.querySelector('#reopen').disabled);
      await state('saved');
      assert.equal(backend.posts.length, 2);
      assert.equal(backend.posts[0].set.sections[0].blocks[0].tone, 'lead');
      assert.equal(backend.page.sections[0].blocks[0].tone, 'body');
      backend.fail(422);
      lead();
      await state('error');
      assert.match(status.textContent, /rejected/);
      assert.equal(mounted.section.blocks[0].tone, 'lead');
      assert.equal(backend.page.sections[0].blocks[0].tone, 'body');
      backend.fail(0);
      document.querySelector('#save').click();
      await state('saved');
      assert.equal(backend.page.sections[0].blocks[0].tone, 'lead');
      document.querySelector('#reopen').click();
      await state('saved');
      assert.equal(mounted.section.blocks[0].tone, 'lead');
      assert.equal(mounted.frame, frame);
    });
  }
});

test('Paper keeps authorization on the server and limits requests to one configured draft', async () => {
  const page = initialPage();
  const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
    BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'drafts.' + page.id, BARKPARK_TOKEN: 'test-only' };
  for (const id of ['drafts.', 'drafts.drafts.story', '..', '../story', 'drafts../story', '%2e%2e', 'a..b'])
    assert.throws(() => paperHandler({ ...env, BARKPARK_PAGE_ID: id }));
  const sent = [];
  const request = local(paperHandler(env, async (url, init) => {
    sent.push({ url, ...init });
    return Response.json(init.method === 'GET' ? { result: page } : { rev: 'next' });
  }));
  const config = await (await request(origin + '/config')).json();
  assert.deepEqual(config, { workspace: 'w', project: 'p', dataset: 'test', id: page.id });
  const options = { ...config, origin, token: () => 'paper', request };
  const store = barkparkDraft(options);
  const draft = await store.load();
  assert.equal((await store.save(draft)).rev, 'next');
  assert.equal(sent.length, 2);
  for (const call of sent) {
    assert.equal(new URL(call.url).origin, env.BARKPARK_URL);
    assert.equal(call.headers.Authorization, 'Bearer test-only');
    assert.equal(call.redirect, 'error');
  }
  assert.equal(JSON.parse(sent[1].body).mutations[0].patch.id, 'drafts.story');
  await assert.rejects(barkparkDraft({ ...options, id: 'other' }).load());
  await assert.rejects(barkparkDraft({ ...options, token: () => 'other' }).save(draft));
  const path = origin + new URL(sent[1].url).pathname;
  const headers = { authorization: 'Bearer paper' };
  assert.equal((await request(path, { method: 'POST', headers, body: '{' })).status, 400);
  const upstream = local(paperHandler(env, () => { throw new SyntaxError('Bad upstream response'); }));
  assert.equal((await upstream(path, { method: 'POST', headers, body: sent[1].body })).status, 502);
  const body = JSON.stringify({ mutations: [{ patch: { id: 'drafts.other', ifRevisionID: 'x', set: {} } }] });
  assert.equal((await request(path, { method: 'POST', headers, body })).status, 400);
  assert.equal((await request(path, { method: 'POST', headers: { ...headers, host: 'example.org' } })).status, 403);
  assert.equal(sent.length, 2);
});
