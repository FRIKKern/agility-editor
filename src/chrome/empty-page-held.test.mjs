// An empty page whose Start again was refused for a newer version: Start again waits for Load with Reset's reason
// under it, as Reset does in More, instead of a press that does nothing and says nothing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { mountEmptyPage } from './empty-page-start.js';
import { HELD, mountConflict } from './standalone-conflict.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const tick = () => new Promise((done) => setTimeout(done, 5));

test('while a save conflict holds Reset, Start again is held too and says why under it', async (t) => {
  const { window } = new JSDOM('<div id="more"><ui-button id="reset"><button type="button" data-slot="button">'
    + 'Reset</button></ui-button></div><p id="draft-error" tabindex="-1"></p>'
    + '<ui-button id="retry-save"><button type="button" data-slot="button">Retry save</button></ui-button>'
    + '<bp-agility><div data-slot="agility-canvas" tabindex="-1"></div></bp-agility>'
    + '<aside><p data-slot="agility-block-empty">Select a block.</p></aside>');
  t.after(() => window.close());
  const { document: doc } = window;
  globalThis.CSS ??= /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });
  const empty = { ...createM1Page(), blocks: [] };
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: empty, fields: [], focusBlock: () => true,
  });
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-canvas]'));
  renderCanvas(canvas, empty, 'wide', { selected: [], lifted: null });
  let resets = 0;
  doc.querySelector('#reset [data-slot=button]')?.addEventListener('click', () => { resets += 1; });
  const conflict = mountConflict(editor, /** @type {HTMLElement} */ (doc.getElementById('retry-save')),
    { load: async () => undefined, saved: () => ({ rev: '2', section: empty, fields: [] }) });
  mountEmptyPage(doc, editor, /** @type {HTMLElement} */ (doc.querySelector('aside')));
  const start = /** @type {HTMLElement} */ (
    canvas.querySelector('ui-button[aria-label="Start again"] [data-slot=button]'));
  const why = () => doc.getElementById('start-again-held');
  conflict.sync(false, false);
  await tick();
  assert.equal(start.closest('ui-button')?.hasAttribute('disabled'), false, 'Start again is on with no conflict');
  assert.equal(why()?.hidden, true);
  assert.equal(start.hasAttribute('aria-describedby'), false);

  // The other tab saved, and Start again (Reset) was refused: Reset waits for Load, and Start again with it.
  conflict.sync(true, false);
  await tick();
  assert.equal(start.closest('ui-button')?.hasAttribute('disabled'), true, 'Start again waits as Reset does');
  assert.equal(start.closest('ui-button')?.hasAttribute('focusable-when-disabled'), true, 'still the tab stop');
  assert.equal(why()?.hidden, false, 'its reason shows on the canvas, not only in the closed More');
  assert.equal(why()?.textContent, HELD);
  assert.equal(start.getAttribute('aria-describedby'), 'start-again-held');
  start.click();
  assert.equal(resets, 0, 'a held Start again presses nothing');

  // Load lifts the hold.
  conflict.sync(false, false);
  await tick();
  assert.equal(start.closest('ui-button')?.hasAttribute('disabled'), false);
  assert.equal(why()?.hidden, true);
  start.click();
  assert.equal(resets, 1, 'Start again is Reset again');
});
