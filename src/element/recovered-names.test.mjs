// What a screen reader hears of the dialog with texts to fetch: its name once, and the list in it by another name.
import { equal, notEqual, ok } from 'node:assert/strict';
import test from 'node:test';
import { open, settled } from '../../test-support/recovered-page.mjs';
import { createM1Page } from '../model/m1-page.js';

test('the list in the dialog isn’t named as the dialog is', async t => {
  const page = open(t);
  await page.refused('h1', 'Words');
  page.el.section = createM1Page();
  await settled();
  page.show();
  const list = page.dialog().querySelector('[data-slot=agility-recovered-list]');
  equal(page.dialog().querySelector('ui-dialog-title').textContent, 'Recovered text');
  ok(list.getAttribute('aria-label'));
  notEqual(list.getAttribute('aria-label'), 'Recovered text');
});
