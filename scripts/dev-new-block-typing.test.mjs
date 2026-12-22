// + Block, then typing at once: the words land in the new block, for every block the palette offers, in headless
// Chrome at 1440 and 390, with a quick save and with a slow one. On main they vanished: spaces picked the block up
// and put it down. With AGILITY_EVIDENCE_DIR set it saves typing-<block>-<step>-<width>-<scheme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openTyping } from '../test-support/new-block-typing.mjs';
import { findChrome } from './lib/chrome.mjs';

const HREF = 'https://example.com/';
/** Each block: what is typed right after it is added, the keys that end the typing, and the words it then holds. */
const CASES = [
  { id: 'heading', type: 'Fresh bread at nine', end: ['Escape'], holds: ['Fresh bread at nine'], undo: 2 },
  { id: 'paragraph', type: 'The market opens at nine.\nBring a bag.', end: ['Escape'],
    holds: ['The market opens at nine.', 'Bring a bag.'], undo: 3 },
  { id: 'quote', type: 'Good bread\ntakes time.', end: ['Escape'], holds: ['Good bread\ntakes time.'], undo: 2 },
  { id: 'action', type: 'Find a stall', end: ['Enter'], holds: [['Find a stall', HREF]], undo: 2 },
  { id: 'hero', type: 'Market day\nCome early and hungry.', end: ['Escape', 'ArrowDown'], then: 'See the stalls',
    last: ['Enter'], holds: ['Market day', 'Come early and hungry.', ['See the stalls', HREF]], undo: 4 },
  { id: 'split-feature', type: 'The baker\nRye and wheat every day.', end: ['Escape'],
    holds: ['The baker', 'Rye and wheat every day.', ''], undo: 3 },
  { id: 'callout-card', type: 'Cash only today.', end: ['Tab'], holds: [['', 'Cash only today.']], undo: 2 },
  { id: 'metric-strip', type: '12', end: ['Tab'], then: 'stalls every week', last: ['Tab'],
    holds: [['12', 'stalls every week'], ['0 min', 'Say what this figure counts'],
      ['00', 'Say what this figure counts']], undo: 3, shares: true },
  { id: 'list', type: 'Strawberries\nNew potatoes\nPeas and beans', end: ['Tab'],
    holds: [['Strawberries', 'New potatoes', 'Peas and beans']], undo: 4, shares: true },
  { id: 'image', type: 'a photo of bread', end: [], holds: [''], undo: 1,
    note: /^Nothing was typed\. Choose a picture in Block content, or press Enter to write a caption\.$/ },
  { id: 'form-group', type: 'a form for you', end: [], holds: [['Form title', 'Add form instructions.']], undo: 1,
    note: /^Nothing was typed\. Press Enter to edit this block\.$/ },
];
const read = (block) => ({
  heading: () => block.heading, paragraph: () => block.text, quote: () => block.text, list: () => block.items,
  action: () => [block.label, block.href], callout: () => [block.title, block.text], figure: () => block.caption ?? '',
  form: () => [block.title, block.intro],
})[block.type]();

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  for (const wait of [0, 500]) {
    test(`words typed right after + Block land in it, ${width} ${scheme}, save ${wait ? 'slow' : 'quick'}`, {
      skip: !findChrome(), timeout: 300000,
    }, async (t) => {
      const tab = await openTyping(t, width, scheme);
      for (const { id, type, end, then, last = [], holds, undo, note, shares } of CASES) {
        await t.test(id, async () => {
          const { before } = await tab.start();
          await tab.slow(wait);
          await tab.add(id);
          if (!wait) await tab.shot(`typing-${id}-1-added`);
          await tab.type(type);
          if (!wait) await tab.shot(`typing-${id}-2-typed`);
          if (note) ok(note.test(await tab.note()), `the note says why nothing was typed: ${await tab.note()}`);
          else if (!wait) equal(await tab.asks(), true, 'typed words count as unsaved until they are saved');
          for (const key of end) await tab.press(key);
          if (then) await tab.type(then);
          for (const key of last) await tab.press(key);
          const blocks = await tab.settled(before.length, holds.length);
          deepEqual(blocks.map(read), holds, 'the saved page holds the words, each in its block');
          equal(await tab.asks(), false, 'and nothing is left unsaved');
          await tab.shot(`typing-${id}-3-saved${wait ? '-slow' : ''}`);
          await tab.reload();
          const shown = await tab.canvas();
          for (const words of holds.flat().filter((text) => text && text !== HREF)) {
            ok(words.split('\n').every((line) => shown.includes(line)), `after a reload the page shows “${words}”`);
          }
          let steps = 0;
          while (steps < 9 && (await tab.blocks()).length >= before.length && await tab.undo()) steps++;
          deepEqual(await tab.blocks(), before, 'Undo brings the page back');
          // Texts in Block content that are typed during one save can share a step.
          ok(steps === undo || ((wait || shares) && steps > 1 && steps < undo), `${steps} steps, not ${undo}`);
        });
      }
    });
  }
}

test('nothing typed at a block that is not open vanishes in silence, and keyboard moving stays', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await openTyping(t, 1440, 'light');
  const { before } = await tab.start();
  await tab.focus('p1');
  await tab.type('to be or not');
  equal(await tab.note(), 'Nothing was typed. Press Enter to write in this block.');
  equal(await tab.lifted(), false, 'the spaces between words did not pick the block up');
  deepEqual(await tab.blocks(), before);
  await tab.shot('typing-own-words-not-open');

  await tab.press('Escape');
  await tab.press(' ');
  equal(await tab.lifted(), true, 'Space picks the block up again after any other key');
  await tab.press('ArrowDown');
  await tab.press(' ');
  await tab.idle();
  ok((await tab.note()).startsWith('Dropped'), await tab.note());

  await tab.type('x');
  await tab.press(' ');
  equal(await tab.lifted(), false);
  await tab.pause(1600);
  await tab.press(' ');
  equal(await tab.lifted(), true, 'and after a pause');
  await tab.type('hello');
  equal(await tab.lifted(), false, 'typing puts a lifted block down');
  ok(/^Dropped .*Nothing was typed\. Press Enter to write in this block\.$/.test(await tab.note()), await tab.note());
});

test('typing at a selected block that still holds its sample words replaces them', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await openTyping(t, 1440, 'light');
  const { before } = await tab.start();
  await tab.add('heading');
  await tab.press('Escape');
  await tab.idle();
  await tab.type('A name of its own');
  await tab.press('Escape');
  const [heading] = await tab.settled(before.length, 1);
  equal(heading.heading, 'A name of its own');
});

test('words typed while + Block waits for the save before it go into the new block', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  for (const [id, type, holds] of /** @type {const} */ ([
    ['paragraph', 'Typed early,\nand then some.', ['Typed early,', 'and then some.']],
    ['list', 'One\nTwo', [['One', 'Two', 'Third point']]],
  ])) {
    const tab = await openTyping(t, 1440, 'light');
    const { before } = await tab.start();
    await tab.focus('p1');
    await tab.press('Enter');
    await tab.type(' More words.');
    await tab.slow(900);
    await tab.add(id);
    await tab.type(type);
    ok((await tab.status()).includes('Your words go in it: “'), await tab.status());
    await tab.shot(`typing-early-${id}`);
    await tab.idle();
    await tab.press(id === 'list' ? 'Tab' : 'Escape');
    const blocks = await tab.settled(before.length, holds.length);
    deepEqual(blocks.map(read), holds);
    ok((await tab.blocks()).find((block) => block.id === 'p1').text.endsWith('More words.'));
  }
});

test('a paragraph that grows while it is typed stays above the inspector at 390', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await openTyping(t, 390, 'light');
  await tab.start();
  await tab.add('paragraph');
  await tab.type('The market opens at nine and closes when the last loaf of bread is sold, so come early and hungry.');
  await tab.shot('typing-grows');
  const [box, sheet] = await tab.evaluate(`[document.activeElement.getBoundingClientRect().bottom,
    document.querySelector('.inspector').getBoundingClientRect().top]`);
  ok(box <= sheet, `the last line ends at ${box}, above ${sheet}`);
});

test('words typed after Enter stay in the box when the save it waited for fails', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const tab = await openTyping(t, 1440, 'light');
  await tab.start();
  await tab.slow(600);
  await tab.fail();
  await tab.add('paragraph');
  await tab.type('Before the save.\nAnd after it.');
  await tab.idle();
  equal(await tab.box(), 'Before the save. And after it.');
  equal(await tab.asks(), true, 'and they count as unsaved');
  await tab.shot('typing-save-failed');
});
