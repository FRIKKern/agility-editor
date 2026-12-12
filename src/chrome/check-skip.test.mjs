// "Go to Check page" is the next Tab stop after the canvas: first in the inspector, drawn only while focused, it puts
// focus on Check page in the header, and it is held while Check page is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { CHECK_SKIP_LABEL, mountCheckSkip } from './check-skip.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
// The page's body only: jsdom can't parse the head's nested rules. Its module script never runs here.
const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const html = source.slice(source.indexOf('<body'));

function page() {
  const { window } = new JSDOM(html);
  const doc = window.document;
  const editor = doc.querySelector('bp-agility');
  const inspector = doc.querySelector('.inspector');
  const panel = doc.createElement('section');
  inspector.append(panel);
  const skip = mountCheckSkip(doc, inspector);
  assert.ok(skip);
  return { doc, editor, inspector, panel, ...skip };
}

test('Go to Check page comes right after the canvas: first in the inspector, before its panels', () => {
  const { editor, inspector, panel, host, slot } = page();
  assert.equal(editor.nextElementSibling, inspector, 'the inspector follows the canvas');
  assert.equal(inspector.firstElementChild, host);
  assert.equal(host.nextElementSibling, panel);
  assert.equal(slot.textContent, CHECK_SKIP_LABEL);
  assert.equal(host.getAttribute('aria-label'), 'Go to Check page');
  assert.ok(host.hasAttribute('focusable-when-disabled'), 'a Tab stop even while Check page is held');
});

test('it is drawn only while focused, in its own row at the inspector’s top', () => {
  const { doc, host, slot } = page();
  assert.equal(host.style.position, 'absolute', 'unseen, and no room in the inspector’s row');
  assert.equal(host.style.clipPath, 'inset(50%)');
  slot.tabIndex = 0;
  slot.focus();
  assert.equal(doc.activeElement, slot);
  assert.equal(host.style.position, 'static', 'in the flow, so it covers nothing');
  assert.equal(host.style.flex, '0 0 100%', 'a row of its own: the panels wrap under it');
  assert.equal(host.style.clipPath, 'none');
  slot.blur();
  assert.equal(host.style.position, 'absolute');
});

test('Enter on it puts focus on Check page, and it is held while Check page is', async () => {
  const { doc, host, slot } = page();
  const check = doc.getElementById('check');
  const button = check.querySelector('[data-slot=button]');
  assert.ok(host.hasAttribute('disabled'), 'held, as Check page is before the draft loads');
  slot.click();
  assert.notEqual(doc.activeElement, button);
  check.removeAttribute('disabled');
  button.removeAttribute('disabled');
  await setImmediate();
  assert.equal(host.hasAttribute('disabled'), false);
  slot.click();
  assert.equal(doc.activeElement, button);
  check.setAttribute('disabled', '');
  await setImmediate();
  assert.ok(host.hasAttribute('disabled'), 'a save holds both');
});
