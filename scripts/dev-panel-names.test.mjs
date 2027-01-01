import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { DETAILS, keepFormOpen } from '../test-support/details.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { devLooks, EDITOR } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

test('names and edges in Details', { skip: !findChrome(), timeout: 90000 }, async (t) => {
  const { open, evaluate, still } = await keepFormOpen(await devLooks(t));
  const page = createM1Page();
  page.blocks[1] = { id: 'p1', type: 'form', submit: 'Send', questions: [{ id: 'q', type: 'text', label: 'When?' }] };
  const select = async (id) => {
    await evaluate(`(${EDITOR}.select(['${id}']), true)`);
    await still();
  };
  await t.test('at 544px with double text, Details stays beside + Block for a paragraph', async () => {
    await open([544, 'compact', 'light', 32]);
    await select('p1');
    const [add, details] = await evaluate(`['.inspector [data-slot=agility-panel-add] button', '${DETAILS}']
      .map(s => document.querySelector(s).getBoundingClientRect().top)`);
    ok(add > 0);
    equal(details, add);
  });
  for (const width of [320, 390]) {
    await open([width, 'compact', 'light', 16], page);
    await select('h1');
    await t.test(`Details ends at the edge of Text at ${width}px`, async () => {
      const [box, button] = await evaluate(`['.inspector [name=heading]', '${DETAILS}']
        .map(s => document.querySelector(s).getBoundingClientRect().right)`);
      ok(box > 0);
      equal(button, box);
    });
  }
  await t.test('Level has room for a digit and its arrows beside its name', async () => {
    const [width, beside] = await evaluate(`(() => {
      const box = document.querySelector('.inspector [name=level]');
      const r = box.getBoundingClientRect(), label = box.closest('ui-field').querySelector('ui-field-label');
      return [r.width, label.getBoundingClientRect().right <= r.left];
    })()`);
    ok(beside && width >= 44 && width <= 64, `Level is ${width}px wide`);
  });
  for (const [id, selector] of [['h1', '[name=anchor]'], ['p1', '[name=form-submit]'], ['img', '[name=src]'],
    ['a1', '[name=href]'], ['a1', '[data-slot=select-trigger]']]) {
    await t.test(`the name stands above ${selector}`, async () => {
      await select(id);
      const gap = await evaluate(`(() => {
        const box = document.querySelector('.inspector [data-block-type]:not([hidden]) ${selector}');
        const label = box.closest('ui-field').querySelector('ui-field-label');
        if (!box.checkVisibility() || !label.checkVisibility()) return -1;
        return box.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
      })()`);
      ok(gap >= 0, `${gap}px from the bottom of the name to the top of the field`);
    });
  }
});

test('Level keeps room for both digits when the error appears', { skip: !findChrome() }, async (t) => {
  const { open, evaluate, still, send } = await keepFormOpen(await devLooks(t));
  await open([320, 'compact', 'light', 32]);
  await evaluate(`${EDITOR}.select(['h1'])`);
  await still();
  const level = "document.querySelector('.inspector [name=level]')";
  const width = () => evaluate(`${level}.getBoundingClientRect().width`);
  const before = await width();
  await evaluate(`${level}.focus(), ${level}.select()`);
  await send('Input.insertText', { text: '12' });
  await still();
  equal(await evaluate(`${level}.value`), '12');
  const error = `${level}.closest('ui-field').querySelector('ui-field-error')`;
  equal(await evaluate(`${error}.innerText`), 'Level must be 1 to 6.');
  equal(await width(), before);
});

test('Tab from Choose image reaches Alt text in the closed line at 816px', { skip: !findChrome() }, async (t) => {
  const tab = await devLooks(t);
  await tab.open([816, 'wide', 'light', 16]);
  await tab.evaluate(`${EDITOR}.select(['img'])`);
  await tab.still();
  const choose = '.inspector ui-button[aria-label="Choose image…"] [data-slot=button]';
  await tab.evaluate(`document.querySelector('${choose}').focus()`);
  await keyboard(tab).press('Tab');
  equal(await tab.evaluate('document.activeElement.name || document.activeElement.getAttribute("aria-label")'), 'alt');
});
