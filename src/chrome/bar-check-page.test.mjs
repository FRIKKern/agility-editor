// Publish request's reason on an unchecked version: an embed has no Check page, so it says what Publish request waits
// on; beside the standalone page's own Check page it says to run it.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { besideCheckPage, createChromeBar, NOT_CHECKED } from './bar.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('an embed never tells the author to run a Check page it doesn’t have', () => {
  const { document } = new JSDOM('').window;
  const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onPublishRequest() {} });
  document.body.append(bar.bar);
  const group = /** @type {HTMLElement} */ (bar.bar.querySelector('[data-slot=agility-publish]'));
  const note = () => group.querySelector('small')?.textContent;
  const title = () => /** @type {HTMLElement} */ (group.querySelector('[data-slot=button]')).title;
  const state = { frame: 'wide', canUndo: false, undoTitle: '', readOnly: false };
  bar.sync(state);
  equal(note(), 'Waiting for this version to be checked');
  equal(title(), NOT_CHECKED);
  besideCheckPage(group);
  equal(note(), 'Run Check page first', 'beside Check page, at once');
  equal(title(), 'Run Check page first');
  bar.sync({ ...state, proofBlock: NOT_CHECKED });
  equal(note(), 'Run Check page first', 'and on every sync after');
  bar.sync({ ...state, proofBlock: 'Fix the issues in Proof first' });
  equal(note(), 'Fix the issues in Proof first', 'other reasons are said as they are');
});
