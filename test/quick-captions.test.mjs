// Quick clicks where the texts are a picture's caption, an old text whose words are kept under another name, and a title
// that Enter goes on below. The app takes its time to answer, and the author may be somewhere else by then.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { open } from '../test-support/clicks-out.mjs';

const PAGE = [{ id: 'h1', type: 'heading', level: 1, heading: 'Draft' }, { id: 'p1', type: 'paragraph', text: 'One' }];
const PICTURE = { id: 'f1', type: 'figure', src: 'https://a.example/a.png', alt: 'A boat', caption: 'By the pier' };
const OLD = { id: 'o1', type: 'paragraph', content: 'Older words' };

/** @param {any} me @param {boolean} left the author goes outside */
async function end(me, left) {
  if (left) { await me.out(); await me.end(); } else {
    for (let i = 0; i < 4; i++) await me.all(35);
    await me.key('Escape');
    await me.all(35);
  }
  deepEqual(me.boxes(), []);
  equal(me.note(), '');
}

for (const left of [true, false]) {
  const who = left ? 'gone outside' : 'still in the page';
  test(`${who}: a caption between two other texts gets its letters where the click was`, async (t) => {
    const me = await open(t, [...PAGE, PICTURE]);
    await me.click('p1', 'A', 3);
    await me.click('f1', 'B', 2);
    await me.click('h1', 'C', 5);
    await end(me, left);
    deepEqual(me.texts(), ['DraftC', 'OneA', 'ByB the pier']);
    deepEqual(me.editor.section.blocks[2], { ...PICTURE, caption: 'ByB the pier' });
  });

  test(`${who}: a caption is clicked twice, with another text between`, async (t) => {
    const me = await open(t, [...PAGE, PICTURE]);
    await me.click('f1', 'A', 2);
    await me.click('p1', 'B', 0);
    await me.click('f1', 'C', 7);
    await end(me, left);
    deepEqual(me.texts(), ['Draft', 'BOne', 'ByA theC pier']);
  });

  test(`${who}: old words are there, with the letter among them`, async (t) => {
    const me = await open(t, [...PAGE, OLD]);
    await me.click('p1', 'A', 3);
    await me.click('o1', 'B', 5);
    await me.click('h1', 'C', 5);
    await end(me, left);
    const [title, one, old] = me.editor.section.blocks;
    deepEqual([title.heading, one.text, old.text ?? old.content], ['DraftC', 'OneA', 'OlderB words']);
  });

  test(`${who}: Enter after the title, and on to another text before the app has answered`, async (t) => {
    const me = await open(t, [...PAGE, PICTURE]);
    await me.open('h1');
    await me.press('!');
    await me.press('Enter');
    for (const letter of 'New') await me.press(letter);
    await me.click('f1', 'B', 2);
    await me.click('p1', 'A', 3);
    await end(me, left);
    deepEqual(me.texts(), ['Draft!', 'New', 'OneA', 'ByB the pier']);
  });
}

test('the app says no to a caption: it stays open with its letters, and the next text has its own', async (t) => {
  const me = await open(t, [...PAGE, PICTURE]);
  await me.click('f1', 'A', 2);
  await me.click('p1', 'B', 3);
  await me.out();
  await me.answered(false);
  await me.end();
  const words = [...me.texts(), ...me.boxes()].join(' ');
  for (const each of ['ByA the pier', 'OneB']) equal(words.includes(each), true, words);
});
