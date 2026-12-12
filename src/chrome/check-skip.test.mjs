// "Go to Check page" is the next Tab stop after the canvas: drawn under it only while focused, it puts focus on Check
// page in the header, and it is held while Check page is.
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
  /** @type {unknown[]} */ const scrolls = [];
  window.HTMLElement.prototype.scrollIntoView = function (options) { scrolls.push(options); };
  const skip = mountCheckSkip(doc, editor);
  assert.ok(skip);
  return { doc, editor, scrolls, ...skip };
}

test('Go to Check page comes right after the canvas, before the inspector', () => {
  const { editor, host, slot } = page();
  assert.equal(editor.nextElementSibling, host);
  assert.equal(host.nextElementSibling?.localName, 'aside', 'the inspector follows it');
  assert.equal(slot.textContent, CHECK_SKIP_LABEL);
  assert.equal(host.getAttribute('aria-label'), 'Go to Check page');
  assert.ok(host.hasAttribute('focusable-when-disabled'), 'a Tab stop even while Check page is held');
});

test('it is drawn only while focused, in its own row under the canvas', () => {
  const { doc, host, slot, scrolls } = page();
  assert.equal(host.style.position, 'absolute', 'unseen, and no row in the wide grid');
  assert.equal(host.style.clipPath, 'inset(50%)');
  slot.tabIndex = 0;
  slot.focus();
  assert.equal(doc.activeElement, slot);
  assert.equal(host.style.position, 'static', 'in the flow, so it covers nothing');
  assert.equal(host.style.clipPath, 'none');
  assert.equal(host.style.scrollMarginBlock, '1rem 38dvh', 'kept clear of the inspector sheet');
  assert.deepEqual(scrolls, [{ block: 'nearest', inline: 'nearest', behavior: 'instant' }],
    'focus scrolls it above the sheet: a Tab’s own scroll left it under the sheet below 1660 px');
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
