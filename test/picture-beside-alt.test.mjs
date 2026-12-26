// An author under contract 0.2 has written the first alt text for an empty Image block, and then chooses, drops or
// pastes a file there. The picture and the words go in together, as one step, and one Undo takes that step back. When a
// picture can't go in, the panel says why, and what works.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { REFUSED } from '../src/chrome/picture-said.js';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet } from '../test-support/held-saves.mjs';

for (const way of ['chosen', 'dropped', 'pasted']) {
  test(`a file that is ${way} goes in with the first alt text, as one step`, async (t) => {
    const me = await story(t);
    await me.write('alt', 'A pier');
    await me.leave('alt');
    equal(field('alt').value, 'A pier');
    await me.bring(way);
    deepEqual(me.now(), { ...EMPTY, src: SRC, alt: 'A pier' }, me.panel());
    deepEqual([me.stored(), me.sent], [me.now(), [{ src: SRC, alt: 'A pier' }]]);
    doesNotMatch(me.panel(), /not added/);
    me.undo();
    await quiet();
    deepEqual([me.now(), field('alt').value], [{ ...EMPTY, src: '', alt: '' }, '']);
    me.redo();
    await quiet();
    deepEqual([me.now(), field('alt').value], [{ ...EMPTY, src: SRC, alt: 'A pier' }, 'A pier']);
    deepEqual(me.stored(), me.now());
    await me.settle();
  });
}

test('without contract 0.2 it goes in as before, and Undo leaves the block as it was', async (t) => {
  const me = await story(t, EMPTY, { contract: '' });
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  deepEqual(me.now(), { ...EMPTY, src: SRC, alt: 'A pier' });
  me.undo();
  await quiet();
  deepEqual([me.now(), me.errors], [EMPTY, []]);
  await me.settle();
});

test('an alt text written while the file is read goes in with it, and typing goes on in the field', async (t) => {
  const me = await story(t), open = me.slow();
  await me.bring('chosen', 20);
  await me.write('alt', 'A pier ');
  await open();
  deepEqual([me.now(), me.errors], [{ ...EMPTY, src: SRC, alt: 'A pier' }, []]);
  deepEqual([field('alt').value, field('alt').selectionStart], ['A pier ', 7]);
  await me.settle();
});

test('Undo while the file is read gives it up, and the alt text stays in its field', async (t) => {
  const me = await story(t), open = me.slow();
  await me.write('alt', 'A pier');
  await me.bring('chosen', 20);
  me.undo();
  await quiet();
  await open();
  await me.later(300);
  deepEqual([me.now(), field('alt').value, me.sent], [EMPTY, 'A pier', []]);
  await me.settle();
});

test('a first caption that is being written goes in with the first picture too', async (t) => {
  const bare = { id: 'img', type: 'figure' }, me = await story(t, bare);
  await me.write('alt', 'A pier');
  await me.write('caption', 'At dawn');
  await me.bring('chosen');
  deepEqual([me.now(), me.sent.length], [{ ...bare, src: SRC, alt: 'A pier', caption: 'At dawn' }, 1]);
  me.undo();
  await quiet();
  deepEqual([me.now(), me.stored()], [{ ...bare, src: '', alt: '', caption: '' }, me.now()]);
  await me.settle();
});

test('a block with a label can’t take both: that is said at once, and nothing is lost', async (t) => {
  const block = { ...EMPTY, label: 'Pier' }, me = await story(t, block);
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  match(me.panel(), /^The image was not added: this block can’t be changed that way here\. Add a new Image block/);
  deepEqual([me.now(), field('alt').value, me.sent], [block, 'A pier', []]);
  equal(me.errors.length, 1, 'the app is told once');
  equal(me.warns(), true, 'the words aren’t in the page');
  await me.settle();
});

test('a picture that has no alt text takes another one and the alt text in one step', async (t) => {
  const block = { ...EMPTY, src: '/old.png' }, me = await story(t, block);
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  deepEqual([me.now().src, me.now().alt, me.stored(), me.panel()], [SRC, 'A pier', me.now(), '']);
  equal(me.sent.length, 1);
  me.undo();
  await quiet();
  deepEqual([me.now(), me.stored()], [{ ...block, alt: '' }, me.now()]);
  await me.settle();
});

test('in an app that answers late both go in with its yes, and what is typed meanwhile stays', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  deepEqual([me.waits(), me.now()], [1, EMPTY]);
  match(me.panel(), /ready for the page/, 'it isn’t in yet');
  await me.write('alt', 'A pier at dawn ');
  await me.answer();
  deepEqual([me.now(), field('alt').value], [{ ...EMPTY, src: SRC, alt: 'A pier' }, 'A pier at dawn ']);
  doesNotMatch(me.panel(), /ready for the page|not added/);
  await me.leave('alt');
  await me.answer();
  deepEqual([me.now().alt, me.stored()], ['A pier at dawn', me.now()]);
  await me.settle();
});

test('an app that says no late: the panel says so, the alt text stays, and the file can be chosen again', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  await me.answer(true);
  match(me.panel(), /^The image was not added: the editor refused it\. Choose it again\./);
  deepEqual([me.now(), field('alt').value, me.sent], [EMPTY, 'A pier', []]);
  await me.bring('chosen');
  await me.answer();
  deepEqual([me.now(), me.stored()], [{ ...EMPTY, src: SRC, alt: 'A pier' }, me.now()]);
  doesNotMatch(me.panel(), /not added/);
  await me.settle();
});

test('another page that comes before the answer has nothing said of the old one’s picture', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  me.editor.section = startPage();
  me.editor.focusBlock('img');
  await me.answer(true);
  deepEqual([me.editor.section, me.panel()], [startPage(), '']);
  await me.settle();
});

test('it waits for an answer to an earlier step, and “busy” is said only when that doesn’t come', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  await me.write('alt', 'A pier');
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'One' } }));
  await me.bring('chosen', 300);
  equal(me.waits(), 1, 'only the earlier step');
  await me.answer();
  await me.answer();
  deepEqual(me.now(), { ...EMPTY, src: SRC, alt: 'A pier' });
  await me.settle();
  const other = await story(t, EMPTY, { late: true });
  await other.write('alt', 'A pier');
  ok(other.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Two' } }));
  await other.bring('chosen', 5600);
  equal(other.panel(), REFUSED);
  deepEqual([other.now(), field('alt').value], [EMPTY, 'A pier']);
  await other.answer();
  await other.settle();
});
