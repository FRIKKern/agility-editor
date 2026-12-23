// The standalone page under 1660 px in jsdom, with the panel as a sheet pinned to the window's foot, for tests of how
// much room the sheet takes (src/chrome/inspector-sheet-room.js).
import { createRequire } from 'node:module';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { createM1Page } from '../src/model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const frame = () => new Promise((done) => setTimeout(done, 5));

/** The standalone page under 1660 px, `bar` in the editor's bar, with the inspector mounted as a pinned sheet. */
export function mount(bar = '') {
  const { window } = new JSDOM(`<main><bp-agility>${bar}<div data-slot="agility-canvas"></div></bp-agility>`
    + '<aside class="inspector"></aside></main>');
  const { document: doc } = window;
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  window.requestAnimationFrame = (/** @type {() => void} */ run) => setTimeout(run);
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: createM1Page(), selected: ['a1'], fields: [], readOnly: false, deleteBlock() {},
  });
  const at = { canvasBottom: 288, pinned: true };
  // Agility's own editor goes on below its canvas, to the window's end (writing-page.css).
  editor.getBoundingClientRect = () => ({ top: 0, bottom: Math.max(844, at.canvasBottom) });
  doc.querySelector('[data-slot=agility-canvas]').getBoundingClientRect = () => ({ top: 0, bottom: at.canvasBottom });
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const sheet = { position: 'sticky', bottom: '0px', maxHeight: '321px', marginTop: '0px' };
  const style = window.getComputedStyle.bind(window);
  const flow = { position: 'static', bottom: 'auto', maxHeight: 'none' };
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ node, /** @type {string} */ pseudo) =>
    node === aside ? (at.pinned ? sheet : flow) : pseudo ? { height: '0px' } : style(node));
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let onSaved;
  try {
    onSaved = mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  return { window, doc, aside, at, editor, onSaved };
}
