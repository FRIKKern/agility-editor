import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const SAVED = {
  id: 'story', type: 'section',
  blocks: [
    { id: 'title', type: 'heading', heading: 'Pictured', level: 1 },
    { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
    { id: 'pic', type: 'figure', src: 'https://example.test/pic.png', alt: 'A picture' },
  ],
};
const SHOW = '#tui-preview [data-slot=agility-surface-differences] li [data-slot=button]';

test('"Show on canvas" falls back to the canvas when the block cannot take focus', { skip }, async (t) => {
  const { evaluate, click } = await openChrome(t, ['button', 'segmented-control']);
  await evaluate(`(async () => {
    const { mountSurfaceSwitch } = await import('/src/chrome/surface-switch.js');
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    const [nav, editor, details] = ['nav', 'div', 'div'].map((tag) => document.createElement(tag));
    for (const id of ['title', 'intro']) {
      const block = Object.assign(document.createElement('div'), { tabIndex: 0, textContent: id });
      Object.assign(block.dataset, { slot: 'agility-block', blockId: id });
      editor.append(block);
    }
    document.querySelector('main').append(nav, editor, details);
    window.surfaces = mountSurfaceSwitch(nav, details, editor);
    surfaces.sync(${JSON.stringify(SAVED)});
  })()`);
  const state = () => evaluate(`[document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control').value,
    document.getElementById('tui-preview').hidden,
    document.activeElement.dataset.blockId ?? document.activeElement.localName]`);
  // A block the canvas cannot show (it is not drawn here), a host without focusBlock, and one that throws.
  for (const [focusBlock, selected, expected] of [['() => false', null, 'title'], ['undefined', 'intro', 'intro'],
    ['() => { throw new Error("gone"); }', 'intro', 'intro']]) {
    await evaluate(`(() => {
      const canvas = document.getElementById('agility-canvas');
      canvas.focusBlock = ${focusBlock};
      for (const block of canvas.children) block.setAttribute('aria-selected', String(block.dataset.blockId === ${
  JSON.stringify(selected)}));
    })()`);
    await click('[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]');
    assert.equal(await evaluate(`(async () => {
      for (let i = 0; i < 200 && !document.querySelector('${SHOW}'); i++) await new Promise((r) => setTimeout(r, 10));
      return Boolean(document.querySelector('${SHOW}'));
    })()`), true, 'the Terminal lists the figure drawn as a text stand-in');
    await click(SHOW);
    await evaluate('new Promise((done) => requestAnimationFrame(() => setTimeout(done)))');
    assert.deepEqual(await state(), ['web', true, expected], `focusBlock = ${focusBlock}`);
  }
});
