import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('BarkUI Redo and Publish request follow history, proof, and read-only state', { skip }, async (t) => {
  const { evaluate, click, send } = await openChrome(t, ['button', 'segmented-control', 'toolbar']);
  await evaluate(`(async () => {
    const { createChromeBar } = await import('/src/chrome/bar.js');
    await Promise.all(['ui-button', 'ui-segmented-control', 'ui-toolbar'].map((part) =>
      customElements.whenDefined(part)));
    window.calls = [];
    window.opts = { frame: 'wide', onFrame: (frame) => calls.push(frame), onUndo: () => calls.push('undo') };
    window.chromeBar = createChromeBar(document, {
      ...opts, onRedo: () => calls.push('redo'), onPublishRequest: () => calls.push('publish'),
    });
    document.querySelector('main').append(chromeBar.bar);
    window.syncBar = (state = {}) => chromeBar.sync({
      frame: 'wide', canUndo: false, undoTitle: '', readOnly: false, ...state,
    });
    window.buttonStates = () => [...chromeBar.bar.querySelectorAll('ui-button')].map((host) => {
      const slot = host.querySelector('[data-slot="button"]');
      return [slot.textContent, slot.getAttribute('role'), host.hasAttribute('disabled'),
        slot.hasAttribute('data-disabled'), slot.title];
    });
  })()`);

  const redo = 'ui-toolbar[aria-label="Edit"] ui-button[aria-label="Redo"] [data-slot="button"]';
  const publish = 'ui-button[aria-label="Publish request"] [data-slot="button"]';
  const states = () => evaluate('buttonStates()');
  await evaluate('syncBar()');
  assert.deepEqual(await states(), [
    ['Undo', 'button', true, true, 'Undo'],
    ['Redo', 'button', true, true, 'Redo'],
    ['Publish request', 'button', true, true, ''],
  ]);
  await evaluate('syncBar({ canRedo: true, redoTitle: "Redo resize" })');
  assert.deepEqual((await states()).slice(1), [
    ['Redo', 'button', false, false, 'Redo resize'],
    ['Publish request', 'button', true, true, ''],
  ]);
  await evaluate(`document.querySelector(${JSON.stringify(redo)}).focus()`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await click(publish);
  assert.deepEqual(await evaluate('calls'), ['redo']);

  await evaluate('syncBar({ proofClean: true })');
  await click(publish);
  await evaluate('syncBar({ readOnly: true, canRedo: true, proofClean: true })');
  assert.deepEqual((await states()).map((state) => state.slice(2, 4)), [[true, true], [true, true], [true, true]]);
  await click(redo);
  await click(publish);
  assert.deepEqual(await evaluate('calls'), ['redo', 'publish']);

  await evaluate(`(async () => {
    const { createChromeBar } = await import('/src/chrome/bar.js');
    chromeBar.bar.remove();
    window.chromeBar = createChromeBar(document, opts);
    document.querySelector('main').append(chromeBar.bar);
    syncBar({ canUndo: true, undoTitle: 'Undo resize' });
  })()`);
  const undo = 'ui-toolbar ui-button[aria-label="Undo"] [data-slot="button"]';
  assert.deepEqual((await states())[0], ['Undo', 'button', false, false, 'Undo resize']);
  await click(undo);
  await click('[data-slot="segmented-control-item"][value="compact"]');
  assert.deepEqual(await evaluate('calls'), ['redo', 'publish', 'undo', 'compact']);
});
