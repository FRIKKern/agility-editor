// An image saved in the page shows in Block content as its description, not its data URL, until Use a web address opens
// the field for a URL or another data URL; the stored source never changes on its own.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startImage } from '../../scripts/lib/start-page.mjs';
import { DRAFT_IMAGE_TOO_LARGE } from '../model/draft-size.js';
import { IMAGE_HINT } from './block-inspector-markup.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const SAVED = `data:image/png;base64,${startImage().body.toString('base64')}`;
const WORDS = 'Embedded image (PNG, 360 × 240)';
const NOTE = 'The picture is inside the page. Choose another image, or use a web address instead.';
const HINT = IMAGE_HINT;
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
  button('Use a web address').setAttribute('tabindex', '0'); // BarkUI supplies this in the browser.
  return {
    ...inspector, calls, src, window,
    note: () => field.querySelector('ui-field-description').textContent,
    error: () => /** @type {HTMLElement} */ (field.querySelector('ui-field-error')),
    replace: () => /** @type {HTMLElement} */ (panel.querySelector('ui-button[aria-label="Use a web address"]')),
    cancel: () => /** @type {HTMLElement} */ (button('Cancel').parentElement),
    press: (name) => button(name).dispatchEvent(new window.Event('click')),
    disabled: () => button('Apply').hasAttribute('data-disabled'),
    type(value) {
      src.value = value;
      src.dispatchEvent(new window.Event('input'));
    },
  };
}

const figure = (src) => ({ type: 'figure', id: 'img', src, alt: 'A triangle.', caption: 'Shapes.' });

test('an embedded image shows as its kind and size, read-only, with Use a web address', () => {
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

test('Use a web address opens an empty field; a URL applies as the new source', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Use a web address');
  assert.deepEqual([i.src.value, i.src.readOnly, i.note(), i.replace().hidden], ['', false, HINT, true]);
  assert.equal(i.window.document.activeElement, i.src);
  assert.equal(i.disabled(), true, 'an empty field removes nothing');
  i.sync({ block: figure(SAVED) });
  assert.equal(i.src.value, '', 'a resync of the same block keeps the open field');
  i.type('/media/trail.png');
  assert.equal(i.disabled(), false);
  i.press('Apply');
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'img', set: { src: '/media/trail.png', alt: '' } }]);
});

test('a pasted data URL keeps its size warning, then shows as its description once applied', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Use a web address');
  i.type(BIG);
  assert.equal(i.error().hidden, false);
  assert.equal(i.error().textContent, DRAFT_IMAGE_TOO_LARGE);
  assert.equal(i.disabled(), true);
  const small = 'data:image/png;base64,'
    + 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAAAAADRSSBWAAAAC0lEQVR4nGNg+A8AAQIBAEK+vGgAAAAASUVORK5CYII=';
  i.type(small);
  assert.equal(i.error().hidden, true);
  i.press('Apply');
  assert.deepEqual(i.calls.at(-1).set, { src: small, alt: '' });
  i.sync({ block: figure(small) });
  assert.deepEqual([i.src.value, i.src.readOnly], ['Embedded image (PNG, 2 × 1)', true]);
});

test('Cancel, and Escape in an emptied box, restore the stored image and return to Use a web address', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  assert.equal(i.cancel().hidden, true);
  const escape = () => i.src.dispatchEvent(new i.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  for (const dismiss of [() => i.press('Cancel'), () => {
    escape();
    assert.deepEqual([i.src.value === BIG, i.error().hidden], [true, false], 'what is written stays');
    i.type('');
    escape();
  }]) {
    i.press('Use a web address');
    i.type(BIG);
    i.sync({ block: figure(SAVED) });
    assert.equal(i.error().hidden, false);
    assert.equal(i.cancel().hidden, false);
    dismiss();
    assert.deepEqual([i.src.value, i.src.readOnly, i.note()], [WORDS, true, NOTE]);
    assert.equal(i.error().hidden, true);
    assert.equal(i.cancel().hidden, true);
    assert.equal(i.window.document.activeElement, i.replace().firstElementChild);
    assert.equal(i.disabled(), true);
    assert.deepEqual(i.calls, []);
  }
});

test('an embedded SVG explains that it cannot be shown and can be replaced with a raster image', () => {
  const i = mount();
  i.sync({ block: figure('data:image/svg+xml;base64,PHN2Zy8+') });
  assert.equal(i.src.value, 'Embedded image (SVG)');
  assert.ok(i.note().includes("can't be shown"));
  i.press('Use a web address');
  const gif = 'data:image/gif;base64,R0lGODlhAgABAIAAAAAAAP///yH5BAEAAAAALAAAAAACAAEAAAICBAoAOw==';
  i.type(gif);
  i.press('Apply');
  assert.deepEqual(i.calls.at(-1).set, { src: gif, alt: '' });
});

test('a read-only editor shows the description and cannot replace it', () => {
  const i = mount();
  i.sync({ block: figure(SAVED), readOnly: true });
  assert.equal(i.src.value, WORDS);
  assert.ok(i.replace().querySelector('[data-slot=button]').hasAttribute('data-disabled'));
});

test('an invalid replacement reopens on return and Cancel can still discard it', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Use a web address');
  i.type(BIG);
  i.sync({ block: { type: 'heading', id: 'title', heading: 'Title', level: 1 } });
  assert.deepEqual(i.calls, []);
  i.sync({ block: figure(SAVED) });
  assert.deepEqual([i.src.value, i.src.readOnly, i.error().textContent], [BIG, false, DRAFT_IMAGE_TOO_LARGE]);
  i.src.focus();
  i.type('/media/trail.png');
  const cancel = /** @type {HTMLElement} */ (i.cancel().firstElementChild);
  cancel.tabIndex = 0;
  cancel.focus();
  assert.deepEqual(i.calls, [], 'focusing Cancel keeps the replacement pending');
  i.press('Cancel');
  assert.deepEqual([i.src.value, i.src.readOnly, i.error().hidden], [WORDS, true, true]);
});

test('Escape from the input method leaves an empty replacement address open', () => {
  const i = mount();
  i.sync({ block: figure(SAVED) });
  i.press('Use a web address');
  const escape = (options) => i.src.dispatchEvent(new i.window.KeyboardEvent('keydown',
    { key: 'Escape', bubbles: true, cancelable: true, ...options }));
  for (const options of [{ isComposing: true }, { keyCode: 229, isComposing: false }]) {
    assert.equal(escape(options), true);
    assert.deepEqual([i.src.value, i.src.readOnly, i.note(), i.cancel().hidden], ['', false, HINT, false]);
    assert.equal(i.window.document.activeElement, i.src);
  }
  assert.equal(escape({}), false);
  assert.deepEqual([i.src.value, i.src.readOnly, i.note(), i.cancel().hidden], [WORDS, true, NOTE, true]);
  assert.equal(i.window.document.activeElement, i.replace().firstElementChild);
  assert.deepEqual(i.calls, []);
});
