// Two texts the host has said no to. The page is drawn again after each no, and that takes both boxes away: they are
// put back as they stood, and neither is sent for it. Before, they sent each other for as long as the page was open.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mount, refusals, until } from '../../test-support/refused-page.mjs';
import { createM1Page } from '../model/m1-page.js';

/** A host that says no. A loop is stopped after 60 calls, so it fails and doesn't fill the memory. */
function no(/** @type {any} */ el, /** @type {number} */ after) {
  /** @type {string[]} */ const calls = [];
  el.accept = async (/** @type {any[]} */ ops) => {
    calls.push(ops.map(({ id }) => id).join());
    if (calls.length > 60) return new Promise(() => {});
    if (after) await pause(after);
    throw new Error('No');
  };
  return calls;
}
const settled = () => pause(400);

for (const contract of ['0.1', '0.2']) for (const after of [0, 50]) {
  test(`one press gives one call, contract ${contract}, a no after ${after} ms`, async t => {
    const page = mount(t), { el, box, key, why, heard } = page;
    if (contract === '0.2') {
      el.contract = contract;
      el.section = { ...createM1Page(), _rev: 'r1', field_revs: {} };
    }
    const calls = no(el, after);
    page.open('h1', 'Heading words');
    page.listen();
    key('Escape');
    await until(() => refusals(heard).length, 'the first no is read');
    await settled();
    page.open('p1', 'Paragraph words');
    await settled();
    // Leaving a text sends it once more, as the advice by touch says. With 0.1 that no draws the page again, and a text
    // that is written in and not sent yet is sent as its box goes.
    deepEqual(calls, contract === '0.1' ? ['h1', 'h1', 'p1'] : ['h1', 'h1']);
    calls.length = heard.length = 0;
    key('Escape');
    await until(() => refusals(heard).length, 'the second no is read');
    await settled();
    deepEqual(calls, ['p1']);
    deepEqual([box('h1').value, box('p1').value], ['Heading words', 'Paragraph words']);
    deepEqual([box('h1').readOnly, box('p1').readOnly], [false, false]);
    match(box('h1').title, /^Heading “Hero” not saved: the editor refused the edit: No$/, 'its reason too');
    match(why(), /^Paragraph .* not saved/, 'the newest speaks');
    equal(refusals(await page.heardAll()).length, 1, 'the reason is read once, and the one before not again');

    // Each can still be sent, and the message is gone once both are saved.
    el.accept = async () => ({ rev: `r${calls.push('saved')}`, field_revs: {} });
    for (const id of ['p1', 'h1']) {
      box(id).focus();
      key('Escape');
      await until(() => !box(id), `${id} is saved`);
    }
    equal(why(), '');
    equal(calls.length, 3);
  });
}

test('a text that waited for another save is sent once when that has ended, and then stays', async t => {
  const page = mount(t), { el, box, key } = page, calls = no(el, 50);
  page.open('h1', 'Heading words');
  key('Escape');
  await settled();
  page.open('p1', 'Paragraph words');
  // At once: leaving the heading sends it, and it finds the paragraph's save on its way.
  key('Escape');
  await settled();
  deepEqual(calls, ['h1', 'p1', 'h1']);
  deepEqual([box('h1').value, box('p1').value], ['Heading words', 'Paragraph words']);
});

test('drawn again, a refused text is sent only if it has changed, and the caret keeps its place', async t => {
  const page = mount(t), { el, box, key } = page, calls = no(el, 0);
  page.open('h1', 'Heading words');
  key('Escape');
  await settled();
  box('h1').setSelectionRange(3, 5);
  el.frame = 'compact';
  await settled();
  equal(calls.length, 1, 'unchanged, it is not sent');
  deepEqual([box('h1').selectionStart, box('h1').selectionEnd], [3, 5]);
  page.type('h1', 'Other words');
  el.frame = 'wide';
  await settled();
  equal(calls.length, 2);
  equal(box('h1').value, 'Other words');
});

test('the advice follows what is in the text: words, or nothing', async t => {
  const page = mount(t), { el, box, key, why } = page;
  page.open('h1', 'Hello');
  no(el, 0);
  key('Escape');
  await settled();
  match(why(), /Press Esc in the text to retry\.$/);
  page.type('h1', '');
  equal(why(), '', 'an empty heading has nothing to send');
  key('Enter');
  ok(box('h1').hasAttribute('aria-invalid'));
  equal(why(), '');
  page.type('h1', 'Hello again');
  match(why(), /Press Esc in the text to retry\.$/);
  match(box('h1').title, /not saved: the editor refused the edit: No$/);
  page.type('h1', '');
  key('Escape');
  ok(!box('h1'), 'given up by the author');
  equal(why(), '');
  equal(page.find('agility-recovered'), null, 'what the author threw away is not kept');
});

test('an empty paragraph that could not be deleted says so, and other advice once words are in it', async t => {
  const page = mount(t), { el, box, key, why } = page;
  page.open('p1', '');
  no(el, 0);
  key('Backspace');
  await settled();
  match(why(), /Press Backspace in the text to retry\.$/);
  page.type('p1', 'New words');
  match(why(), /Press Esc in the text to retry\.$/);
  page.type('p1', '');
  match(why(), /Press Backspace in the text to retry\.$/);
  ok(box('p1'));
});

test('while the editor is read-only a redraw doesn’t have the reason read again', async t => {
  const page = mount(t), { el, box, key, heard } = page;
  page.open('h1', 'Hello');
  page.listen();
  el.readOnly = true;
  key('Escape');
  await until(() => refusals(heard).length, 'the reason is read');
  for (let i = 0; i < 5; i++) { el.refreshValues(); await pause(20); }
  match(box('h1').title, /not saved: the editor is read-only$/);
  equal(refusals(await page.heardAll()).length, 1);
  el.readOnly = false;
  el.refreshValues();
  await pause(20);
  equal(el.section.blocks[0].heading, 'Hello', 'once it may be saved, it is');
});
