// In a narrow embed, Publish request wraps onto a row of its own. It stays at the row's end with its note under it,
// both ending at the same edge, as it does beside the other tools in a wide one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('Publish request keeps to the end of the bar when it wraps, its note ending under it', { skip }, async (t) => {
  const { evaluate } = await openChrome(t, ['button', 'segmented-control', 'toolbar']);
  await evaluate(`(async () => {
    const { createChromeBar } = await import('/src/chrome/bar.js');
    const parts = ['ui-button', 'ui-segmented-control', 'ui-toolbar'];
    await Promise.all(parts.map((part) => customElements.whenDefined(part)));
    const host = document.createElement('bp-agility');
    const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onPublishRequest() {} });
    host.append(bar.bar);
    document.querySelector('main').append(host);
    bar.sync({ frame: 'wide', canUndo: false, undoTitle: '', readOnly: false });
    await document.fonts.ready;
    window.measure = (width) => {
      host.style.width = width + 'px';
      const box = (node) => node.getBoundingClientRect();
      const row = box(bar.bar), group = bar.bar.querySelector('[data-slot=agility-publish]');
      const button = box(group.querySelector('[data-slot=button]')), note = box(group.querySelector('small'));
      const frame = box(bar.bar.querySelector('ui-segmented-control'));
      return { wrapped: box(group).top >= frame.bottom, end: Math.round(row.right - box(group).right),
        under: Math.round(button.right - note.right) };
    };
  })()`);
  assert.deepEqual(await evaluate('measure(1440)'), { wrapped: false, end: 0, under: 0 }, 'wide: one row');
  assert.deepEqual(await evaluate('measure(366)'), { wrapped: true, end: 0, under: 0 },
    'a 390 px phone, 366 px inside its gutters: a row of its own, at the end');
});
