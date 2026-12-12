import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountStandaloneProof } from './standalone-proof.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const body = page.slice(page.indexOf('<body>') + 6, page.indexOf('<ui-dialog'));
const saved = { section: createM1Page(), fields: [], rev: '1' };
const widths = [320, 375, 768, 1280, 1440];
const clean = { status: 'pass', rev: 1, laws: [], diffs: widths.map((width) => ({ width, changed_px: 0 })) };
const blocked = { ...clean, status: 'fail', laws: [{ id: 'missing-alt', status: 'fail', measured: 1 }] };

function fixture() {
  const { window } = new JSDOM(`<!doctype html>${body}`);
  const doc = window.document;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  // As standalone-header.js leaves it: Publish request beside Check page, with its reason.
  const group = doc.createElement('div');
  group.dataset.slot = 'agility-publish';
  group.dataset.besideCheck = '';
  const host = doc.createElement('ui-button');
  const slot = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
  slot.dataset.slot = 'button';
  slot.textContent = 'Publish request';
  host.append(slot);
  const note = doc.createElement('small');
  note.textContent = 'Run Check page first.';
  group.append(host, note);
  doc.getElementById('check').after(group);
  const proof = mountStandaloneProof(doc, () => {});
  const tabStops = () => [...doc.querySelectorAll('a[href], button, [tabindex="0"]')]
    .map((node) => node.id || node.textContent.trim());
  return { doc, group, proof, tabStops, nav: doc.querySelector('.top nav') };
}

test('after a clean check, Publish request is the next Tab stop after the result, drawn and read there', () => {
  const { doc, group, proof, tabStops, nav } = fixture();
  assert.equal(doc.getElementById('check').nextElementSibling, group, 'unchecked, it sits beside Check page');
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  assert.equal(doc.activeElement, doc.getElementById('proof-status'), 'the result takes focus');
  const stops = tabStops();
  assert.equal(stops[stops.indexOf('proof-status') + 1], 'Publish request', 'one Tab from the result');
  assert.equal(doc.getElementById('proof-status').nextElementSibling, group, 'in the DOM where it is drawn');
  assert.equal(doc.getElementById('proof-next').previousElementSibling, group, 'the next step follows it');
  assert.equal(group.querySelectorAll('button').length, 1, 'the same button, moved: no copy');
  assert.equal(group.querySelector('button').style.scrollMarginBlock, '1rem', 'Tab brings it in with its ring');
  assert.match(nav.style.minBlockSize, /^\d+(\.\d+)?px$/, 'the nav keeps its height, so the canvas stays');
  doc.defaultView.dispatchEvent(new doc.defaultView.Event('resize'));
  assert.equal(nav.style.minBlockSize, '', 'until a new window size lays the header out again');

  // An edit makes the result stale: back beside Check page, where it says what it waits on.
  proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  assert.equal(doc.getElementById('check').nextElementSibling, group);
  assert.deepEqual([nav.style.minBlockSize, group.style.marginBlockStart], ['', '']);
});

test('after a check that blocks, Publish request stays beside Check page and focus stays on the result', () => {
  const { doc, group, proof, tabStops } = fixture();
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  assert.equal(doc.getElementById('check').nextElementSibling, group, 'a running check puts it back');
  proof.showFocused(() => proof.showBundle(saved, { bundle: blocked }));
  assert.equal(doc.activeElement, doc.getElementById('proof-status'));
  assert.equal(doc.getElementById('check').nextElementSibling, group);
  assert.notEqual(tabStops()[tabStops().indexOf('proof-status') + 1], 'Publish request');
  // A check that couldn't run lets nothing publish either.
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  proof.showFocused(() => proof.showProof('Couldn’t check', 'This version wasn’t checked. Try again.'));
  assert.equal(doc.getElementById('check').nextElementSibling, group);
});

test('a Publish request with focus is not moved from under the author', () => {
  const { doc, group, proof } = fixture();
  group.querySelector('button').focus();
  proof.showBundle(saved, { bundle: clean });
  assert.equal(doc.getElementById('check').nextElementSibling, group);
  assert.equal(doc.activeElement, group.querySelector('button'));
});

test('without the header, in the editor\'s own bar, Publish request is never moved', () => {
  const { doc, group, proof } = fixture();
  delete group.dataset.besideCheck;
  proof.showBundle(saved, { bundle: clean });
  assert.equal(doc.getElementById('check').nextElementSibling, group);
});
