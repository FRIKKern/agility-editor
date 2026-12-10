// An image saved in the page shows in Block content as its description, not its data URL, until Replace image opens
// the field for a URL or another data URL; the stored source never changes on its own.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startImage } from '../../scripts/lib/start-page.mjs';
import { DRAFT_IMAGE_TOO_LARGE } from '../model/draft-size.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const SAVED = `data:image/png;base64,${startImage().body.toString('base64')}`;
const WORDS = 'Embedded image (PNG, 360 × 240)';
const NOTE = 'Saved inside the page. Replace it with a URL or a PNG data URL.';
const HINT = 'Enter a URL or paste a PNG data URL.';
const BIG = `data:image/png;base64,${'A'.repeat(4096)}`;

function mount() {
  const { window } = new JSDOM('');
  const calls = [];
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(window.document, {
      onPatch: (patch) => calls.push(patch),
      imageIssue: ({ set }) => String(set.src).length > 4096 ? DRAFT_IMAGE_TOO_LARGE : '',
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel } = inspector;
  window.document.body.append(panel);
  const src = /** @type {HTMLInputElement} */ (panel.querySelector('[name=src]'));
  const field = src.closest('ui-field');
  const button = (name) => panel.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`);
  return {
    ...inspector, calls, src, window,
    note: () => field.querySelector('ui-field-description').textContent,
    error: () => /** @type {HTMLElement} */ (field.querySelector('ui-field-error')),
    replace: () => /** @type {HTMLElement} */ (panel.querySelector('ui-button[aria-label="Replace image"]')),
    press: (name) => button(name).dispatchEvent(new window.Event('click')),
    disabled: () => button('Apply').hasAttribute('data-disabled'),
    type(value) {
      src.value = value;
      src.dispatchEvent(new window.Event('input'));
    },
  };
}

const figure = (src) => ({ type: 'figure', id: 'img', src, alt: 'A triangle.', caption: 'Shapes.' });

test('an embedded image shows as its kind and size, read-only, with Replace image', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  assert.deepEqual([i.src.value, i.src.readOnly, i.note()], [WORDS, true, NOTE]);
  assert.ok(!i.src.value.startsWith('data:'), 'never the data URL itself');
  assert.equal(i.replace().hidden, false);
  assert.equal(i.disabled(), true, 'nothing to apply: the stored source is unchanged');

  i.sync({ block: figure('/media/start-shape.png') });
  assert.deepEqual([i.src.value, i.src.readOnly, i.note()], ['/media/start-shape.png', false, HINT]);
  assert.equal(i.replace().hidden, true, 'a URL is edited in place');
});

test('Replace image opens an empty field; a URL applies as the new source', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Replace image');
  assert.deepEqual([i.src.value, i.src.readOnly, i.note(), i.replace().hidden], ['', false, HINT, true]);
  assert.equal(i.window.document.activeElement, i.src);
  assert.equal(i.disabled(), true, 'an empty field removes nothing');
  i.sync({ block: figure(SAVED) });
  assert.equal(i.src.value, '', 'a resync of the same block keeps the open field');
  i.type('/media/trail.png');
  assert.equal(i.disabled(), false);
  i.press('Apply');
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'img', set: { src: '/media/trail.png' } }]);
});

test('a pasted data URL keeps its size warning, then shows as its description once applied', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Replace image');
  i.type(BIG);
  assert.equal(i.error().hidden, false);
  assert.equal(i.error().textContent, DRAFT_IMAGE_TOO_LARGE);
  assert.equal(i.disabled(), true);
  const small = 'data:image/png;base64,'
    + 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAAAAADRSSBWAAAAC0lEQVR4nGNg+A8AAQIBAEK+vGgAAAAASUVORK5CYII=';
  i.type(small);
  assert.equal(i.error().hidden, true);
  i.press('Apply');
  assert.deepEqual(i.calls.at(-1).set, { src: small });
  i.sync({ block: figure(small) });
  assert.deepEqual([i.src.value, i.src.readOnly], ['Embedded image (PNG, 2 × 1)', true]);
});

test('a read-only editor shows the description and cannot replace it', () => {
  const i = mount();
  i.sync({ block: figure(SAVED), readOnly: true });
  assert.equal(i.src.value, WORDS);
  assert.ok(i.replace().querySelector('[data-slot=button]').hasAttribute('data-disabled'));
});
