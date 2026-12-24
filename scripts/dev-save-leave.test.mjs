// Closing the tab, reloading or going elsewhere from Agility's own page, in a real browser: the author is asked while
// something could be lost, and never when all is saved. The page has no navigation of its own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepFormOpen } from '../test-support/details.mjs';
import { openLeaveTab } from '../test-support/leave-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { MOD, PANEL } from './lib/keyboard-journey.mjs';

const options = { skip: !findChrome(), timeout: 120000 };
const HOW = /** @type {const} */ (['reload', 'close', 'away']);
const BOX = 'bp-agility [data-slot=agility-text]';
const SAID = `document.getElementById('draft-error').textContent`;
const edit = (/** @type {string} */ heading) =>
  `editor.apply({ op: 'patch-block', id: 'h1', set: { heading: ${JSON.stringify(heading)} } })`;

/** Leaves in every way, and stays. @param {Awaited<ReturnType<typeof openLeaveTab>>} tab @param {string} when */
async function asked({ leave }, when) {
  for (const how of HOW) assert.equal(await leave(how), true, `${how} ${when}`);
}

test('leaving during a save asks first, and after it is confirmed does not', options, async (t) => {
  const tab = await openLeaveTab(t);
  const { evaluate, wait, hold, answer, leave, ready, heading } = tab;
  await hold();
  assert.equal(await evaluate(edit('Typed here')), true);
  await wait('window.held === true');
  assert.equal(await evaluate(SAID), 'Saving…');
  await asked(tab, 'during a save');
  assert.equal(await evaluate(SAID), 'Saving…', 'and the page is as it was');
  await answer(200);
  await wait('!editor.readOnly');
  assert.equal(await leave('reload'), false, 'it is saved');
  await ready();
  assert.equal(await heading(), 'Typed here');
  assert.equal(await leave('close'), false, 'nothing is changed since the reload');
});

test('leaving after a failed save asks first, until the change is taken back', options, async (t) => {
  const tab = await openLeaveTab(t);
  const { evaluate, wait, hold, answer, leave, ready, heading } = tab;
  const before = await heading();
  for (const status of [0, 500, 413, 400]) {
    await hold();
    assert.equal(await evaluate(edit(`Refused ${status}`)), true);
    await wait('window.held === true');
    await answer(status);
    await wait(`!editor.readOnly && ${SAID}.startsWith('Draft not saved.')`);
    await asked(tab, `after ${status || 'a lost connection'}`);
  }
  for (let step = 0; step < 4; step++) {
    assert.equal(await evaluate('editor.undo()'), true);
    await wait('!editor.readOnly');
  }
  assert.equal(await heading(), before);
  assert.equal(await leave('reload'), false, 'taken back, and that is saved');
  await ready();
  assert.equal(await heading(), before);
});

test('leaving with words in an open text box asks first', options, async (t) => {
  const tab = await openLeaveTab(t);
  const { evaluate, wait, press, type, leave, ready, heading } = tab;
  await evaluate(`editor.focusBlock('h1')`);
  await press('Enter');
  await wait(`!!document.querySelector('${BOX}')`);
  assert.equal(await leave('reload'), false, 'an open box with nothing written in it');
  await ready();
  await evaluate(`editor.focusBlock('h1')`);
  await press('Enter');
  await press('a', MOD);
  await type('Half a line');
  await asked(tab, 'with words in the box');
  assert.equal(await evaluate(`document.querySelector('${BOX}').value`), 'Half a line', 'the words are still there');
  await press('Escape');
  await wait(`!document.querySelector('${BOX}') && !editor.readOnly`);
  assert.equal(await leave('reload'), false, 'Escape saved them');
  await ready();
  assert.equal(await heading(), 'Half a line');
});

test('leaving with words in a block content field asks first, also when they are not valid yet', options, async (t) => {
  const tab = await keepFormOpen(await openLeaveTab(t));
  const { evaluate, wait, press, type, leave, ready } = tab;
  const field = (/** @type {string} */ name) => `document.querySelector('${PANEL} [name=${name}]')`;
  await evaluate(`editor.focusBlock('h1')`);
  await evaluate(`${field('heading')}.focus()`);
  await press('a', MOD);
  await type('Half a line');
  await asked(tab, 'with words in Heading');
  await press('Tab');
  await wait(`!editor.readOnly && editor.section.blocks[0].heading === 'Half a line'`);
  // A link target may not hold a space. The field says so only when it is left.
  await evaluate(`${field('anchor')}.focus()`);
  await press('a', MOD);
  await type('opening hours');
  await asked(tab, 'with a link target that is not valid');
  await press('Escape');
  await asked(tab, 'Escape keeps it in its field');
  await evaluate(`${field('anchor')}.focus()`);
  await press('a', MOD);
  await press('Delete');
  await press('Escape');
  assert.equal(await leave('reload'), false, 'emptied it is given up, and the heading is saved');
  await ready();
  assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Half a line');
});

test('adding and selecting blocks, with nothing written and all saved, never asks', options, async (t) => {
  const { evaluate, wait, click, leave } = await openLeaveTab(t);
  const press = async (/** @type {string} */ selector) => {
    await wait(`!!document.querySelector('${selector}')?.getClientRects().length`);
    await evaluate(`document.querySelector('${selector}').scrollIntoView({ block: 'center' })`);
    await click(selector);
  };
  for (const template of ['split-feature', 'list', 'form-group']) {
    const count = await evaluate('editor.section.blocks.length');
    await press('ui-popover[data-slot=agility-block-popover]:defined ui-popover-trigger:defined button');
    await press(`li[data-template-id=${template}] [data-slot=button]`);
    await wait(`editor.section.blocks.length > ${count} && !editor.readOnly`);
    assert.equal(await evaluate(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`), true, template);
  }
  const warned = await evaluate(`editor.section.blocks.filter(({ id }) => {
    editor.focusBlock(id);
    return !dispatchEvent(new Event('beforeunload', { cancelable: true }));
  }).map(({ id }) => id)`);
  assert.deepEqual(warned, []);
  assert.equal(await leave('close'), false);
});
