// Recovered text beside other things: another editor on the page, other messages in the bar, and focus after the
// dialog.
import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { open, settled, SOME } from '../../test-support/recovered-page.mjs';
import { document } from '../../test-support/refused-page.mjs';
import { putSaid } from '../chrome/said-place.js';
import { createM1Page } from '../model/m1-page.js';

test('each of two editors asks for its own texts', async t => {
  const one = open(t), two = open(t);
  for (const page of [one, two]) {
    await page.refused('h1', 'Words');
    page.el.section = createM1Page();
    await settled();
  }
  two.show();
  two.button('Remove').click();
  two.close();
  equal(one.asks(), true, 'the first still holds its words');
  one.show();
  one.button('Remove').click();
  equal(one.asks(), false);
});

test('a newer message takes the line, and the button stays; the line is back after it', async t => {
  const page = open(t), { el } = page, saving = document.createElement('p');
  ok(putSaid(el, [saving], 'saving'));
  await page.refused('h1', 'Words');
  el.section = createM1Page();
  await settled();
  equal(page.line(), SOME);
  saving.textContent = 'Saving…';
  await pause(20);
  equal(saving.parentElement.hidden, false);
  equal(page.line(), '');
  ok(page.slot());
  saving.textContent = '';
  await pause(20);
  equal(page.line(), SOME);
});

test('after the dialog focus is on the button, or in the text as a redraw has put it back', async t => {
  const page = open(t), { el } = page;
  await page.refused('h1', 'Words');
  el.section = createM1Page();
  await settled();
  document.activeElement.blur();
  page.show();
  page.slot().tabIndex = 0;
  page.close();
  equal(document.activeElement, page.slot());
  await page.refused('p1', 'Half a sentence');
  const box = page.box('p1');
  box.focus();
  box.setSelectionRange(4, 9);
  page.show();
  page.button('Close').closest('ui-dialog-content').hidden = false;
  page.button('Close').focus();
  el.frame = 'compact';
  await settled();
  ok(page.box('p1') !== box, 'it was drawn again');
  page.close();
  equal(document.activeElement, page.box('p1'));
  deepEqual([page.box('p1').selectionStart, page.box('p1').selectionEnd], [4, 9]);
});
