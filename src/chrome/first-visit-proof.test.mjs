// A first visit's Proof: before any check it says what Check page does and where its result shows, and it says so
// again whenever it is unchecked with nothing else to say. A stale or running check keeps its own words.
import { equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mountStandaloneProof } from './standalone-proof.js';

const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const PAGE = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const HINT = 'Run Check page to test this page at 5 widths and in Email and Terminal. Its result shows here.';

test('an unchecked Proof says what Check page does, and a check or a stale draft says its own words', () => {
  const doc = new JSDOM(PAGE, { virtualConsole: new VirtualConsole() }).window.document;
  const summary = () => doc.getElementById('proof-summary')?.textContent;
  const proof = mountStandaloneProof(doc, () => {});
  equal(doc.getElementById('proof-state')?.textContent, 'Not checked yet');
  equal(summary(), HINT, 'the first visit');
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  equal(summary(), 'Checking Web at 5 widths…');
  proof.showProof('Not checked yet');
  equal(summary(), HINT, 'a save that failed while a check ran');
  proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  equal(summary(), 'Draft changed since the last check. Run Check page again.');
});
