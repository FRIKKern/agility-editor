// The summary beside the surface switch follows the Proof: before a check it says what the Proof says, and counts the
// problems on Web only once the Proof lists them.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountStandaloneProof } from './standalone-proof.js';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const PROOF = `<div id="proof-status" role="status"><p id="proof-state">Unchecked</p><p id="proof-summary"></p>
  <ul id="proof-issues"></ul><p id="proof-empty" hidden></p><div id="proof-surfaces" hidden></div>
  <p id="proof-parity"></p><p id="proof-warnings"></p></div><p id="proof-next" hidden></p>`;
const blocks = [
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'go', type: 'action', label: 'Return to the top', href: '#nowhere' },
];
/** @type {import('./standalone-shell.js').Draft} */
const saved = /** @type {any} */ ({ section: { id: 'story', type: 'section', blocks }, rev: '2' });
const result = (status) => ({
  bundle: { status, rev: '2', diffs: [1280, 390].map((width) => ({ width, changed_px: 0 })), laws: [] },
});

test('before a check the summary says what the Proof says; after one it counts what the Proof lists', async () => {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>${PROOF}
    ${['mail-preview', 'tui-preview'].map((id) => `<section id="${id}" hidden><p role="status"></p></section>`)
    .join('')}`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const proof = mountStandaloneProof(document, () => {});
  const regions = { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } };
  const parity = mountSurfaceParity($('[data-slot=agility-surface-bar]'), regions, () => {}, $('#proof-surfaces'));
  const web = () => $('[data-slot=agility-surface-parity] [data-surface=web]').textContent;
  const line = () => $('[data-slot=agility-surface-parity]').textContent;
  parity.sync(saved.section);
  await parity.settled();
  equal(web(), 'Unchecked', 'the dead link is not counted while the Proof lists nothing');
  equal(line().split(' · ')[0], 'Unchecked');
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  equal(web(), 'Checking');
  proof.showBundle(saved, result('pass'));
  equal($('#proof-surfaces').hidden, false);
  equal(web(), '1 problem on Web', 'once the Proof lists it, the summary counts it');
  proof.showProof('Unchecked', 'Draft changed since the last check. Run Check page again.');
  equal(web(), 'Unchecked');
  proof.showBundle(saved, result('fail'));
  equal(web(), '1 problem on Web', 'a blocked Proof lists the problems on Web too');
  proof.showProof('Blocked', 'Check page could not reach the server.');
  equal(web(), 'Blocked', 'a check that failed lists nothing, so the summary says what the Proof says');
});
