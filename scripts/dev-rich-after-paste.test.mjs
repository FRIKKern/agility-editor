// An article pasted into a paragraph that was there, from Word, a web page and an email, in a real Chrome: the next
// block goes after all of it, whichever way the author leaves the text, and one Undo takes the whole paste back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { PAGES } from '../test-support/pasted-pages.mjs';
import { CTRL, TEXT, writing } from '../test-support/rich-writing.mjs';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };
const FIRST = 'Before you go. ';
/** Each block's words, or its type. */
const read = (/** @type {any[]} */ blocks) => blocks.map((block) => block.heading ?? block.text
  ?? block.content?.blocks?.flatMap((/** @type {any} */ each) => each.content.map((/** @type {any} */ run) => run.text))
    .join('') ?? block.type);
/** Ground beside the canvas with nothing on it to press. */
const GROUND = `(() => { for (let y = 5; y < innerHeight; y += 10) for (let x = 5; x < innerWidth; x += 10) {
  const el = document.elementFromPoint(x, y);
  if (el && !el.closest('bp-agility, button, input, a, label, [role], .inspector')) return { x, y };
} return null; })()`;

/** @typedef {Awaited<ReturnType<typeof writing>>} Page */
/** @type {Record<string, (page: Page) => Promise<unknown>>} */
const LEAVE = {
  '+ Block itself': async () => {},
  Escape: async ({ press }) => press('Escape'),
  'a press outside': async ({ evaluate, send }) => {
    const spot = await evaluate(GROUND);
    assert.ok(spot, 'there is ground beside the canvas');
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
  },
};

/** The paragraph open with an article pasted at its end. @param {Page} page @param {any} clip */
async function pasted(page, clip) {
  await page.open(3);
  await page.press('End');
  await page.paste(clip);
}

/** "Ok. " is written at the paragraph's end, and its save has no answer until the test gives it.
 * @param {Page} page */
async function heldSave({ open, press, type, holdSaves, held }) {
  await holdSaves();
  await open(3);
  await press('End');
  await type('Ok. ');
  await press('Escape');
  await held();
}

const all = Object.entries(PAGES).flatMap(([from, clip]) => Object.entries(LEAVE).flatMap(([how, leave]) =>
  [false, true].map((slow) => ({ from, clip, how, leave, slow }))))
  // A slow save has nothing to do with where the words come from.
  .filter(({ from, slow }) => !slow || from === 'Word');
for (const { from, clip, how, leave, slow } of all)
  test(`a block after ${from}, left by ${how}${slow ? ', during a slow save' : ''}`, options, async (t) => {
    const page = await writing(t, 1440, 'light', FIRST), { evaluate, saved, addHeading, blocksSay, answerAll } = page;
    await page.loaded();
    const before = (await saved()).blocks, [title, , ...rest] = before;
    let start = FIRST;
    if (slow) {
      await heldSave(page);
      start += 'Ok.'; // A paragraph is stored without its outer spaces.
    }
    await pasted(page, clip);
    await leave(page);
    await sleep(100);
    await addHeading();
    if (slow) {
      assert.match(await blocksSay(), /^Adding the block when the save finishes/, 'the author is told');
      await answerAll();
    }
    const words = [title.heading, (start + clip.words[0]).trim(), ...clip.words.slice(1)];
    const added = (/** @type {any[]} */ blocks) => blocks.filter((block) => block.type === 'heading').length > 1;
    await until(async () => added((await saved()).blocks), 'the new heading', 20000);
    await until(() => evaluate(`!${EDITOR}.readOnly`), 'the save', 20000);
    const after = (await saved()).blocks;
    assert.deepEqual(read(after), [...words, 'Write a heading', ...read(rest)], 'the heading follows the last of them');
    assert.deepEqual(await evaluate(`${EDITOR}.section.blocks`), after, 'the page and the server agree');

    if (slow) return;
    assert.ok(await evaluate(`${EDITOR}.undo()`));
    await page.settled(JSON.stringify(after.filter((block) => block.heading !== 'Write a heading')));
    assert.ok(await evaluate(`${EDITOR}.undo()`), 'one more step');
    await page.settled(JSON.stringify(before));
  });

for (const when of ['before the first save is answered', 'once it is all stored'])
  test(`one Undo of a paste made during a slow save, ${when}`, options, async (t) => {
    const page = await writing(t, 1440, 'light', FIRST), { evaluate, press, saved, answerAll } = page;
    await page.loaded();
    const [title, , ...rest] = (await saved()).blocks, start = `${FIRST}Ok.`;
    const without = [title.heading, start, ...read(rest)];
    const withPaste = [title.heading, `${start}${PAGES.Word.words[0]}`, ...PAGES.Word.words.slice(1), ...read(rest)];
    const shown = async () => read(await evaluate(`${EDITOR}.section.blocks`));
    /** The page and the server, once nothing is being saved. @param {string[]} want */
    const both = async (want) => {
      await until(async () => !await evaluate(`${EDITOR}.readOnly`)
        && JSON.stringify(read((await saved()).blocks)) === JSON.stringify(want), 'what is stored', 20000)
        .catch(async () => assert.deepEqual(read((await saved()).blocks), want));
      assert.deepEqual(await shown(), want);
    };
    await heldSave(page);
    await pasted(page, PAGES.Word);
    await press('Escape');
    await sleep(80);
    assert.deepEqual(await shown(), withPaste);
    assert.ok(await evaluate(`${EDITOR}.readOnly`), 'the save has no answer yet');
    if (when === 'once it is all stored') { await answerAll(); await both(withPaste); }
    await press('z', CTRL);
    await sleep(80);
    assert.deepEqual(await shown(), without, 'the whole paste is gone at once, and the words before it stay');
    if (when !== 'once it is all stored') await answerAll();
    await both(without);
    await press('z', CTRL | SHIFT);
    await both(withPaste);
  });

test('another block chosen after a paste stays the chosen one', options, async (t) => {
  const page = await writing(t, 1440, 'light', FIRST), { evaluate, saved, pressOn } = page;
  await page.loaded();
  await pasted(page, PAGES.Word);
  await pressOn(`document.querySelector('[data-block-id=h1] :is(h1, h2)')`);
  await until(async () => (await saved()).blocks.length > 5, 'the pasted paragraphs');
  assert.deepEqual(await evaluate(`${EDITOR}.selected`), ['h1']);
});

for (const width of [1440, 390]) for (const scheme of /** @type {const} */ (['light', 'dark']))
  test(`a pasted article at ${width}, ${scheme}`, options, async (t) => {
    const page = await writing(t, width, scheme, FIRST), { evaluate, press, shot, saved } = page;
    await page.loaded();
    await page.open(3);
    await press('End');
    await shot('rich-box-open');
    await page.paste(PAGES.Word);
    await shot('rich-article-in-the-box');
    const seen = await evaluate(`(() => { const s = getSelection().getRangeAt(0).getBoundingClientRect();
      const r = s.height ? s : getSelection().focusNode.parentElement.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight; })()`);
    assert.ok(seen, 'the end of the paste is in sight');
    assert.ok(await evaluate(`${TEXT}.scrollWidth <= ${TEXT}.clientWidth + 1`), 'no line runs out of the box');
    // Where each paragraph's words begin, under the title: while it saves, the page has a line more above the canvas.
    const lines = () => evaluate(`[...document.querySelectorAll('[data-slot=agility-block] p')]
      .filter((p) => !p.querySelector('p')).map((p) => { const range = document.createRange();
        range.selectNodeContents(p); return Math.round(range.getBoundingClientRect().top
          - document.querySelector('[data-block-id=h1]').getBoundingClientRect().top); })`);
    const open = await lines();
    await press('Escape');
    await until(async () => (await saved()).blocks.length > 5, 'the pasted paragraphs');
    const closed = await lines();
    assert.equal(open.length, PAGES.Word.words.length);
    assert.ok(open.every((/** @type {number} */ top, /** @type {number} */ i) => Math.abs(top - closed[i]) <= 1),
      `no line moves when the box closes: ${open} and ${closed}`);
    assert.equal(await evaluate(`${EDITOR}.selected.join() === ${EDITOR}.section.blocks.at(-3).id`), true,
      'the last pasted paragraph is chosen');
    await until(() => evaluate(`!${EDITOR}.readOnly`), 'the save');
    await shot('rich-article-saved');
    await press('z', CTRL);
    await until(async () => (await saved()).blocks.length < 6, 'the paste taken back');
  });
