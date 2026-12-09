import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

// UI SDK's <ui-input> and <ui-textarea> host the native control, which carries the field's data-slot
// and BarkUI's box. A slot on the host too draws a second box around the first.
const PANELS = {
  'block inspector': `(await import('/src/chrome/block-inspector.js')).createBlockInspector(document,
    { onPatch() {} })`,
  'binding panel': `(await import('/src/chrome/binding-panel.js')).createBindingPanel(document,
    { onBind() {}, onUnbind() {}, onCreateField() {} })`,
  'comments panel': `(await import('/src/chrome/comments-panel.js')).createCommentsPanel(document, {})`,
  'find and replace': `(await import('/src/chrome/find-replace.js')).createFindReplacePanel(document, {})`,
  'place inspector': `(await import('/src/chrome/place-inspector.js')).createPlaceInspector(document, { onOp() {} })`,
  'block palette': `(await import('/src/chrome/block-palette.js')).createBlockPalette(document, { onInsert() {} })`,
};

test('each BarkUI text field draws one border, on its native control', { skip }, async (t) => {
  const { evaluate } = await openChrome(t, ['button', 'select', 'text-field', 'textarea', 'segmented-control']);
  await evaluate(`Promise.all(['ui-button', 'ui-select', 'ui-field', 'ui-input', 'ui-textarea', 'ui-segmented-control']
    .map((part) => customElements.whenDefined(part)))`);
  for (const [name, create] of Object.entries(PANELS)) {
    const fields = await evaluate(`(async () => {
      const made = ${create};
      const panel = made.panel ?? made.root;
      document.querySelector('main').replaceChildren(panel);
      await new Promise(requestAnimationFrame);
      const edge = (el) => {
        const style = getComputedStyle(el);
        return style.display === 'contents' ? 0 : parseFloat(style.borderTopWidth);
      };
      return [...panel.querySelectorAll('ui-input, ui-textarea')].map((host) => {
        const control = host.querySelector(':scope > input, :scope > textarea');
        return { host: host.localName, hostSlot: host.dataset.slot ?? null, slot: control.dataset.slot,
          edges: [edge(host), edge(control)] };
      });
    })()`);
    assert.ok(fields.length > 0, `${name} has no text field to check`);
    for (const field of fields) {
      const slot = field.host.slice(3);
      assert.deepEqual(field, { host: field.host, hostSlot: null, slot, edges: [0, 1] }, name);
    }
  }
});
