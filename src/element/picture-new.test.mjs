// A picture dropped where there is none: read first, then block and picture in one step, or nothing at all. The editor
// under it is the real one; a file is read when the test says so (test-support/picture-new-page.mjs).
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { landed, open, SRC } from '../../test-support/picture-new-page.mjs';
import { PAGE_FULL } from '../chrome/image-file.js';
import { putSaid } from '../chrome/said-place.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { COMING } from './picture-new.js';
import { goneWords } from './picture-new-words.js';

const soon = { timeout: 5000 };

test('nothing is on the page until the file is read; then block and picture are one step', soon, async (t) => {
  const i = open(t), before = i.page(), done = i.drop('p1');
  equal(i.page(), before);
  equal(i.bar(), 'Getting “a.jpg” ready for the page…');
  i.files[0].done({ src: SRC, from: 9e6, to: 4e5 });
  await done;
  const [, , added] = i.el.section.blocks;
  deepEqual([i.ids()[1], added.type, added.src, added.alt || ''], ['p1', 'figure', SRC, '']);
  deepEqual(i.shown, [added.id], 'and its description is next');
  match(i.said[0], /^Added to the page as a smaller copy/);
  equal(i.bar(), '');
  const after = i.page();
  ok(i.el.undo());
  equal(i.page(), before, 'one Undo');
  ok(i.el.redo());
  equal(i.page(), after, 'and one Redo');
});

test('a file that can’t be used, or that the page has no room for, leaves the page as it was', soon, async (t) => {
  for (const answer of [{ issue: 'Not a picture.' }, { issue: PAGE_FULL }, {}]) {
    const i = open(t), before = i.page(), done = i.drop('p1');
    i.files[0].done(answer);
    await done;
    deepEqual([i.page(), i.el.undo(), i.said.length, i.bar()], [before, false, 1, '']);
    if (answer.issue) equal(i.said[0], answer.issue);
  }
  // Read in time, but the page has filled up: it is made smaller again, three times at most.
  const i = open(t), before = i.page(), done = i.drop('p1'), large = `data:image/png;base64,${'A'.repeat(1.1e6)}`;
  equal(i.files[0].fits(large), false);
  equal(i.files[0].fits(SRC), true);
  for (let n = 0; n < 3; n++) {
    i.files[n].done({ src: large });
    await sleep(5);
  }
  await done;
  deepEqual([i.page(), i.said, i.files.length], [before, [PAGE_FULL], 3]);
});

test('two pictures below one block lie as dropped, and a third one later goes right under it', soon, async (t) => {
  const i = open(t), one = i.drop('p1', '1.jpg'), two = i.drop('p1', '2.jpg');
  equal(i.bar(), 'Getting 2 pictures ready for the page…');
  i.files[0].done({ src: SRC + '1' });
  await one;
  i.files[1].done({ src: SRC + '2' });
  await two;
  const three = i.drop('p1', '3.jpg');
  i.files[2].done({ src: SRC + '3' });
  await three;
  deepEqual(i.el.section.blocks.slice(2, 5).map((/** @type {any} */ { src }) => src.slice(-1)), ['3', '1', '2']);
});

test('the picture follows the block it was dropped at, and goes nowhere when that is gone', soon, async (t) => {
  const i = open(t), done = i.drop('p1');
  i.el.select(['p1']);
  ok(i.el.deleteBlock());
  equal(i.files[0].given.aborted, false, 'the block may come back with Undo, so reading goes on');
  const before = i.page();
  i.files[0].done({ src: SRC });
  await done;
  deepEqual([i.page(), i.said, i.bar()], [before, [goneWords('a.jpg')], '']);
});

test('another page in its place takes nothing, and says so with what the reset says', soon, async (t) => {
  const i = open(t), before = i.page(), done = i.drop('p1');
  void i.drop('p1', 'b.jpg');
  i.replace();
  await sleep(250);
  equal(i.files[0].given.aborted, true, 'reading stops');
  i.files[0].done({});
  await done;
  equal(i.bar(), '', 'no word of the other one either');
  await sleep(5);
  deepEqual([i.page(), i.said], [before, []]);
  match(i.doc.getElementById('reset-status')?.textContent ?? '', /“a\.jpg” was not added, since the page/);
});

test('leaving asks while one is on its way, and an answer covers the words that stand', soon, async (t) => {
  const i = open(t), answer = i.doc.createElement('p');
  equal(i.leave(), false);
  const done = i.drop('p1');
  equal(i.leave(), true);
  ok(i.doc.querySelector(`[${COMING}]`));
  putSaid(i.editor, [answer], 'answer');
  answer.textContent = 'Moved down.';
  await sleep(5);
  equal(i.bar(), 'Moved down.');
  answer.textContent = '';
  await sleep(5);
  match(i.bar(), /^Getting/);
  i.files[0].done({ src: SRC });
  await done;
  equal(i.leave(), false);
  ok(!i.doc.querySelector(`[${COMING}]`));
});

test('it waits for a text that is open, and leaves an author who has gone on where they are', soon, async (t) => {
  const i = open(t), before = i.page(), done = i.drop('p1');
  const text = i.doc.createElement('div');
  text.dataset.slot = 'agility-text';
  i.editor.append(text);
  i.window.dispatchEvent(new i.window.Event('keydown'));
  i.files[0].done({ src: SRC });
  await sleep(250);
  equal(i.page(), before);
  match(i.bar(), /ready\. It goes in|^Ready\./);
  text.remove();
  await done;
  equal(i.ids().length, 5);
  deepEqual([i.shown, i.said], [[], ['“a.jpg” is on the page now.']]);
});

test('the first one dropped goes in first, also when the second is ready to go in before it', soon, async (t) => {
  // Each asks again every 200 ms, the second one 100 ms after the first. The text closes in between.
  const i = open(t), text = i.doc.createElement('div'), one = i.drop('p1'), two = i.drop('p1');
  text.dataset.slot = 'agility-text';
  i.editor.append(text);
  i.files[0].done({ src: SRC + '1' });
  await sleep(100);
  i.files[1].done({ src: SRC + '2' });
  await sleep(150);
  text.remove();
  await Promise.all([one, two]);
  equal(landed(i), '12');
  // The page filled up, so the first is made smaller once more, behind the second.
  const j = open(t), first = j.drop('p1'), second = j.drop('p1');
  j.files[0].done({ src: `data:image/png;base64,${'A'.repeat(1.1e6)}` });
  await sleep(5);
  j.files[1].done({ src: SRC + '2' });
  await sleep(20);
  j.files[2].done({ src: SRC + '1' });
  await Promise.all([first, second]);
  equal(landed(j), '12');
});

test('dropped at two parts of one layout, they lie after it as they were dropped', soon, async (t) => {
  const { state, blockIds: [a, b] } = instantiateTemplate('hero', /** @type {any} */ (
    { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } }));
  const i = open(t, state.section), one = i.drop(a), two = i.drop(b);
  i.files[0].done({ src: SRC + '1' });
  await one;
  i.files[1].done({ src: SRC + '2' });
  await two;
  equal(landed(i), '12');
});

test('it goes in below the block where that is now, when it was moved while the file was read', soon, async (t) => {
  const i = open(t), done = i.drop('p1'), area = [30, 1, 32, 13];
  ok(i.el.apply({ op: 'place', frame: 'wide', id: 'p1', area }));
  i.files[0].done({ src: SRC });
  await done;
  const { id } = i.el.section.blocks.find((/** @type {any} */ { src }) => src === SRC);
  const { places } = i.el.section.layout.frames.wide;
  equal(places[id].area[0], places.p1.area[2]);
});

test('an editor that is taken away leaves nothing behind in the page', soon, async (t) => {
  const i = open(t), done = i.drop('p1');
  i.editor.remove();
  i.replace();
  i.doc.getElementById('reset-status')?.remove();
  i.files[0].done({ src: SRC });
  await done;
  await sleep(5);
  deepEqual([i.doc.body.textContent.trim(), i.said, i.leave()], ['', [], false]);
});

test('a block that comes back with Undo while the file is read gets its picture', soon, async (t) => {
  const i = open(t), done = i.drop('p1');
  i.el.select(['p1']);
  ok(i.el.deleteBlock());
  ok(i.el.undo());
  await sleep(250);
  equal(i.files[0].given.aborted, false);
  i.files[0].done({ src: SRC });
  await done;
  equal(i.ids()[2], i.shown[0]);
});

test('a second one lands under its block, wherever the author has moved the first', soon, async (t) => {
  for (const how of ['place', 'order']) {
    const i = open(t), one = i.drop('p1', '1.jpg'), two = i.drop('p1', '2.jpg');
    i.files[0].done({ src: SRC + '1' });
    await one;
    const first = i.shown[0], { frames } = i.el.section.layout;
    if (how === 'order') i.el.apply({ op: 'move-block', id: first, to: 4 });
    else i.el.apply({ op: 'place', frame: 'wide', id: first, area: [40, frames.wide.places[first].area[1], 44, 13] });
    i.files[1].done({ src: SRC + '2' });
    await two;
    const { blocks, layout } = i.el.section, at = blocks.findIndex((/** @type {any} */ { id }) => id === 'p1');
    equal(blocks[at + 1].src, SRC + '2', how);
    const { places } = layout.frames.wide;
    ok(places[blocks[at + 1].id].area[0] - places.p1.area[2] <= 1, how);
  }
});

test('three below one block lie as they were dropped', soon, async (t) => {
  const i = open(t), all = ['1', '2', '3'].map((n) => i.drop('p1', `${n}.jpg`));
  for (const [n, done] of all.entries()) {
    i.files[n].done({ src: SRC + (n + 1) });
    await done;
  }
  equal(landed(i), '123');
});

test('“ready” is said once all of them are, and what was said of a picture before is gone', soon, async (t) => {
  const i = open(t), text = i.doc.createElement('div');
  text.dataset.slot = 'agility-text';
  i.editor.append(text);
  const one = i.drop('p1', '1.jpg'), two = i.drop('p1', '2.jpg');
  deepEqual(i.told, ['', ''], 'each new one takes the last answer away');
  i.files[1].done({ src: SRC + '2' });
  await sleep(250);
  match(i.bar(), /^Getting 2 pictures/);
  i.files[0].done({ src: SRC + '1' });
  await sleep(250);
  match(i.bar(), /^The pictures are ready\. They go in/);
  text.remove();
  await Promise.all([one, two]);
});

test('one whose block is gone holds back no other', soon, async (t) => {
  const i = open(t);
  void i.drop('p1', 'slow.jpg');
  i.el.select(['p1']);
  ok(i.el.deleteBlock());
  const done = i.drop('h1', '1.jpg');
  i.files[1].done({ src: SRC + '1' });
  await done;
  equal(landed(i), '1');
});
