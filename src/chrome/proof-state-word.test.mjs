// Before the first check, Proof and the summary in the header say what the state means, "Not checked yet", not a
// bare "Unchecked". The page's own markup starts with it, so the header reads it before any script has run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { UNCHECKED, mountStandaloneProof } from './standalone-proof.js';
import { webSummary } from './web-summary.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
// The page's body only: jsdom can't parse the head's nested rules. Its module script never runs here.
const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const html = source.slice(source.indexOf('<body'));

test('before a check, Proof and the header summary read "Not checked yet"', () => {
  assert.equal(UNCHECKED, 'Not checked yet');
  const { window } = new JSDOM(html);
  const doc = window.document;
  assert.equal(doc.getElementById('proof-state')?.textContent, 'Not checked yet');
  const line = doc.createElement('p');
  doc.querySelector('nav')?.append(line);
  webSummary(line);
  mountStandaloneProof(doc, () => () => {});
  assert.equal(line.textContent, 'Not checked yet');
  assert.doesNotMatch(doc.body.textContent ?? '', /Unchecked/);
});
