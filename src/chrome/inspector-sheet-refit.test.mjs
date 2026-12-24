// The sheet got lower a while after a press in a field (inspector-sheet-room.js): the field with the caret comes clear
// of the row at the sheet's foot again, and nothing else moves.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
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
