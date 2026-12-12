// Show leads from a Proof issue to the field that fixes it. Fixing it saves the page, the Proof reads Not checked yet
// and its Show is gone, so Back to Proof lands on the Proof result: focusable, though no Tab stop, until a check.
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountStandaloneProof } from './standalone-proof.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const proof = /<section class="panel" aria-labelledby="proof-label">[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';

test('Back to Proof lands on the Proof result after the fix turned it Not checked yet', () => {
  ok(proof.includes('id="proof-status"'), 'the Proof markup is read from index.html');
  const { document } = new JSDOM(`<!doctype html><main>${proof}</main>`).window;
  /** @type {(() => void)[]} */ const backs = [];
  const { showProof, showBundle } = mountStandaloneProof(/** @type {any} */ (document), (_id, onBack) => {
    backs.push(onBack);
  });
  const blocks = [{ id: 'map', type: 'figure', src: 'map.png', alt: '' }];
  const law = { id: 'missing-alt', status: 'fail', measured: 1 };
  showBundle(/** @type {any} */ ({ section: { blocks }, fields: [], rev: '1' }), {
    bundle: /** @type {any} */ ({ status: 'fail', rev: '1', laws: [law], diffs: [{ width: 390, changed_px: 0 }] }),
    findings: [{ law: 'missing-alt', blockId: 'map', widths: [390] }],
  });
  const show = /** @type {HTMLElement} */ (document.querySelector('#proof-issues [data-slot=button]'));
  ok(show, 'the issue has Show');
  show.click();
  equal(backs.length, 1, 'Show leads to the block');

  showProof('Not checked yet'); // the fix saved the page
  const status = /** @type {HTMLElement} */ (document.getElementById('proof-status'));
  equal(status.getAttribute('tabindex'), '-1', 'Not checked yet is no Tab stop');
  equal(show.isConnected, false, 'its Show is gone');
  backs[0]();
  equal(document.activeElement, status, 'Back to Proof lands on the Proof, not the page body');
});
