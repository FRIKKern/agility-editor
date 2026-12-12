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
  const tabStops = () => [...doc.querySelectorAll('a[href], button, [data-slot=button], [tabindex="0"]')]
    .filter((node) => !node.closest('[hidden]'))
    .map((node) => node.id || node.textContent.trim());
  return { doc, group, proof, tabStops, nav: doc.querySelector('.top nav') };
}

test('after a clean check, the result carries a Publish request one Tab on, and the bar keeps its own', () => {
  const { doc, group, proof, tabStops, nav } = fixture();
  const bar = group.querySelector('[data-slot=button]');
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  assert.equal(doc.activeElement, doc.getElementById('proof-status'), 'the result takes focus');
  const here = doc.querySelector('[data-slot=agility-publish-here]');
  assert.equal(doc.getElementById('proof-status').nextElementSibling, here, 'under the result, read there');
  assert.equal(doc.getElementById('proof-next').previousElementSibling, here, 'the next step follows it');
  const stops = tabStops();
  assert.equal(stops[stops.indexOf('proof-status') + 1], 'Publish request', 'one Tab from the result');
  assert.equal(doc.getElementById('check').nextElementSibling, group, 'the bar\'s stays beside Check page');
  assert.deepEqual([nav.style.minBlockSize, group.style.marginBlockStart], ['', ''], 'the header moves nothing');
  const button = here.querySelector('[data-slot=button]');
  assert.equal(button.style.scrollMarginBlock, '1rem', 'Tab brings it in with its ring');
  let pressed = 0;
  bar.addEventListener('click', () => pressed++);
  button.click();
  assert.equal(pressed, 1, 'it presses the bar\'s Publish request');

  // An edit makes the result stale: the result's goes, the bar's says what it waits on.
  proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  assert.equal(here.hidden, true);
  assert.equal(doc.getElementById('check').nextElementSibling, group);
});

test('the result\'s Publish request follows the bar\'s: disabled, with its reason', async () => {
  const { doc, group, proof } = fixture();
  const bar = group.querySelector('[data-slot=button]');
  proof.showBundle(saved, { bundle: clean });
  const button = doc.querySelector('[data-slot=agility-publish-here] [data-slot=button]');
  assert.equal(button.hasAttribute('data-disabled'), false);
  bar.setAttribute('data-disabled', '');
  bar.title = 'Save the draft first';
  bar.setAttribute('aria-describedby', 'agility-publish-note-1');
  await new Promise((done) => setTimeout(done));
  assert.deepEqual([button.hasAttribute('data-disabled'), button.title, button.getAttribute('aria-describedby')],
    [true, 'Save the draft first', 'agility-publish-note-1']);
  let pressed = 0;
  bar.addEventListener('click', () => pressed++);
  button.click();
  assert.equal(pressed, 0, 'a disabled one presses nothing');
});

test('after a check that blocks, the result carries no Publish request and keeps focus', () => {
  const { doc, group, proof, tabStops } = fixture();
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  const here = doc.querySelector('[data-slot=agility-publish-here]');
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  assert.equal(here.hidden, true, 'a running check hides it');
  proof.showFocused(() => proof.showBundle(saved, { bundle: blocked }));
  assert.equal(doc.activeElement, doc.getElementById('proof-status'));
  assert.equal(here.hidden, true);
  assert.equal(doc.getElementById('check').nextElementSibling, group);
  assert.notEqual(tabStops()[tabStops().indexOf('proof-status') + 1], 'Publish request');
  // A check that couldn't run lets nothing publish either.
  proof.showFocused(() => proof.showBundle(saved, { bundle: clean }));
  assert.equal(here.hidden, false, 'a clean result shows the same one again');
  proof.showFocused(() => proof.showProof('Couldn’t check', 'This version wasn’t checked. Try again.'));
  assert.equal(here.hidden, true);
  assert.equal(doc.querySelectorAll('[data-slot=agility-publish-here]').length, 1, 'one, reused');
});

test('focus on the result\'s Publish request goes back to the result as it goes', () => {
  const { doc, proof } = fixture();
  proof.showBundle(saved, { bundle: clean });
  const button = doc.querySelector('[data-slot=agility-publish-here] [data-slot=button]');
  button.tabIndex = 0;
  button.focus();
  assert.equal(doc.activeElement, button);
  proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  assert.equal(doc.activeElement, doc.getElementById('proof-status'));
});

test('without the header, in the editor\'s own bar, a result carries no Publish request', () => {
  const { doc, group, proof } = fixture();
  delete group.dataset.besideCheck;
  proof.showBundle(saved, { bundle: clean });
  assert.equal(doc.querySelector('[data-slot=agility-publish-here]'), null);
  assert.equal(doc.getElementById('check').nextElementSibling, group);
});
