import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { service } from '../test-support/field-flow-service.mjs';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { formatRuns } from '../src/ops/paragraph-edit.js';

test('clearing a link merges the selection with both plain neighbors', () => {
  const runs = [{ text: 'one ' }, { text: 'two', href: '/two' }, { text: ' three' }];
  const plain = formatRuns(runs, 4, 7, 'link', '');
  assert.deepEqual(portableParagraph(plain), portableParagraph([{ text: 'one two three' }]));
});

for (const committed of [false, true]) {
  test('reconcile reads once after abort ' + (committed ? 'after' : 'before') + ' commit', async () => {
    const server = service();
    const controller = new AbortController();
    const calls = [];
    const store = barkparkDraft({ ...server.options, async request(url, init) {
      calls.push(init.method);
      if (init.method === 'GET') return server.options.request(url, init);
      if (committed) await server.options.request(url, init);
      controller.abort();
      init.signal.throwIfAborted();
    } });
    const draft = await store.load();
    draft.section = structuredClone(draft.section);
    draft.section.blocks[0].binding = { field: 'heading', mode: 'text', fallback: 'Draft' };
    draft.fields = [{ name: 'heading', title: 'Heading', type: 'string' }];
    draft.values = { heading: 'Local edit' };
    const before = structuredClone(draft);
    await assert.rejects(store.save(draft, controller.signal), /canceled/);
    const result = await store.reconcile(draft);
    assert.deepEqual(calls, ['GET', 'POST', 'GET']);
    assert.equal(result.landed, committed);
    assert.deepEqual(draft, before);
    assert.equal(result.draft.rev, committed ? 'aa' : 'a');
    assert.deepEqual(result.draft.section, before.section);
    assert.deepEqual(result.draft.fields, before.fields);
    assert.deepEqual(result.draft.values, before.values);
    if (!committed) {
      assert.deepEqual(server.page.fields, []);
      assert.deepEqual(server.page.values, {});
      await server.store.save(result.draft);
    }
    assert.equal(server.posts.length, 1);
    assert.deepEqual(server.page.sections, [before.section]);
    assert.deepEqual(server.page.fields, before.fields);
    assert.deepEqual(server.page.values, before.values);
  });
}

test('a changed revision alone cannot acknowledge different fields, values or later sections', async () => {
  const { store, page, posts } = service();
  const draft = await store.load();
  assert.equal((await store.reconcile(draft)).landed, false);
  page.rev = 'other';
  for (const change of [
    { fields: [{ name: 'heading', title: 'Heading', type: 'string' }] },
    { values: { heading: 'Local edit' } },
    { sections: [...draft.sections, draft.section] },
  ]) {
    const local = { ...draft, ...change };
    const result = await store.reconcile(local);
    assert.equal(result.landed, false);
    assert.equal(result.draft, local);
    assert.equal(result.draft.rev, 'a');
  }
  assert.equal(posts.length, 0);
});
