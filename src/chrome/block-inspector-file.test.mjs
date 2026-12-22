// Choose image… in Block content: a chosen file becomes one patch-block with its data URL and focus moves to Alt
// text; a file that is not an image, or that the page has no room for, is refused in words and nothing is patched.
// jsdom has no canvas: scripts/dev-photo-size.test.mjs proves that a large one is made smaller.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createBlockInspector } from './block-inspector.js';
import { heicPhoto, MOVING_TOO_LARGE, notAnImage, PAGE_FULL, readImageFile, unreadable } from './image-file.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
// A 1×1 PNG, written out so the test reads no file.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg'
  + '==', 'base64');

// Two frames of one pixel.
const MOVING = Buffer.from('47494638396101000100800000000000ffffff2c000000000100010000020244010021f904006400'
  + '00002c00000000010001000002024c01003b', 'hex');

function mount({ readOnly = false, issue = '' } = {}) {
  const { window } = new JSDOM('');
  // jsdom decodes no images; the browser test (scripts/dev-image-from-computer.test.mjs) proves a real one.
  window.Image = class extends window.EventTarget { decode() { return Promise.resolve(); } };
  const calls = [];
  // As a browser that opens the picture but can't draw it at any size.
  Object.assign(window, { createImageBitmap: async () => ({ width: 4000, height: 3000, close() {} }) });
  window.HTMLCanvasElement.prototype.getContext = () => null;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(window.document, {
      onPatch: (patch) => calls.push(patch),
      imageIssue: ({ set }) => issue && String(set.src).startsWith('data:') ? issue : '',
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel } = inspector;
  window.document.body.append(panel);
  inspector.sync({ block: { type: 'figure', id: 'img', caption: '' }, readOnly });
  const file = /** @type {HTMLInputElement} */ (panel.querySelector('input[type=file]'));
  const field = panel.querySelector('ui-field:has([name=src])');
  const choose = /** @type {HTMLElement} */ (panel.querySelector('ui-button[aria-label="Choose image…"]'));
  const problem = () => /** @type {HTMLElement} */ (field.querySelector('[role=alert]'));
  return {
    calls, file, choose, window, inspector, panel,
    alt: panel.querySelector('[name=alt]'),
    problem,
    async pick(parts, name, type) {
      Object.defineProperty(file, 'files', { configurable: true, value: [new window.File(parts, name, { type })] });
      const before = calls.length;
      problem().hidden = true;
      file.dispatchEvent(new window.Event('change'));
      // The file is read and decoded asynchronously: wait for its patch or its refusal, not a fixed time.
      for (let n = 0; n < 200 && calls.length === before && problem().hidden; n++) await setTimeout(10);
    },
  };
}

test('Choose image… opens a hidden file input that takes only the image kinds the page shows', () => {
  const i = mount();
  assert.equal(i.choose.hidden, false);
  assert.equal(i.choose.hasAttribute('disabled'), false);
  assert.equal(i.file.type, 'file');
  assert.equal(i.file.accept, 'image/png,image/jpeg,image/gif,image/webp,image/avif');
  assert.equal(i.file.closest('ui-input')?.hasAttribute('hidden'), true);
  let opened = 0;
  i.file.addEventListener('click', () => opened++);
  i.choose.querySelector('[data-slot=button]').dispatchEvent(new i.window.Event('click'));
  assert.equal(opened, 1);
  assert.equal(mount({ readOnly: true }).choose.hasAttribute('disabled'), true, 'a read-only editor cannot add one');
});

test('a chosen PNG is one patch-block with its data URL, and focus moves to Alt text', async () => {
  const i = mount();
  await i.pick([PIXEL], 'pixel.png', 'image/png');
  const src = `data:image/png;base64,${PIXEL.toString('base64')}`;
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'img', set: { src } }]);
  assert.equal(i.window.document.activeElement, i.alt);
  assert.equal(i.problem().hidden, true);
});

test('the file input is no field: no file key reaches a patch, a kept draft or the named fields', async () => {
  const i = mount();
  const named = () => [...i.panel.querySelectorAll('div[data-block-type]:not([hidden]) [name]')]
    .map((node) => node.getAttribute('name'));
  const control = (name) => /** @type {HTMLInputElement} */ (i.panel.querySelector(`[name=${name}]`));
  assert.deepEqual(named(), ['src', 'alt', 'caption']);
  await i.pick([PIXEL], 'pixel.png', 'image/png');
  const edit = (name, value) => {
    const input = control(name);
    input.value = value;
    input.dispatchEvent(new i.window.Event('input'));
  };
  // An address that is not an image keeps the edit as a draft when another block is selected, then comes back.
  edit('src', 'javascript:alert(1)');
  edit('caption', 'Harbour at dawn');
  i.inspector.sync({ block: { type: 'paragraph', id: 'p1', text: 'Hello' } });
  i.inspector.sync({ block: { type: 'figure', id: 'img', caption: '' } });
  assert.equal(control('caption').value, 'Harbour at dawn', 'the draft was kept');
  edit('src', 'https://example.com/harbour.png');
  i.panel.querySelector('ui-button[aria-label=Apply] [data-slot=button]').dispatchEvent(new i.window.Event('click'));
  assert.equal(i.calls.length, 2);
  assert.deepEqual(i.calls.map(({ set }) => Object.keys(set).filter((key) => key === 'file')), [[], []]);
  assert.deepEqual(i.calls[1].set, { src: 'https://example.com/harbour.png', caption: 'Harbour at dawn' });
  assert.deepEqual(named(), ['src', 'alt', 'caption']);
});

test('a file that is not an image, or finds no room, is refused in words and patches nothing', async () => {
  const i = mount();
  await i.pick(['Not a picture.'], 'notes.txt', 'text/plain');
  assert.deepEqual([i.problem().hidden, i.problem().textContent], [false, notAnImage('notes.txt')]);
  await i.pick(['<svg/>'], 'shape.svg', 'image/svg+xml');
  assert.match(i.problem().textContent, /SVG files can’t be added from your computer/);
  assert.match(i.problem().textContent, /PNG, JPEG, GIF, WebP or AVIF/);
  await i.pick([new Uint8Array(800 * 1024)], 'big.png', 'image/png');
  assert.equal(i.problem().textContent, unreadable('big.png'), 'its bytes decide, not its name');
  await i.pick([PIXEL], 'IMG_1.HEIC', 'image/heic');
  assert.equal(i.problem().textContent, heicPhoto('IMG_1.HEIC'));
  const full = mount({ issue: 'over the limit' });
  await full.pick([PIXEL], 'pixel.png', 'image/png');
  assert.equal(full.problem().textContent, PAGE_FULL, 'measured with the rest of the draft');
  await full.pick([MOVING], 'moving.gif', 'image/gif');
  assert.equal(full.problem().textContent, MOVING_TOO_LARGE);
  assert.deepEqual([i.calls, full.calls], [[], []]);
  assert.notEqual(i.window.document.activeElement, i.alt);
});

test('an empty file cannot be opened as an image', async () => {
  const { window } = new JSDOM('');
  const empty = new window.File([], 'empty.png', { type: 'image/png' });
  assert.deepEqual(await readImageFile(window, empty), { issue: unreadable('empty.png') });
});
