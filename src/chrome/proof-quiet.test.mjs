// The Proof status is a live region: every word written into it is read aloud. A save rewrote "Not checked yet" and
// its hint with the same words, three times an edit, around the edit's own words. Now a part is written only when
// its words change, so a save that leaves them as they were writes nothing inside the status.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { UNCHECKED, UNCHECKED_HINT, mountStandaloneProof } from './standalone-proof.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const html = source.slice(source.indexOf('<body'));

test('a save that leaves Not checked yet as it was writes nothing inside the Proof status', () => {
  const { window } = new JSDOM(html);
  const doc = window.document;
  const proof = mountStandaloneProof(doc, () => () => {});
  const status = /** @type {HTMLElement} */ (doc.getElementById('proof-status'));
  assert.equal(doc.getElementById('proof-summary')?.textContent, UNCHECKED_HINT);
  proof.showProof(UNCHECKED); // the first save makes the status a focus target (tabindex -1): once
  const watch = new window.MutationObserver(() => {});
  watch.observe(status, { subtree: true, childList: true, characterData: true, attributes: true });
  // What one save calls, as the shell does: the page still has blocks, no hold, and the result is cleared.
  for (let save = 0; save < 3; save++) {
    proof.showEmpty(false);
    proof.showHeld('');
    proof.showProof(UNCHECKED);
  }
  assert.deepEqual(watch.takeRecords().map(({ type, target, attributeName }) =>
    `${type} ${/** @type {Element} */ (target).id} ${attributeName ?? ''}`), [],
    'nothing was written again');

  // Words that change are still written: the check fills it, a new edit puts Not checked yet back.
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  assert.ok(watch.takeRecords().length > 0, 'a new state is written');
  assert.equal(doc.getElementById('proof-state')?.textContent, 'Checking');
  proof.showProof(UNCHECKED);
  assert.equal(doc.getElementById('proof-summary')?.textContent, UNCHECKED_HINT);
  proof.showEmpty(true);
  assert.ok(watch.takeRecords().length > 0, 'an empty page changes the hint');
  watch.disconnect();
});
