// A blocked Proof says its layout line where a clean one does: right under the headline, before anything else.
import { equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountStandaloneProof } from './standalone-proof.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const proof = /<section class="panel" aria-labelledby="proof-label">[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
const blocks = [{ id: 'map', type: 'figure', src: 'map.png', alt: '' }];
const saved = /** @type {any} */ ({ section: { blocks }, fields: [], rev: '1' });
const diffs = [390, 768, 1024, 1280, 1440].map((width) => ({ width, changed_px: 0 }));

/** The Proof's lines in page order under its headline, each element's own words, skipping empty ones. */
function lines(/** @type {Document} */ doc) {
  return [...doc.querySelectorAll('#proof-findings > *')].filter((node) => !node.hasAttribute('hidden'))
    .map((node) => node.localName === 'ul' ? [...node.children].map((row) => row.firstChild?.textContent ?? '')
      : [node.textContent ?? ''])
    .flat().filter(Boolean);
}

test('clean or blocked, the layout line comes first under the headline', () => {
  ok(proof.includes('id="proof-findings"'), 'the Proof markup is read from index.html');
  const { document } = new JSDOM(`<!doctype html><main>${proof}</main>`).window;
  const { showBundle } = mountStandaloneProof(/** @type {any} */ (document), () => {});
  showBundle(saved, { bundle: /** @type {any} */ ({ status: 'pass', rev: '1', laws: [], diffs }) });
  match(lines(document)[0], /^The live page matches the canvas at all 5 widths\./, 'clean');
  const law = { id: 'missing-alt', status: 'fail', measured: 1 };
  showBundle(saved, { bundle: /** @type {any} */ ({ status: 'fail', rev: '1', laws: [law], diffs }),
    findings: [{ law: 'missing-alt', blockId: 'map', widths: [390] }] });
  equal(document.getElementById('proof-state')?.textContent, 'Blocked');
  const said = lines(document);
  match(said[0], /^The live page matches the canvas at all 5 widths\. 1 issue needs a fix\b/, said.join(' | '));
  ok(!said.slice(1).some((line) => /live page matches|^Layout/.test(line)), `said once: ${said.join(' | ')}`);
});
