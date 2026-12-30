// Block content when another picture takes the old one's place: the description goes out in the same edit and is
// asked for, the caption stays and is marked, and an edit that only repairs an address keeps both.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { NO_DESCRIPTION, OLD_CAPTION, OLD_DESCRIPTION } from './picture-words.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const FIGURE = { type: 'figure', id: 'img', src: '/old.png', alt: 'An old boat', caption: 'By the quay' };

/** @param {object} [start] @param {boolean} [readOnly] */
function mount(start = {}, readOnly = false) {
  const { window } = new JSDOM('', { url: 'https://site.example/edit' });
  const calls = [], probes = [];
  window.Image = class extends window.EventTarget {
    set src(url) { probes.push([url, this]); }
  };
  let block = /** @type {any} */ ({ ...FIGURE, ...start }), refuse = false;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(window.document, {
      onPatch: (patch) => {
        if (refuse) return false;
        calls.push(patch.set);
        block = { ...block, ...patch.set };
        inspector.sync({ block, readOnly });
        return true;
      },
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel } = inspector;
  window.document.body.append(panel);
  inspector.sync({ block, readOnly });
  const press = (name) => panel.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`)
    .dispatchEvent(new window.Event('click'));
  const type = (name, value) => {
    const input = /** @type {HTMLInputElement} */ (panel.querySelector(`[name=${name}]`));
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return {
    calls, press, type, block: () => block, refuse: (value) => { refuse = value; },
    fail: () => probes.at(-1)[1].dispatchEvent(new window.Event('error')),
    show: (next) => { block = next; inspector.sync({ block, readOnly }); },
    async notes() {
      await Promise.resolve();
      return [...panel.querySelectorAll('[data-slot=agility-picture-note]')]
        .filter((/** @type {HTMLElement} */ note) => !note.hidden)
        .map((note) => [note.querySelector('p').textContent, ...[...note.querySelectorAll('ui-button')]
          .filter((button) => !button.hasAttribute('disabled')).map((button) => button.getAttribute('aria-label'))]);
    },
  };
}

test('a new web address empties the description, marks the caption and offers the old words', async () => {
  const i = mount();
  assert.deepEqual(await i.notes(), []);
  i.type('src', '/new.png');
  i.press('Apply');
  assert.deepEqual(i.calls, [{ src: '/new.png', alt: '' }]);
  assert.deepEqual(await i.notes(), [[NO_DESCRIPTION, 'Use the old description'],
    [OLD_CAPTION, 'Keep caption', 'Remove caption']]);
  i.press('Keep caption');
  assert.deepEqual(await i.notes(), [[NO_DESCRIPTION, 'Use the old description']]);
  i.press('Use the old description');
  assert.deepEqual(i.calls.at(-1), { alt: 'An old boat' });
  assert.deepEqual(await i.notes(), []);
  assert.deepEqual(i.block(), { ...FIGURE, src: '/new.png' });
});

test('an undo takes the notes away, a redo brings them back, and new words end them', async () => {
  const i = mount();
  i.type('src', '/new.png');
  i.press('Apply');
  const swapped = i.block();
  i.show(FIGURE);
  assert.deepEqual(await i.notes(), []);
  i.show(swapped);
  assert.equal((await i.notes()).length, 2);
  i.show({ type: 'paragraph', id: 'p1', text: 'Words' });
  assert.deepEqual(await i.notes(), []);
  i.show({ ...swapped, alt: 'A new boat', caption: 'At sea' });
  assert.deepEqual(await i.notes(), []);
});

test('words written in the same edit stay, and a refused edit changes nothing', async () => {
  const i = mount();
  i.type('src', '/new.png');
  i.type('alt', 'A new boat');
  i.type('caption', 'At sea');
  i.press('Apply');
  assert.deepEqual(i.calls, [{ src: '/new.png', alt: 'A new boat', caption: 'At sea' }]);
  assert.deepEqual(await i.notes(), []);
  const no = mount();
  no.refuse(true);
  no.type('src', '/new.png');
  no.press('Apply');
  assert.deepEqual(no.calls, []);
  assert.deepEqual(await no.notes(), []);
});

test('the same picture at a safer address keeps its words in silence', async () => {
  for (const [src, next] of [['http://example.com/a.png?w=2', 'https://example.com/a.png?w=2'],
    ['https://site.example/a.png?w=2', '/a.png?w=2']]) {
    const i = mount({ src });
    i.type('src', next);
    i.press('Apply');
    assert.deepEqual(i.calls, [{ src: next }]);
    assert.deepEqual(await i.notes(), []);
  }
  for (const [src, next] of [['http://example.com/a.png', 'https://example.com/b.png'],
    ['http://example.com/a.png', 'https://other.example/a.png'], ['http://example.com/a.png', '/a.png'],
    ['http://example.com/a.png', 'http://other.example/a.png'],
    ['https://example.com/a.png', 'http://example.com/a.png'],
    ['http://example.com/a.png?w=2', 'https://example.com/a.png?w=3'], ['/a.png', 'https://site.example/a.png'],
    ['http://example.com:8080/a.png', 'https://example.com/a.png']]) {
    const other = mount({ src });
    other.type('src', next);
    other.press('Apply');
    assert.deepEqual(other.calls, [{ src: next, alt: '' }], `${src} to ${next} asks again`);
    assert.equal((await other.notes())[0][0], NO_DESCRIPTION);
  }
});

test('repairing an address that showed nothing keeps the words and asks whether they fit', async () => {
  for (const src of ['javascript:alert(1)', '/missing.png']) {
    const i = mount({ src });
    if (src === '/missing.png') i.fail();
    i.type('src', '/found.png');
    i.press('Apply');
    assert.deepEqual(i.calls, [{ src: '/found.png' }]);
    assert.deepEqual(await i.notes(), [[OLD_DESCRIPTION, 'Keep description'],
      [OLD_CAPTION, 'Keep caption', 'Remove caption']]);
    i.press('Keep description');
    assert.deepEqual(await i.notes(), [[OLD_CAPTION, 'Keep caption', 'Remove caption']]);
  }
  // A picture put in its place is another picture, whatever happened to the old one.
  const i = mount({ src: '/missing.png' }), src = 'data:image/png;base64,AAAA';
  i.fail();
  i.type('src', src);
  i.press('Apply');
  assert.deepEqual(i.calls, [{ src, alt: '' }]);
});

test('a first picture, a decorative one and one filled from a field behave as before', async () => {
  const first = mount({ src: undefined });
  first.type('src', '/new.png');
  first.press('Apply');
  assert.deepEqual(first.calls, [{ src: '/new.png' }], 'words written before the picture are for it');
  const bare = mount({ decorative: 'yes', alt: '' });
  bare.type('src', '/new.png');
  bare.press('Apply');
  assert.deepEqual(bare.calls, [{ src: '/new.png' }]);
  assert.deepEqual(await bare.notes(), [[OLD_CAPTION, 'Keep caption', 'Remove caption']]);
  assert.deepEqual(await mount({ alt: '', binding: { field: 'cover' } }).notes(), []);
  assert.deepEqual(await mount({ alt: '' }).notes(), [[NO_DESCRIPTION]], 'also when the page opens without one');
  assert.deepEqual(await mount({ alt: '' }, true).notes(), [[NO_DESCRIPTION]]);
});
