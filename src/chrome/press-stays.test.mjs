// A press with the mouse never moves the page: what was pressed is in sight, its text may be opening under the mouse,
// and a second click may follow. By key, or after a press on something else, the chosen block comes into view.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('what is pressed with a mouse stays where it is, until the author does something else', () => {
  const { window } = new JSDOM('<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>');
  const doc = window.document, inspector = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const editor = /** @type {any} */ (Object.assign(doc.querySelector('bp-agility'), { section: createM1Page(),
    selected: [], readOnly: false, apply: () => true, focusBlock: () => true }));
  const details = doc.querySelector('.details');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  /** @type {any} */ let onSaved;
  try {
    onSaved = mountBlockInspector(/** @type {any} */ ({ doc, editor, details, inspector, nav: details,
      getDraft: () => undefined, isBusy: () => false, onBusy: () => () => {}, setFields: () => {} }));
  } finally { Reflect.deleteProperty(globalThis, 'DOMParser'); }
  const select = (/** @type {string} */ id) => {
    editor.selected = [id];
    editor.dispatchEvent(new window.Event('bp-agility:select'));
  };
  const canvas = editor.appendChild(doc.createElement('div')), block = canvas.appendChild(doc.createElement('div'));
  canvas.dataset.slot = 'agility-canvas';
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'h1' });
  block.tabIndex = -1;
  let lifts = 0;
  block.scrollIntoView = () => { lifts++; };
  inspector.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 700 });
  const press = (/** @type {string} */ pointerType, at = block) => {
    for (const type of ['pointerdown', 'pointerup']) {
      at.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { pointerType }));
      if (type === 'pointerdown' && at === block) select('h1');
    }
  };
  const key = (/** @type {string} */ name) => block.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true }));
  // Under the panel's edge, and taller than the room with its top above the window.
  for (const [top, bottom] of [[600, 800], [-60, 900]]) {
    block.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom });
    lifts = 0;
    press('mouse');
    // Its text opens and takes the focus, a letter comes, and a save ends.
    block.blur();
    block.focus();
    key('a');
    select('h1');
    onSaved();
    assert.equal(lifts, 0, `${top}: by mouse nothing moves`);
    key('ArrowDown');
    select('h1');
    assert.equal(lifts, 1, 'by key it comes into view');
    press('mouse');
    press('mouse', editor);
    select('h1');
    assert.equal(lifts, 2, 'and so it does after a press on something else');
    press('touch');
    assert.equal(lifts, 3, 'by finger as before, once it is up');
  }
});
