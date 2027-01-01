import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { devLooks, EDITOR } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };

for (const [id, name] of [['p1', 'Submit label'], ['img', 'Image URL']]) {
  test(`Details gives ${name} the full width under its name`, options, async t => {
    const { open, evaluate, still } = await devLooks(t);
    await open([390, 'compact', 'light', 16]);
    if (id === 'p1') await evaluate(`(() => {
      const page = ${EDITOR}.section;
      page.blocks[1] = { type: 'form', id: 'p1', submit: 'Send', questions: [{ type: 'text', prompt: 'When?' }] };
      ${EDITOR}.section = page;
    })()`);
    await evaluate(`${EDITOR}.select(['${id}']); ${OPEN_DETAILS}`);
    await still();
    if (id === 'img') {
      const button = '.inspector [aria-label="Use a web address"] [data-slot=button]';
      await evaluate(`document.querySelector('${button}').click()`);
      await still();
    }
    const { above, width, full, font } = await evaluate(`(() => {
      const input = document.querySelector('.inspector input[aria-label="${name}"]'), field = input.closest('ui-field');
      const label = field.querySelector('ui-field-label').getBoundingClientRect(), box = input.getBoundingClientRect();
      return { above: label.height > 0 && label.bottom <= box.top, width: box.width,
        full: field.getBoundingClientRect().width, font: getComputedStyle(input).fontSize };
    })()`);
    ok(width > 0 && above, `${name} above its box (${width} of ${full} px)`);
    equal(width, full);
    equal(font, '14px');
  });
}

test('Level keeps room for both digits and arrows when 12 brings up an error', options, async t => {
  const { open, evaluate, send, still } = await devLooks(t);
  const widths = [];
  for (const size of [16, 32]) {
    await open([320, 'compact', 'dark', size]);
    await evaluate(`${EDITOR}.select(['h1']); ${OPEN_DETAILS}`);
    await still();
    const level = "document.querySelector('.inspector [name=level]')";
    await evaluate(`${level}.focus(); ${level}.select()`);
    await send('Input.insertText', { text: '12' });
    await still();
    const [value, error, width] = await evaluate(`(() => {
      const box = ${level}, error = box.closest('ui-field').querySelector('ui-field-error');
      return [box.value, error.checkVisibility() && error.innerText, box.getBoundingClientRect().width];
    })()`);
    equal(value, '12');
    equal(error, 'Level must be 1 to 6.');
    widths.push(width);
  }
  deepEqual(widths, [52, 104]);
});
