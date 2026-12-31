// The author chooses a block while the app's contract is one the editor doesn't support, and then it is one it does.
// The block's fields and Move up and Move down, drawn off for it, work again at once.
import { deepEqual, equal } from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { panelPage } from '../test-support/panel-page.mjs';

/** @param {any} editor @param {string | null} now */
async function contract(editor, now) {
  if (now === null) editor.removeAttribute('contract');
  else editor.setAttribute('contract', now);
  await setImmediate();
}

for (const back of ['0.2', '0.1', null]) {
  test(`a block chosen under an unsupported contract can be changed after ${back ?? 'none'}`, async (t) => {
    const i = panelPage(t), { editor } = i;
    /** Whether each is off: the field Text, and the buttons. */
    const off = () => [i.box('text').readOnly, ...['Move up', 'Move down', 'Delete block']
      .map((label) => i.button(label).hasAttribute('data-disabled'))];
    i.select('p1');
    await setImmediate();
    deepEqual(off(), [false, false, false, false]);
    i.select('h1');
    await contract(editor, '9.9');
    i.select('p1');
    await setImmediate();
    deepEqual(off(), [true, true, true, true]);
    await contract(editor, back);
    deepEqual(off(), [false, false, false, false]);
    deepEqual(editor.selected, ['p1']);
  });
}

for (const by of [['0.2'], ['0.2', '0.1'], ['9.9', '0.1'], ['9.9', '0.2']]) {
  test(`the block's field can be written in after ${by.join(' and ')}`, async (t) => {
    const i = panelPage(t);
    i.select('p1');
    i.type('text', 'chapter');
    const box = i.box('text');
    box.setSelectionRange(2, 5);
    for (const next of by) await contract(i.editor, next);
    equal(i.doc.activeElement, box);
    deepEqual([box.readOnly, box.value, box.selectionStart, box.selectionEnd], [false, 'chapter', 2, 5]);
  });
}
