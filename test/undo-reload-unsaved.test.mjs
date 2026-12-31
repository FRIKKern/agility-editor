// Leaving in the middle of a save warns, in Paper and in an app built on the SDK, and what opens after a reload is what
// Barkpark holds. Neither keeps Undo steps through a reload, so neither can say the wrong thing about them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { HEAD, paper } from '../test-support/paper-app.mjs';
import { answering } from '../test-support/save-answers.mjs';

/** Cuts the line at the next save: `stores` says whether Barkpark got it first. Nothing is answered after that.
 * @param {(url: any, init: any) => Promise<Response>} request @param {boolean} stores */
function cut(request, stores) {
  /** @type {(value?: unknown) => void} */ let done;
  const sent = new Promise((resolve) => { done = resolve; });
  return { sent, request: async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init?.method !== 'POST') return request(url, init);
    if (stores) assert.equal((await request(url, init)).status, 200);
    done();
    return new Promise(() => {});
  } };
}

for (const stores of [true, false]) {
  const what = stores ? 'was stored but not answered' : 'never got there';

  test(`an app on the SDK: a save that ${what} is unsaved until the page is opened again`, async (t) => {
    const backend = answering();
    const { options } = backend;
    const before = backend.page.sections[0].blocks[1].text;
    const host = document.createElement('div');
    document.body.append(host);
    t.after(() => host.remove());
    const line = cut(options.request, stores);
    const app = await mountAgilityEditor(host, { barkpark: { ...options, request: line.request } });
    assert.equal(app.unsaved, false);
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'One' } }, 'Edited'));
    assert.equal(app.unsaved, true);
    app.save().catch(() => {});
    await line.sent;
    assert.equal(app.unsaved, true, 'nobody has confirmed the save');
    app.destroy();

    const again = await mountAgilityEditor(host, { barkpark: options });
    t.after(again.destroy);
    assert.equal(again.editor.section.blocks[1].text, stores ? 'One' : before);
    assert.equal(again.unsaved, false);
    assert.equal(again.undo(), false);
  });

  test(`Paper: a save that ${what} warns, and the page opens again as Barkpark holds it`, async (t) => {
    const { defaultView: window } = document;
    const add = window.addEventListener;
    /** @type {any[]} */ const listeners = [];
    window.addEventListener = (/** @type {any[]} */ ...args) => {
      if (args[0] === 'beforeunload') listeners.push(args[1]);
      return add.apply(window, args);
    };
    t.after(() => { window.addEventListener = add; });
    const backend = answering();
    const line = cut(backend.options.request, stores);
    const first = await paper(t, Object.create(backend,
      { options: { value: { ...backend.options, request: line.request } } }));
    const before = first.words();
    assert.equal(first.leave(), false);
    first.write('One');
    await line.sent;
    assert.equal(first.status.textContent, HEAD + 'Saving…');
    assert.equal(first.leave(), true);

    // The page that is gone listens to nothing.
    for (const listener of listeners) window.removeEventListener('beforeunload', listener);
    const again = await paper(t, backend);
    assert.equal(again.words(), stores ? 'One' : before);
    assert.equal(again.words(), again.kept());
    assert.equal(again.status.textContent, HEAD + 'Ready', 'it does not say Saved');
    assert.equal(again.leave(), false);
  });
}
