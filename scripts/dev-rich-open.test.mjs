// What an author sees and gets in an open formatted paragraph, in a real Chrome: an emptied one shows nothing of its
// old words, as the plain box, and a double-click puts the caret at the letter it lands on, also after line breaks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { caret, CTRL, writing } from '../test-support/rich-writing.mjs';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };
const WORDS = 'A lamp should light the page and not the room, so we made the shade deep and the arm long.';
const P1 = `document.querySelector('[data-block-id=p1] p')`;

for (const width of [1440, 390]) for (const scheme of /** @type {const} */ (['light', 'dark']))
  test(`an emptied paragraph shows no old words, ${width} ${scheme}`, options, async (t) => {
    const page = await writing(t, width, scheme, WORDS), { evaluate, press, type, shot, block } = page;
    await page.loaded();
    await page.open(3);
    await press('a', CTRL);
    await press('Backspace');
    await until(() => evaluate(`!!${P1}.querySelector('.ProseMirror')`), 'the open box');
    await shot('rich-emptied');
    assert.equal(await evaluate(`${P1}.innerText.trim()`), '');
    assert.ok(await evaluate(`${P1}.getBoundingClientRect().height + 1
      >= parseFloat(getComputedStyle(${P1}).lineHeight)`), 'room for a line');
    await type('New words');
    assert.equal(await evaluate(`${P1}.innerText.trim()`), 'New words');
    await press('Escape');
    await until(async () => (await block()).text === 'New words', 'the new words');
  });

test('a paragraph with no words yet still shows its name', options, async (t) => {
  const page = await writing(t, 1440, 'light', {});
  const { evaluate, press, type } = page;
  await page.loaded();
  await evaluate(`document.querySelector('bp-agility').focusBlock('p1')`);
  await press('Enter');
  await until(() => evaluate(`!!${P1}.querySelector('.ProseMirror')`), 'the open box');
  assert.equal(await evaluate(`${P1}.innerText.trim()`), 'Paragraph');
  await type('Words');
  assert.equal(await evaluate(`${P1}.innerText.trim()`), 'Words');
});

const LINES = 'First line\nsecond line\nthird line';
const cases = /** @type {const} */ ([['plain words', { text: LINES }], ['italic and a link over the breaks', {
  content: portableParagraph([{ text: 'First ' }, { text: 'line\nsecond', italic: true },
    { text: ' line\nthird', href: 'https://example.org/guide' }, { text: ' line' }]) }]]);
for (const [name, words] of cases) test(`a double-click after line breaks, ${name}`, options, async (t) => {
  const page = await writing(t, 1440, 'light', words), { evaluate, press } = page;
  await page.loaded();
  const got = [];
  for (const at of [3, LINES.indexOf('cond'), LINES.indexOf('ird')]) {
    await page.open(at);
    got.push([at, (await evaluate(caret))[0]]);
    await press('Escape');
  }
  assert.ok(got.every(([want, is]) => want === is), JSON.stringify(got));
});

test('a double-click after a line break typed here and saved', options, async (t) => {
  const page = await writing(t, 1440, 'light', 'First line'), { evaluate, press, type, block } = page;
  await page.loaded();
  await page.open(3);
  await press('End');
  await press('Enter', SHIFT);
  await type('second line');
  await press('Escape');
  await until(async () => (await block()).text === 'First line\nsecond line', 'both lines');
  await until(() => evaluate(`!${EDITOR}.readOnly`), 'the save, whose own line above the page then goes');
  await page.open('First line\nsec'.length);
  assert.equal((await evaluate(caret))[0], 'First line\nsec'.length);
});
