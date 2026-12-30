// Agility's own page, whole: the author checks off a task that still says its starter words. What Publish request
// says of the page follows the words, not the check.
import { deepEqual, match } from 'node:assert/strict';
import { test } from 'node:test';
import { publishNote } from '../src/chrome/proof-headline.js';
import { readerNotes } from '../src/chrome/standalone-proof.js';
import { createNewPage } from '../src/model/new-page.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const COUNTED = /^Checked: 1 block with starter words\. It doesn’t block publishing\./;
const READY = /^This version of the page passed Check page and is ready to publish\./;

test('a task with starter words is counted until the author writes their own, checked or not', async (t) => {
  const start = createNewPage();
  start.blocks[0].heading = 'Packing';
  start.blocks[1] = /** @type {any} */ ({ type: 'list', task: true, id: 'p1', items: ['Milk', 'Second point'] });
  const p = await ownPage(t, start);
  p.s.hold = false;
  p.editor.focusBlock('p1');
  await settled();
  const find = (/** @type {string} */ what) => /** @type {any} */ (p.document.querySelector(what));
  const apply = async () => {
    find('ui-button[aria-label=Apply] [data-slot=button]').click();
    await p.s.settle();
  };
  const mark = async (/** @type {boolean} */ checked) => {
    const box = find('ui-checkbox[aria-label="Item 2 completed"]');
    box.checked = checked;
    box.dispatchEvent(new p.document.defaultView.Event('change', { bubbles: true }));
    await apply();
  };
  const items = () => p.s.page.section.blocks[1].items;
  const said = () => publishNote(0, readerNotes(p.s.page));
  match(said(), COUNTED);

  await mark(true);
  deepEqual(items(), ['Milk', { text: 'Second point', checked: true }]);
  match(said(), COUNTED);
  await mark(false);
  deepEqual(items(), ['Milk', { text: 'Second point', checked: false }]);
  match(said(), COUNTED);

  const field = find('input[aria-label="Item 2"]');
  field.value = 'Eggs';
  field.dispatchEvent(new p.document.defaultView.Event('input', { bubbles: true }));
  await apply();
  deepEqual(items(), ['Milk', { text: 'Eggs', checked: false }]);
  match(said(), READY);
});
