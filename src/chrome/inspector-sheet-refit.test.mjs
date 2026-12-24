// The sheet got lower a while after a press in a field (inspector-sheet-room.js): the field with the caret comes clear
// of the row at the sheet's foot again, and nothing else moves.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('only a field with the caret, only when it is cut, and only down', async (t) => {
  const { window } = new JSDOM(`<main><aside style="position:sticky;bottom:0"><section>
    <ui-field data-slot="field"><ui-textarea><textarea data-slot="textarea" aria-label="Link URL"></textarea>
    </ui-textarea></ui-field><div data-slot="agility-block-actions"></div></section></aside>
    <p tabindex="0">Beside it</p></main>`, { pretendToBeVisual: true });
  t.after(() => window.close());
  const { document } = window;
  const find = (/** @type {string} */ one) => /** @type {HTMLElement} */ (document.querySelector(one));
  const rect = (/** @type {string} */ one, /** @type {number} */ top, /** @type {number} */ bottom) => {
    find(one).getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom, height: bottom - top });
  };
  const style = window.getComputedStyle.bind(window);
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ el, /** @type {string} */ pseudo) =>
    pseudo ? { height: '0px' } : style(el));
  /** @type {any[]} */ let scrolls = [];
  find('aside').scrollBy = /** @type {any} */ ((/** @type {any} */ to) => scrolls.push(to.top));
  rect('aside', 450, 768);
  rect('[data-slot=agility-block-actions]', 692, 768);
  const refit = keepSheetFocusInView(/** @type {any} */ (window), find('aside'));
  const after = async (/** @type {string} */ focus, /** @type {number} */ top, /** @type {number} */ bottom) => {
    rect('ui-field', 500, 600);
    if (focus) find(focus).focus();
    await new Promise((done) => window.requestAnimationFrame(() => setTimeout(done)));
    scrolls = [];
    rect('ui-field', top, bottom);
    refit();
    return scrolls;
  };
  assert.deepEqual(await after('', 600, 709), [], 'no field has the caret');
  assert.deepEqual(await after('textarea', 600, 709), [17], 'its last lines were under the row');
  assert.deepEqual(await after('textarea', 440, 540), [], 'it never comes up by itself');
  assert.deepEqual(await after('main > p', 600, 709), [], 'the author has gone on to something else');
});

test('the panel itself passes it on: a press in a field while the page glides, and the field ends clear', (t) => {
  const { window } = new JSDOM('<main><bp-agility></bp-agility><aside class="inspector"></aside><div></div></main>',
    { pretendToBeVisual: true });
  t.after(() => window.close());
  const { document: doc } = window, editor = doc.querySelector('bp-agility'), aside = doc.querySelector('aside');
  /** @type {(() => void)[]} */ let frames = [];
  /** @type {(() => void)[]} */ let timers = [];
  let canvas = 300;
  /** @type {number[]} */ const scrolls = [];
  const style = window.getComputedStyle.bind(window), high = () => parseFloat(aside.style.maxHeight) || 321;
  Object.defineProperty(window, 'innerHeight', { value: 844 });
  Object.assign(window, { requestAnimationFrame: (/** @type {() => void} */ run) => frames.push(run),
    setTimeout: (/** @type {() => void} */ run) => timers.push(run),
    clearTimeout: (/** @type {number} */ id) => { if (id) timers[id - 1] = () => {}; },
    getComputedStyle: (/** @type {Element} */ el, /** @type {string} */ pseudo) => pseudo ? { height: '0px' }
      : el === aside ? { position: 'sticky', bottom: '0px', marginTop: '0px', maxHeight: '321px' } : style(el) });
  // The form ends at the window's foot, its row too. A field stands 330 px below the form's top.
  window.Element.prototype.getBoundingClientRect = function () {
    const top = 844 - high();
    if (this === editor) return new window.DOMRect(0, 0, 390, canvas);
    if (this === aside) return new window.DOMRect(0, top, 390, high());
    return this.closest('ui-field') ? new window.DOMRect(0, top + 330, 390, 100) : new window.DOMRect(0, 768, 390, 76);
  };
  aside.scrollBy = (/** @type {any} */ to) => scrolls.push(to.top);
  Object.assign(editor, { section: createM1Page(), selected: [], readOnly: false, focusBlock: () => true });
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  } finally { Reflect.deleteProperty(globalThis, 'DOMParser'); }
  const draw = () => { for (let n = 0; n < 5; n++) for (const run of frames.splice(0)) run(); };
  editor.selected = ['a1'];
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  draw();
  assert.equal(high(), 544, 'the form has grown');
  const box = aside.querySelector('[data-block-type=action] [name=label]');
  const send = (/** @type {string} */ type) => box.dispatchEvent(new window.Event(type, { bubbles: true }));
  send('pointerdown');
  box.focus();
  canvas += 100;
  window.dispatchEvent(new window.Event('scroll'));
  send('pointerup');
  send('click');
  draw();
  assert.deepEqual([high(), scrolls], [544, []], 'it stands still, and the field is clear');
  for (const run of timers.splice(0)) run();
  assert.equal(high(), 444);
  assert.deepEqual(scrolls, [62], 'as far as it had gone under the row');
});
