// In headless Chrome at 1440 and 390 px: letters are typed one at a time at the end of a paragraph, and the lines over
// the one that is written stand still in every picture. With `text-wrap: pretty` on the text "Nob" took "Supper" down a
// line, and "Nobody d" gave it back. And the paragraph breaks at the same words when it is read as when it is written
// in, just as a new line has begun, so that opening and closing it moves nothing either.
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR } from '../test-support/dev-looks.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

const START = 'We rowed when it was calm and read when it rained. Supper came when someone was hungry enough to '
  + 'peel the potatoes.';
const MORE = ' Nobody did the dishes until the rain had stopped, and by then it was too dark to find them all again.';
const ID = 'p1-3', BOX = 'document.activeElement', BLOCK = `document.querySelector('[data-block-id=${ID}]')`;
const OPEN = `${BOX}.matches('[data-slot=agility-text]')`;
const CARET = `const { caretLine } = await import('/src/chrome/caret-line.js'), text = ${BOX};
  const box = text.getBoundingClientRect(), high = parseFloat(getComputedStyle(text).lineHeight);
  const line = () => Math.round((caretLine(text) + 4 - box.top) / high);`;
/** Which line the caret is on, from 0, and where the text is drawn on the page. */
const WRITTEN = `(async () => { ${CARET}
  return { line: line(), high, x: box.left + scrollX, y: box.top + scrollY, width: box.width }; })()`;
/** The line each word begins on: in the open text, and as the paragraph is read. */
const WORDS = `(async () => { ${CARET}
  const at = [text.selectionStart, text.selectionEnd];
  const all = [...text.value.matchAll(/\\S+/g)].map(({ index }) => {
    text.setSelectionRange(index, index);
    return line();
  });
  text.setSelectionRange(...at);
  return all; })()`;
const READ = `(() => { const words = ${BLOCK}.querySelector('p').firstChild, range = document.createRange();
  const tops = [...words.data.matchAll(/\\S+/g)].map(({ index }) => {
    range.setStart(words, index);
    range.setEnd(words, index + 1);
    return Math.round(range.getBoundingClientRect().top);
  });
  const lines = [...new Set(tops)];
  return tops.map((top) => lines.indexOf(top)); })()`;

for (const [width, frame] of /** @type {[number, string][]} */ ([[1440, 'wide'], [390, 'compact']])) {
  test(`at ${width} px the lines already written stand still, letter by letter`, {
    skip: !findChrome(), timeout: 180000,
  }, async (t) => {
    const page = await devLooks(t, undefined, width > 768), { evaluate, send, wait, still } = page;
    const { press } = keyboard(page), section = longArticle(1);
    Object.assign(section.blocks.find(({ id }) => id === ID) ?? {}, { text: START });
    await page.open([width, frame, 'light', 16], section);
    /** The first `lines` lines of the text, as they are painted, without the edge towards the next. */
    const picture = async (/** @type {any} */ { x, y, width: wide, high }, /** @type {number} */ lines) =>
      (await send('Page.captureScreenshot', { format: 'png',
        clip: { x, y, width: wide, height: Math.floor(lines * high) - 2, scale: 1 } })).data;
    const open = async () => {
      await evaluate(`${EDITOR}.focusBlock('${ID}')`);
      await evaluate(`${BLOCK}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await press('Enter');
      await wait(OPEN);
      // A red line under a word it doesn't know would be a change too.
      await evaluate(`${BOX}.spellcheck = false; ${BOX}.setSelectionRange(1e6, 1e6)`);
      await still();
    };
    const type = async (/** @type {string} */ text) => {
      await send('Input.insertText', { text });
      await still();
    };

    const read = await evaluate(READ);
    await open();
    deepEqual(await evaluate(WORDS), read, 'opened, it breaks where it did');

    let typed = '', now = await evaluate(WRITTEN), closed = false, begun = 0;
    ok(now.line > 0, 'there is a line over the one that is written');
    for (const letter of MORE) {
      const { line } = now, before = await picture(now, line);
      await type(letter);
      typed += letter;
      now = await evaluate(WRITTEN);
      ok(before === await picture(now, line), `“${typed}”: the ${line} lines over it stand still`);
      if (now.line === line) continue;
      begun += 1;
      if (closed) continue;
      // A short last line: here the two could break differently.
      closed = true;
      const written = await evaluate(WORDS);
      await press('Escape');
      await wait(`!${BLOCK}.querySelector('textarea') && !${EDITOR}.hasAttribute('draft-saving')`);
      await still();
      deepEqual(await evaluate(READ), written, `“${typed}”: closed, it breaks where it did`);
      await open();
      deepEqual(await evaluate(WORDS), written, `“${typed}”: and so when it is opened again`);
      now = await evaluate(WRITTEN);
    }
    ok(begun > 0, 'a new line was begun');
    equal(await evaluate(`${BOX}.value`), START + MORE);
    // The panel's field for the same words never had it.
    notEqual(await evaluate(`getComputedStyle(document.querySelector('.inspector textarea[name=text]')).textWrapStyle`),
      'pretty');
    await page.shot('still-words');
  });
}
