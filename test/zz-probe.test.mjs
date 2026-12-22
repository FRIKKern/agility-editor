import assert from 'node:assert/strict';
import test from 'node:test';
import { openReloadTab } from '../test-support/reload-tab.mjs';

test('PROBE standalone warns while a save is on its way', { todo: 'probe' }, async (t) => {
  const tab = await openReloadTab(t);
  const stored = tab.holdAnswer();
  tab.edit('One');
  await stored;
  assert.equal(tab.warns(), true);
});
const wait = async (read) => {
  for (const end = performance.now() + 4000; !read();) {
    assert.ok(performance.now() < end, 'waited');
    await new Promise((done) => { setTimeout(done, 5); });
  }
};
test('PROBE a retry after a lost answer is no conflict', { todo: 'probe' }, async (t) => {
  const tab = await openReloadTab(t);
  tab.edit('One');
  await tab.saved('2');
  const mocked = globalThis.fetch;
  globalThis.fetch = async (path, init) => {
    globalThis.fetch = mocked;
    await mocked(path, init);
    throw new TypeError('Failed to fetch');
  };
  tab.edit('Two');
  await wait(() => tab.state().error.startsWith('Draft'));
  t.diagnostic(tab.state().error);
  const doc = tab.editor.ownerDocument;
  doc.getElementById('retry-save').dispatchEvent(new Event('action'));
  await wait(() => !tab.editor.readOnly && !tab.state().error.startsWith('Draft not saved'));
  t.diagnostic(JSON.stringify(tab.state()));
  await tab.reload();
  t.diagnostic('after reload ' + JSON.stringify(tab.state()));
  assert.fail('see above');
});
test('PROBE a lost Reset says nothing false', { todo: 'probe' }, async (t) => {
  const tab = await openReloadTab(t);
  tab.edit('One');
  await tab.saved('2');
  await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"rev":"2"}' });
  await tab.reload();
  assert.equal(tab.state().note, '');
});
