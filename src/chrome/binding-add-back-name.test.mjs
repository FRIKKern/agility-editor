// Add field back names its step for what it did, in History, the bar's Undo and the Undid note: not a fill.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { saidOf } from '../history/step-said.js';
import { mountBindingPanel } from './binding-mount.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Add field “intro” back is recorded as Added field “intro” back, and Undo says add field', (t) => {
  const { window } = new JSDOM('<!doctype html><main></main>');
  const { document } = window;
  const previous = globalThis.DOMParser;
  globalThis.DOMParser = window.DOMParser; // the panel parses its markup with the global one
  t.after(() => { globalThis.DOMParser = previous; window.close(); });
  /** @type {string[]} */ const labels = [];
  const editor = Object.assign(document.createElement('div'), {
    section: { blocks: [{ id: 'p1', type: 'paragraph', text: 'Hello.', binding: { field: 'intro' } }] },
    selected: ['p1'], readOnly: false,
    apply: (/** @type {object} */ _op, /** @type {string} */ label) => { labels.push(label); return true; },
  });
  const main = /** @type {HTMLElement} */ (document.querySelector('main'));
  main.append(editor);
  const mount = mountBindingPanel(/** @type {any} */ (editor), main);
  mount.load(/** @type {any} */ ({ section: editor.section, fields: [] }));
  const back = /** @type {HTMLElement} */ (
    main.querySelector('ui-button[aria-label="Add field “intro” back"] [data-slot=button]'));
  assert.ok(back, 'the panel offers the missing field back');
  back.click();
  assert.deepEqual(labels, ['Added field “intro” back']);
  assert.equal(saidOf('undo', labels[0]), 'Undo: add field “intro” back');
  assert.equal(saidOf('redo', labels[0]), 'Redo: add field “intro” back');
});
