// Publish request on Agility's own page while a save has no answer: nobody knows what the server has, so it stays off,
// also when the version before the save was clean, or its check comes in late. Once the save is known to be stored, that
// version must be checked first. Whole, and without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { LIMIT } from '../src/chrome/standalone-request.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const clean = (/** @type {string} */ rev) => ({ status: 'pass', rev, laws: [],
  diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) });

/** A page whose first version is clean, and what is asked to be published. @param {any} t */
async function open(t) {
  const p = await ownPage(t), /** @type {string[]} */ asked = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  p.editor.addEventListener('bp-agility:publish-request', (/** @type {any} */ { detail }) => {
    asked.push(detail.rev);
  });
  const button = () => /** @type {any} */ (p.document.querySelector('ui-button[aria-label="Publish request"]'));
  ok(button(), 'there is a Publish request');
  /** Whether a press on it asks for anything, and with the check of version `rev` coming in just before. */
  const asks = async (/** @type {string} */ rev = '') => {
    if (rev) p.editor.setProof(clean(rev));
    await settled();
    const before = asked.length;
    const slot = button().querySelector('[data-slot=button]'), off = button().hasAttribute('disabled');
    slot.click();
    await settled();
    equal(asked.length > before, !off, 'the button does what it looks like');
    // Past the button too: the editor itself must say no.
    if (off) {
      button().removeAttribute('disabled');
      slot.removeAttribute('data-disabled');
      slot.click();
      button().setAttribute('disabled', '');
      slot.setAttribute('data-disabled', '');
    }
    await settled();
    equal(asked.length > before, !off, 'the button is on exactly when a press asks');
    return !off;
  };
  equal(await asks('1'), true, 'a clean version can be published');
  const giveUp = async () => { t.mock.timers.tick(LIMIT + 2000); await settled(); };
  return { ...p, asks, asked, giveUp, retry: () => p.press(p.byId('retry-save')) };
}
/** Not as it is, and not with the late check of the version before. @param {any} p @param {string} when */
async function off(p, when) {
  deepEqual([await p.asks(), await p.asks('1')], [false, false], when);
}
/** The save is known to be stored as version `rev`. @param {any} p @param {string} rev */
async function stored(p, rev) {
  equal(p.s.page.rev, rev);
  await off(p, 'stored, and not checked');
  equal(await p.asks(rev), true, 'checked');
  equal(p.asked.at(-1), rev, 'it asks for the version that is stored');
}

for (const how of /** @type {const} */ (['before', 'after'])) {
  test(`Publish request after a hanging save (${how}): off until the save is known to be stored`, async (t) => {
    const p = await open(t);
    await p.write('h1', ' mine');
    await off(p, 'while it hangs');
    await p.giveUp();
    await off(p, 'given up');
    // The first arrives now, or never did.
    await p.s.answer(how);
    await off(p, 'nobody has told the page');
    await p.retry();
    await off(p, 'sent again');
    await p.s.settle();
    await stored(p, '2');
  });
}

test('Publish request after a lost answer: off also while the page reads whose version it is', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.s.answer('after');
  await off(p, 'the answer is lost');
  await p.write('p1', ' on');
  await p.s.answer();
  equal(p.s.asked.at(-1), 'GET /api/draft');
  await off(p, 'while it reads');
  await p.giveUp();
  await off(p, 'it could not read');
  await p.retry();
  await p.s.settle();
  await stored(p, '3');
});

test('Publish request stays off when somebody else has saved in between', async (t) => {
  const p = await open(t);
  await p.write('h1', ' mine');
  await p.s.answer('after');
  p.s.theirs('Theirs');
  await p.write('p1', ' on');
  await p.s.settle();
  await off(p, 'a conflict');
  equal(await p.asks(p.s.page.rev), false, 'nor for the version of somebody else');
});
