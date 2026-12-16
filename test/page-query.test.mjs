// The dev server answers GROQ on Barkpark's query URL over its page document, and /live is built from what
// PAGE_QUERY returns (docs/PAGE-SHAPE.md). Pure Node: no browser starts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { PAGE_QUERY, pageShapeFindings } from '../src/core/page-shape.js';
import { loadBarkuiAssets, PARTS, stylesheets } from '../scripts/lib/barkui-serve.mjs';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { DOC } from '../scripts/lib/draft.mjs';
import { devTestServer } from '../test-support/dev-test-server.mjs';

const dev = devTestServer();
const LINKS = stylesheets(loadBarkuiAssets(resolve(import.meta.dirname, '..'), PARTS).baseCss);
const ID = JSON.stringify('m1-page');

/** GET a query the way @sanity/client does; `perspective` is left out for Barkpark's default. */
async function get(query, { id = ID, perspective = 'drafts', version = 'v2025-02-19', dataset = 'verification' } = {}) {
  const search = new URLSearchParams({ query, $id: id, ...(perspective ? { perspective } : {}) });
  const res = await dev.request(`/${version}/data/query/${dataset}?${search}`);
  return { status: res.status, body: await res.json() };
}

test('the page reads in the documented shape over drafts, and is null until published', async () => {
  const { rev } = await dev.draft();
  const { status, body } = await get(PAGE_QUERY);
  assert.equal(status, 200);
  assert.equal(body.query, PAGE_QUERY);
  assert.equal(typeof body.ms, 'number');
  assert.deepEqual(pageShapeFindings(body.result), []);
  assert.deepEqual({ ...body.result, updatedAt: typeof body.result.updatedAt }, {
    id: 'm1-page', draft: true, rev, updatedAt: 'string', sections: [startPage()], fields: [],
    readingOrder: ['h1', 'p1', 'img', 'a1'],
  });
  // The dev server never publishes, so Barkpark's default perspective finds no page.
  assert.equal((await get(PAGE_QUERY, { perspective: '' })).body.result, null);
  assert.equal((await get(PAGE_QUERY, { perspective: 'published' })).body.result, null);
  const raw = await get(PAGE_QUERY, { perspective: 'raw', id: JSON.stringify('drafts.m1-page'), version: 'v1' });
  assert.deepEqual([raw.body.result.id, raw.body.result.draft], ['drafts.m1-page', true]);
});

test('a save is what the next query and /live read, a derived frame derived by the reader', async () => {
  const section = startPage();
  section.blocks[0].heading = 'Read through GROQ';
  delete section.layout.frames.compact.pin;
  delete section.layout.frames.compact.places;
  const fields = [{ name: 'heroTitle', title: 'Hero title', type: 'string' }];
  const res = await dev.put({ section, fields });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.deepEqual(saved.fields, fields);

  const { body } = await get(PAGE_QUERY);
  assert.equal(body.result.rev, saved.rev);
  assert.deepEqual(body.result.sections, [section]);
  assert.deepEqual(body.result.fields, saved.fields);
  assert.equal(Object.hasOwn(body.result.sections[0].layout.frames.compact, 'places'), false);
  assert.deepEqual(body.result.sections[0].layout.frames.wide.places.img.focal, [0.5, 0.4]);

  for (const frame of [null, 'wide', 'compact']) {
    const res = await dev.request(frame ? `/live?frame=${frame}` : '/live');
    assert.equal(res.headers.get('etag'), `"${saved.rev}"`);
    const html = await res.text();
    assert.equal(html, renderLive({ section, fields: saved.fields }, frame, LINKS), `/live ${frame ?? 'by width'}`);
    assert.match(html, /Read through GROQ/);
  }
});

test('a POST query takes params in its body, and a write from another site is still refused', async () => {
  const query = '*[_type == "page" && _id == $id][0].readingOrder';
  const post = (body, headers = {}) => dev.request('/v1/data/query/verification?perspective=drafts', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const ok = await post({ query: PAGE_QUERY, params: { id: 'm1-page' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(pageShapeFindings((await ok.json()).result), []);
  const order = await (await post({ query, params: { id: 'm1-page' } })).json();
  assert.equal(order.result, null, 'readingOrder is made by the projection, not stored');
  assert.equal((await post({ query, params: [] })).status, 400);
  assert.equal((await post({ query }, { origin: 'https://elsewhere.example' })).status, 403);
});

test('queries that cannot be answered say why, in Barkpark’s error fields', async () => {
  const parse = await get('*[');
  assert.equal(parse.status, 400);
  assert.equal(parse.body.type, 'queryParseError');
  assert.match(parse.body.description, /\S/);
  assert.equal((await get(PAGE_QUERY, { perspective: 'everything' })).status, 400);
  assert.equal((await get(PAGE_QUERY, { id: 'not json' })).body.type, 'queryParseError');
  assert.equal((await get(PAGE_QUERY, { dataset: 'production' })).status, 404);
  assert.equal((await get(PAGE_QUERY, { version: 'vNext' })).status, 404);
  assert.equal((await dev.request('/v1/data/query/verification', { method: 'DELETE' })).status, 404);
});

test('Core’s raw read and the query read the same stored document', async (t) => {
  const server = await startDevServer(0, undefined, undefined, { name: 'robot', token: 'synthetic-token' });
  t.after(() => server.close());
  const read = (path) => fetch(new URL(path, server.url), { headers: { authorization: 'Bearer synthetic-token' } });
  const { result: doc } = await (await read(DOC)).json();
  assert.deepEqual([doc._id, doc._type, doc._draft, doc._publishedId], ['drafts.m1-page', 'page', true, 'm1-page']);
  assert.deepEqual([doc.sections, doc.fields], [[startPage()], []]);
  const search = new URLSearchParams({ query: PAGE_QUERY, $id: JSON.stringify(doc._id), perspective: 'raw' });
  const { result } = await (await read(`/v1/data/query/verification?${search}`)).json();
  assert.deepEqual([result.id, result.rev, result.updatedAt, result.sections], [doc._id, doc._rev, doc._updatedAt,
    doc.sections]);
});
