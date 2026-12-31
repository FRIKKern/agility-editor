import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('Undo and Redo keep their names and describe what they would do, in today\'s words', { skip }, async (t) => {
  const { evaluate, send } = await openChrome(t, ['button', 'segmented-control', 'toolbar']);
  await evaluate(`(async () => {
    const { createChromeBar } = await import('/src/chrome/bar.js');
    const loaded = () => ['ui-button', 'ui-segmented-control', 'ui-toolbar'].every((part) => customElements.get(part));
    for (let frame = 0; !loaded() && frame < 180; frame++) {
      await new Promise((done) => requestAnimationFrame(done));
    }
    if (!loaded()) throw new Error('The editor bar controls did not load');
    window.chromeBar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onRedo() {} });
    document.querySelector('main').append(chromeBar.bar);
    window.syncBar = (state) => chromeBar.sync({
      frame: 'wide', canUndo: true, canRedo: true, readOnly: false, ...state,
    });
  })()`);
  /** The button's accessible name and description, and its tooltip. @param {string} name */
  const read = async (name) => {
    const expression = `document.querySelector('ui-button[aria-label=${name}] [data-slot=button]')`;
    const { result: { objectId } } = await send('Runtime.evaluate', { expression });
    const [node] = (await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false })).nodes;
    return [node.name?.value, node.description?.value, await evaluate(`${expression}.title`)];
  };

  await evaluate(`syncBar({ undoTitle: 'Undo Edited Heading “Harbour notes”',
    redoTitle: 'Redo Deleted Paragraph “Shapes snap to the grid…”' })`);
  const edit = 'Undo: edit to Heading “Harbour notes”';
  assert.deepEqual(await read('Undo'), ['Undo', edit, edit]);
  const restore = 'Redo: delete Paragraph “Shapes snap to the grid…”';
  assert.deepEqual(await read('Redo'), ['Redo', restore, restore]);

  await evaluate(`syncBar({ canUndo: false, undoTitle: 'Undo', canRedo: false, redoTitle: '' })`);
  assert.deepEqual(await read('Undo'), ['Undo', undefined, 'Undo'], 'nothing to undo: the name alone');
  assert.deepEqual(await read('Redo'), ['Redo', undefined, 'Redo']);
});
