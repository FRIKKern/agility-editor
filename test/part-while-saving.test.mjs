// A part chosen while the page is being saved moves at once, the next save takes it, and one Undo takes it back: on
// Agility's own page, and in an app that saves the page itself. An app that answers every step is in article-write.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { startPage } from '../scripts/lib/start-page.mjs';
import { initialPage, service } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

/** @param {import('node:test').TestContext} t */
async function app(t) {
  const { document } = view, waiting = [];
  const backend = service({ ...initialPage(), sections: [startPage()], readingOrder: ['h1', 'p1', 'img', 'a1'] });
  const request = async (url, init) => {
    if (init.method === 'POST') await new Promise(done => { waiting.push(done); });
    return backend.options.request(url, init);
  };
  document.body.replaceChildren(document.createElement('main'));
  const mounted = await mountAgilityEditor(document.querySelector('main'),
    { barkpark: { ...backend.options, request } });
  t.after(mounted.destroy);
  let saving = false;
  mounted.editor.addEventListener('bp-agility:ops', async () => {
    if (saving) return;
    saving = true;
    while (mounted.dirty) await mounted.save();
    saving = false;
  });
  return {
    editor: mounted.editor, undo: mounted.undo, stored: () => backend.page.sections[0],
    waiting: () => waiting.length,
    async settle() {
      await quiet();
      while (waiting.length) { waiting.shift()(); await quiet(); }
    },
  };
}

const WAYS = {
  'Agility’s own page': t => own(t, [], /** @type {any} */ ({ section: startPage() })),
  'an app that saves the page itself': app,
};

for (const [way, open] of Object.entries(WAYS)) {
  test(`${way}: a part chosen during a save moves at once, and one Undo takes it back`, async t => {
    const page = await open(t), { editor } = page;
    const order = (section = editor.section) => section.blocks.map(b => b.id).join();
    const key = async (name, props) => {
      const at = view.document.activeElement;
      at.dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props }));
      await quiet();
    };
    editor.focusBlock('a1');
    await key('ArrowUp', { altKey: true });
    assert.equal(order(), 'h1,p1,a1,img');
    assert.equal(page.waiting(), 1, 'the first move is on its way');

    editor.focusBlock('h1');
    await key('ArrowDown', { shiftKey: true });
    assert.deepEqual(editor.selected, ['h1', 'p1']);
    await key('ArrowDown', { altKey: true });
    assert.equal(order(), 'a1,h1,p1,img', 'at once');
    assert.match(editor.querySelector('[data-slot=agility-key-note]').textContent, /^Moved .+ and 1 more block\./);
    assert.equal(page.waiting(), 1, 'the save after this one takes it');
    await page.settle();
    assert.equal(order(page.stored()), 'a1,h1,p1,img');
    assert.deepEqual(page.stored(), editor.section);

    page.undo();
    await quiet();
    assert.equal(order(), 'h1,p1,a1,img');
    assert.deepEqual(editor.selected, ['h1', 'p1']);
    await page.settle();
    assert.deepEqual(page.stored(), editor.section);
  });
}

for (const how of ['refused', 'lost']) {
  test(`a save that is ${how}: the part chosen meanwhile stays moved, and the next save takes the page`, async t => {
    const page = await own(t, [], /** @type {any} */ ({ section: startPage() })), { editor, key } = page;
    const order = (section = editor.section) => section.blocks.map(b => b.id).join();
    editor.focusBlock('a1');
    await key('ArrowUp', { altKey: true });
    editor.focusBlock('h1');
    await key('ArrowDown', { shiftKey: true });
    await key('ArrowDown', { altKey: true });
    page.fail(how);
    await page.answer();
    assert.equal(order(), 'a1,h1,p1,img');
    assert.deepEqual(editor.selected, ['h1', 'p1']);
    assert.deepEqual([page.unsaved(), page.warns(), order(page.stored())], [true, true, 'h1,p1,img,a1']);
    page.fail('');
    page.undo();
    await page.settle();
    assert.equal(order(), 'h1,p1,a1,img', 'one Undo takes only the part back');
    assert.deepEqual([page.unsaved(), page.stored()], [false, editor.section]);
  });
}
