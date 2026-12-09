import { deepEqual, equal } from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startDevServer } from './dev.mjs';

let server;
before(async () => { server = await startDevServer(0); });
after(() => server?.close());

const request = (path, init) => fetch(new URL(path, server.url), init);
const draft = async () => (await request('/api/draft')).json();
const put = (value) => request('/api/draft', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
});
const post = (path) => request(path, { method: 'POST' });

test('the draft keeps its document fields, and every bound field is in them', async () => {
  const start = await draft();
  deepEqual(start.fields, []);
  const headline = { name: 'headline', title: 'Headline', type: 'string' };
  const section = structuredClone(start.section);
  section.blocks[0].binding = { field: 'headline' };
  const bad = await put({ section, fields: [headline, headline], rev: start.rev });
  equal(bad.status, 400);
  equal((await bad.json()).error, 'Field 2 is not a document field (field-exists).');
  equal((await put({ section, fields: 'headline', rev: start.rev })).status, 400);
  deepEqual(await draft(), start);

  const saved = await (await put({ section, fields: [headline], rev: start.rev })).json();
  deepEqual(saved.fields, [headline]);
  deepEqual((await draft()).fields, [headline]);
  // A body without fields (a bare section, or an older client) keeps the stored list.
  deepEqual((await (await put({ section, rev: saved.rev })).json()).fields, [headline]);
  deepEqual((await (await put(section)).json()).fields, [headline]);
  // A list that lacks a bound field gets it back, named as its title, so the binding still has its field.
  const recovered = await (await put({ section, fields: [], rev: (await draft()).rev })).json();
  deepEqual(recovered.fields, [{ name: 'headline', title: 'headline', type: 'string' }]);
  deepEqual((await (await post('/api/reset')).json()).fields, []);
});
