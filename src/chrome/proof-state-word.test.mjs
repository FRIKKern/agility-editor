// Before the first check, Proof and the summary in the header say what the state means, "Not checked yet", not a
// bare "Unchecked". The page's own markup starts with it, so the header reads it before any script has run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mountStandaloneProof } from './standalone-proof.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
// The page's body only: jsdom can't parse the head's nested rules. Its module script never runs here.
const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const html = source.slice(source.indexOf('<body'));

test('a check of a page with no blocks is never clean: nothing was measured, and it says why', () => {
  const { window } = new JSDOM(html);
  const doc = window.document;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const proof = mountStandaloneProof(doc, () => () => {});
  const diffs = [390, 768, 1024, 1280, 1440].map((width) => ({ frame: 'wide', width, changed_px: 0 }));
  const saved = /** @type {any} */ ({ section: { blocks: [] }, fields: [], rev: '1' });
  const bundle = /** @type {any} */ ({ status: 'pass', laws: [], diffs });
  proof.showResult(() => proof.showBundle(saved, { bundle }));
  const text = (/** @type {string} */ id) => doc.getElementById(id)?.textContent;
  assert.equal(text('proof-state'), 'Nothing to check yet: use Start again on the canvas for a page to write '
    + 'on.');
  assert.deepEqual(['summary', 'parity', 'warnings', 'empty'].map((key) => text(`proof-${key}`)), ['', '', '', '']);
  assert.equal(doc.getElementById('proof-empty')?.hidden, true, 'no "Every block is left out" of no blocks');
  assert.equal(doc.activeElement, doc.body, 'and the focus stays');
});
