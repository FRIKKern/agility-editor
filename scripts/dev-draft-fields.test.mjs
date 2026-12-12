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
  // A list that drops a field the draft had keeps it out: the editor names it as missing and offers it back.
  const dropped = await (await put({ section, fields: [], rev: (await draft()).rev })).json();
  deepEqual(dropped.fields, []);
  deepEqual(dropped.section.blocks[0].binding, { field: 'headline' });
  // A later save keeps it out too; a newly bound field the list lacks gets it back, named as its title.
  section.blocks[1].binding = { field: 'lead' };
  const later = await (await put({ section, fields: [], rev: dropped.rev })).json();
  deepEqual(later.fields, [{ name: 'lead', title: 'lead', type: 'string' }]);
  deepEqual((await (await post('/api/reset')).json()).fields, []);
});

test('saving recovers and reloads every safe binding path, including one with an explicit mode', async () => {
  const start = await draft();
  const section = structuredClone(start.section);
  section.blocks[0].binding = { field: '_x' };
  section.blocks[1].binding = { field: 'seo.title', mode: 'rich' };
  section.blocks[2].binding = { field: 'a-b' };
  const expected = [
    { name: '_x', title: '_x', type: 'string' },
    { name: 'seo.title', title: 'seo.title', type: 'portableDoc' },
    { name: 'a-b', title: 'a-b', type: 'image' },
  ];
  const saved = await put({ section, fields: [], rev: start.rev });
  equal(saved.status, 200);
  deepEqual((await saved.json()).fields, expected);
  deepEqual((await draft()).fields, expected);
  const roundTrip = await put(await draft());
  equal(roundTrip.status, 200);
  deepEqual((await roundTrip.json()).fields, expected);
  await post('/api/reset');
});

test('an incompatible listed type or shared binding refuses the whole save', async () => {
  const start = await draft();
  const section = structuredClone(start.section);
  section.blocks[0].binding = { field: 'headline' };
  const headline = { name: 'headline', title: 'My headline', type: 'string' };
  const saved = await put({ section, fields: [headline], rev: start.rev });
  equal(saved.status, 200);
  const lastGood = await saved.json();

  section.blocks[0].heading = 'Unsaved text';
  const bad = await put({ section, fields: [{ ...headline, type: 'image' }], rev: lastGood.rev });
  equal(bad.status, 400);
  equal((await bad.json()).error,
    'Block "h1" has an invalid binding (the field type and binding mode must fit the block).');
  deepEqual(await draft(), lastGood);

  section.blocks[2].binding = { field: 'headline' };
  // An older client keeps the existing list. Both bindings must fit even though its body has no fields.
  equal((await put(section)).status, 400);
  deepEqual(await draft(), lastGood);
  // Dropping the field from the list leaves both blocks filled from a field the draft no longer has.
  const dropped = await put({ section, fields: [], rev: lastGood.rev });
  equal(dropped.status, 200);
  deepEqual((await dropped.json()).fields, []);
  await post('/api/reset');
});

test('the server refuses reserved names and bindings to them', async () => {
  const start = await draft();
  for (const name of ['constructor', 'prototype', '__proto__', 'seo.constructor']) {
    const bad = await put({ ...start, fields: [{ name, title: 'Reserved', type: 'string' }] });
    equal(bad.status, 400);
    equal((await bad.json()).error, 'Field 1 is not a document field (field-name).');
  }
  const section = structuredClone(start.section);
  section.blocks[0].binding = { field: 'seo.prototype' };
  const bad = await put({ ...start, section });
  equal(bad.status, 400);
  equal((await bad.json()).error, 'Block "h1" has an invalid binding (a binding needs a safe field path).');
  deepEqual(await draft(), start);
});

test('the draft cannot exceed 500 fields, including fields recovered from bindings', async () => {
  const start = await draft();
  const fields = Array.from({ length: 500 }, (_, i) => ({ name: `field${i}`, title: `Field ${i}`, type: 'string' }));
  const accepted = await put({ ...start, fields });
  equal(accepted.status, 200);
  const saved = await accepted.json();
  deepEqual(saved.fields, fields);
  const section = structuredClone(saved.section);
  section.blocks[0].binding = { field: 'extra' };
  for (const value of [{ ...saved, fields: [...fields, { name: 'extra', title: 'Extra', type: 'string' }] }, section]) {
    const bad = await put(value);
    equal(bad.status, 400);
    equal((await bad.json()).error, 'A draft can have at most 500 document fields.');
  }
  deepEqual(await draft(), saved);
  await post('/api/reset');
});

test('the PUT body limit counts bytes for both declared and streamed lengths', async () => {
  const start = await draft();
  const limit = 1024 * 1024;
  const boundary = JSON.stringify(start).padEnd(limit);
  const accepted = await request('/api/draft', { method: 'PUT', body: boundary });
  equal(accepted.status, 200);
  const saved = await accepted.json();
  const big = JSON.stringify({ ...saved, fields: [{ name: 'field', title: 'é'.repeat(limit / 2), type: 'string' }] });
  const stream = new ReadableStream({
    start(controller) {
      const bytes = Buffer.from(big);
      controller.enqueue(bytes.subarray(0, limit));
      controller.enqueue(bytes.subarray(limit));
      controller.close();
    },
  });
  for (const body of [big, stream]) {
    const init = { method: 'PUT', body, duplex: 'half' };
    const bad = await request('/api/draft', init);
    equal(bad.status, 413);
    equal((await bad.json()).error, 'The page is too big to save: over 1 MB.');
  }
  deepEqual(await draft(), saved);
  equal((await put(saved)).status, 200);
});
