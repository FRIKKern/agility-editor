// The block inspector with a picture selected, in jsdom, for tests of what happens while a chosen file is made ready.
// A picture opens only when the test says so, and the page can be saving, full or replaced by another.
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';
import { createBlockInspector } from '../src/chrome/block-inspector.js';
import { locked } from '../src/chrome/save-lock.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5E'
  + 'rkJggg==', 'base64');
/** Another picture with the same size: the reader checks no sums. @param {number} n */
export const picture = (n) => { const file = Buffer.from(PIXEL); file[45] = n; return file; };
export const url = (/** @type {Buffer} */ file) => `data:image/png;base64,${file.toString('base64')}`;
export const START = [{ type: 'figure', id: 'img', src: '/old.png', alt: 'An old boat', caption: 'By the quay' },
  { type: 'figure', id: 'two', src: '/two.png', alt: 'Two', caption: '' }];

export function mount(id = 'img') {
  const { window } = new JSDOM('<bp-agility></bp-agility>', { url: 'https://site.example/' });
  const editor = window.document.querySelector('bp-agility'), waiting = [], calls = [], tried = [];
  // A picture opens only when the test says so.
  window.Image = class extends window.EventTarget {
    naturalWidth = 30; naturalHeight = 40;
    decode() { return new Promise((open) => waiting.push(open)); }
  };
  let opened = 0;
  // Opened, but jsdom can't draw it: as a page with no room for any size of it.
  Object.assign(window, { createImageBitmap: async () => { opened++; return { width: 9, height: 9, close() {} }; } });
  window.HTMLCanvasElement.prototype.getContext = () => null;
  let blocks = structuredClone(START), selected = id, room = Infinity, broken = false;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(window.document, {
      linkPage: () => ({ sectionId: 's1', blocks }),
      imageIssue: ({ set }) => {
        if (broken) throw new Error('broken');
        return String(set.src).startsWith('data:') && room <= 0 ? 'too big' : '';
      },
      onPatch: (patch) => {
        tried.push(patch);
        if (locked(editor)) return false;
        calls.push(patch);
        blocks = blocks.map((block) => block.id === patch.id ? { ...block, ...patch.set } : block);
        sync();
        return true;
      },
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel } = inspector;
  let prepare = () => {};
  editor[STANDALONE_HISTORY] = () => ({ prepare });
  window.document.body.append(panel);
  const sync = () => inspector.sync({ block: blocks.find((block) => block.id === selected) ?? null });
  sync();
  const file = panel.querySelector('input[type=file]'), field = panel.querySelector('ui-field:has([name=src])');
  return {
    calls, tried, window, editor, field, opened: () => opened,
    block: (which = 'img') => blocks.find((b) => b.id === which),
    set: (next) => { blocks = next; sync(); },
    /** Another page in its place, as Reset and Load do. */
    replace: (next) => { prepare = () => {}; blocks = next; selected = ''; sync(); },
    select: (next) => { selected = next; sync(); },
    room: (left) => { room = left; },
    /** Something in the page fails when it is asked. */ breaks: () => { broken = true; },
    said: () => [...field.querySelectorAll('[role=alert], [role=status]')]
      .filter((/** @type {any} */ node) => !node.hidden).map((node) => node.textContent).filter(Boolean).join(' '),
    async choose(bytes, name = 'a.png', type = 'image/png') {
      Object.defineProperty(file, 'files', { configurable: true, value: [new window.File([bytes], name, { type })] });
      const before = waiting.length;
      file.dispatchEvent(new window.Event('change'));
      for (let n = 0; n < 60 && waiting.length === before; n++) await setTimeout(5);
      return waiting.length > before ? waiting.length - 1 : -1;
    },
    /** On a busy machine the picture that is next can take a while to come. */
    async open(n) {
      for (let t = 0; t < 1000 && !waiting[n]; t++) await setTimeout(5);
      waiting[n](); await setTimeout(30);
    },
    type(name, value) {
      const input = /** @type {HTMLInputElement} */ (panel.querySelector(`[name=${name}]`));
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      return input;
    },
    leave() {
      const event = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

/** The pictures that were put in. */
export const sources = (i) => i.calls.map(({ set }) => set.src);
