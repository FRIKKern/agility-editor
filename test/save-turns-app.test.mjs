// save() while a save is on its way, as an app meets it (docs/SDK.md, src/element/save-turns.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { service } from '../test-support/field-flow-service.mjs';
import '../test-support/paper-app.mjs';

/** An app whose saves wait for `letGo`. @param {any} t */
async function slow(t) {
  const server = service(), host = document.body.appendChild(document.createElement('div'));
  /** @type {((how?: 'lost') => void)[]} */ const held = [];
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method === 'GET') return server.options.request(url, init);
    const answer = await server.options.request(url, init);
    init.signal?.throwIfAborted();
    await new Promise((done, fail) => {
      held.push(() => done(undefined));
      init.signal?.addEventListener('abort', () => fail(init.signal.reason), { once: true });
    });
    return answer;
  };
  const app = await mountAgilityEditor(host, { barkpark: { ...server.options, request } });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  const letGo = async () => {
    for (let i = 0; i < 50 && !held.length; i += 1) await new Promise((done) => setTimeout(done, 0));
    held.shift()?.();
  };
  return { app, host, server, write, letGo, stored: () => server.page.sections[0].blocks[1].text };
}
const ends = (/** @type {Promise<any>} */ save) => save.then(() => 'saved', ({ message }) => message);
/** Opens the "Edit paragraph" form on the last paragraph. @param {any} app @param {any} host */
const form = (app, host) => {
  app.editor.select(['p1']);
  host.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  assert.equal(app.editing, true);
};

for (const typed of [false, true]) {
  test(`a form that is open${typed ? ' with words in it' : ''}: the waiting save is refused, not “saved”`, async (t) => {
    const { app, host, server, write, letGo } = await slow(t);
    write('First');
    const first = ends(app.save());
    form(app, host);
    if (typed) {
      const area = /** @type {any} */ (host.querySelector('textarea[aria-label="Paragraph text"]'));
      area.value += ' and more';
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const next = ends(app.save());
    await letGo();
    assert.equal(await first, 'saved');
    assert.equal(await next, 'Apply or cancel the paragraph edit first.');
    assert.equal(server.posts.length, 1);
  });
}

test('one caller stops a shared save that is stored already: the other hears that it is saved', async (t) => {
  const { app, server, write, letGo, stored } = await slow(t), stop = new AbortController();
  write('First');
  const first = ends(app.save());
  write('Next');
  const quits = ends(app.save(stop.signal)), stays = ends(app.save(new AbortController().signal));
  await letGo();
  await first;
  while (server.posts.length < 2) await new Promise((done) => setTimeout(done, 0));
  stop.abort(new Error('left'));
  assert.equal(await quits, 'left');
  await letGo();
  assert.equal(await stays, 'saved');
  assert.deepEqual([stored(), server.posts.length, app.unsaved], ['Next', 2, false]);
});

for (const signal of [undefined, new AbortController().signal]) {
  test(`reopen right after a save${signal ? ', the next one with a signal' : ''}: refused while one waits`, async (t) => {
    const { app, write, letGo, stored } = await slow(t);
    write('First');
    const reopened = app.save().then(() => ends(app.reopen({ discard: true })));
    write('Next');
    const next = ends(app.save(signal));
    await letGo();
    assert.equal(await reopened, 'A draft request is already in progress.');
    await letGo();
    assert.deepEqual([await next, stored(), app.unsaved], ['saved', 'Next', false]);
    await app.reopen();
  });
}

test('an editor that is taken down stops the save, and those who wait hear it', async (t) => {
  const { app, server, write } = await slow(t);
  write('First');
  const first = ends(app.save());
  write('Next');
  const next = ends(app.save());
  app.destroy();
  for (const each of [first, next]) assert.notEqual(await each, 'saved');
  assert.equal(server.posts.length, 1);
});
