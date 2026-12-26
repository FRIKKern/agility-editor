// An author under contract 0.2 has put a picture in an empty Image block, and then writes its first alt text: the
// cursor goes there after a chosen file. It goes in, as a step of its own. When it can't, the panel says so, and the
// words are still the author's: in the field, or kept for their block, also when an app says no after a while.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { READY } from '../src/chrome/picture-said.js';
import { NO_DESCRIPTION } from '../src/chrome/picture-words.js';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const PICTURE = { ...EMPTY, src: SRC }, PIER = { ...PICTURE, alt: 'A pier' };
// Written out here (src/chrome/first-alt.js), so that these tests also run, and fail, on a version without that file.
const ALT_NOT_IN = 'The alt text isn’t in the page. The words are still here. Press Enter in the field to try again.';
const ALT_NEVER = 'The alt text was not added: this block can’t be changed that way here. The words are still here.';
/** What the panel asks of a picture without an alt text. */
const NO_WORDS = `${NO_DESCRIPTION}Use the old description`;
const LEFT = /^Your edit to Block content on “Image” wasn’t applied\. .* Select the block to return to it\.$/;
const alt = () => field('alt').value;
/** What the panel says of words left with another block. */
const leftWords = () => view.document.querySelector('[data-slot=agility-block-errors]')?.textContent ?? '';

/** A picture chosen for the empty block, and in the page. @param {import('node:test').TestContext} t
 * @param {Parameters<typeof story>[2]} [how] @param {any} [block] */
async function chosen(t, how = {}, block = EMPTY) {
  const me = await story(t, block, how);
  await me.bring('chosen');
  if (how.late) await me.answer();
  return { ...me,
    async choose(/** @type {string} */ id) {
      me.editor.focusBlock(id);
      await quiet();
    },
    /** @param {string} name */
    async press(name) {
      field('alt').dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
      await quiet();
    },
    async undid() { me.undo(); await quiet(); },
    async redid() { me.redo(); await quiet(); },
    left: leftWords,
  };
}
/** @param {Awaited<ReturnType<typeof chosen>>} me */
async function wrote(me, words = 'A pier') {
  await me.write('alt', words);
  await me.leave('alt');
}

test('the first alt text goes in after the picture, and Undo and Redo take the two one at a time', async (t) => {
  const me = await chosen(t);
  await wrote(me);
  deepEqual([me.now(), me.stored(), me.sent, me.errors], [PIER, PIER, [{ src: SRC }, { alt: 'A pier' }], []]);
  for (let round = 0; round < 2; round++) {
    await me.undid();
    deepEqual([me.now(), alt()], [{ ...PICTURE, alt: '' }, ''], 'the picture and the caption are kept');
    await me.undid();
    deepEqual(me.now(), { ...EMPTY, src: '', alt: '' });
    await me.redid();
    await me.redid();
    deepEqual([me.now(), alt(), me.stored()], [PIER, 'A pier', PIER]);
  }
  deepEqual([me.errors, me.panel()], [[], '']);
  await me.settle();
});

for (const [what, leave] of /** @type {[string, (me: any) => Promise<void>][]} */ ([
  ['Enter', (me) => me.press('Enter')], ['Escape', (me) => me.press('Escape')],
  ['another block', (me) => me.choose('p1')], ['Undo', (me) => me.undid()],
])) {
  test(`it goes in with ${what} too`, async (t) => {
    const me = await chosen(t);
    await me.write('alt', 'A pier');
    await leave(me);
    if (what === 'Undo') await me.redid();
    await me.choose('img');
    deepEqual([me.now(), alt(), me.stored(), me.errors], [PIER, 'A pier', PIER, []]);
    await me.settle();
  });
}

test('it goes in where another block was chosen while the file was read', async (t) => {
  const me = await story(t), open = me.slow();
  await me.write('alt', 'A pier');
  await me.bring('chosen', 20);
  me.editor.focusBlock('p1');
  await quiet();
  await open();
  await me.later(300);
  deepEqual(me.now(), PICTURE);
  me.editor.focusBlock('img');
  await quiet();
  deepEqual([alt(), me.panel()], ['A pier', ALT_NOT_IN]);
  field('alt').focus();
  await me.leave('alt');
  deepEqual([me.now(), me.stored(), me.panel()], [PIER, PIER, '']);
  await me.settle();
});

test('a first caption beside it goes in with it, in one step', async (t) => {
  const me = await story(t, { id: 'img', type: 'figure', src: '/old.png' });
  ok(me.editor.apply({ op: 'patch-block', id: 'img', set: { alt: 'A pier', caption: 'At dawn' } }));
  await quiet();
  deepEqual([me.now().alt, me.now().caption, me.sent.length], ['A pier', 'At dawn', 1]);
  me.undo();
  await quiet();
  deepEqual([me.now(), me.stored()], [{ id: 'img', type: 'figure', src: '/old.png', alt: '', caption: '' }, me.now()]);
  await me.settle();
});

test('emptied before it is sent, nothing is sent; emptied after, Escape puts it back', async (t) => {
  const me = await chosen(t);
  await wrote(me, '');
  deepEqual([me.now(), me.sent.length], [PICTURE, 1]);
  await wrote(me);
  await wrote(me, '');
  deepEqual([me.now(), alt()], [PIER, '']);
  await me.press('Escape');
  deepEqual([me.now(), alt(), me.sent.length, me.errors], [PIER, 'A pier', 2, []]);
  await me.settle();
});

test('a picture that has an alt text, and a page without contract 0.2, are as before', async (t) => {
  const me = await story(t, { ...PIER, alt: 'A boat' });
  await me.write('alt', 'A pier');
  await me.leave('alt');
  me.undo();
  await quiet();
  deepEqual([me.now().alt, me.sent], ['A boat', [{ alt: 'A pier' }, { alt: 'A boat' }]]);
  await me.settle();
  const other = await chosen(t, { contract: '' });
  await wrote(other);
  deepEqual(other.now(), PIER);
  await other.undid();
  deepEqual([other.now(), other.errors], [PICTURE, []], 'the key is taken away there');
  await other.settle();
});

test('while the page is locked the words stay, and go in afterwards', async (t) => {
  const me = await chosen(t);
  await me.write('alt', 'A pier');
  me.editor.setAttribute('readonly', '');
  await quiet();
  await me.leave('alt');
  deepEqual([me.now(), alt()], [PICTURE, 'A pier']);
  match(me.left(), /can’t be edited now/);
  equal(me.panel(), '', 'said once');
  me.editor.removeAttribute('readonly');
  await quiet();
  field('alt').focus();
  await me.leave('alt');
  deepEqual([me.now(), me.stored()], [PIER, PIER]);
  await me.settle();
});

test('somebody else’s first alt text comes in, and stands until the author’s own takes its place', async (t) => {
  const me = await chosen(t);
  await me.write('alt', 'A pier');
  ok(me.editor.apply({ op: 'patch-block', id: 'img', set: { alt: 'Theirs' } }));
  await quiet();
  deepEqual([me.now().alt, alt()], ['Theirs', 'A pier']);
  await me.leave('alt');
  deepEqual([me.now().alt, me.stored().alt], ['A pier', 'A pier']);
  await me.undid();
  equal(me.now().alt, 'Theirs');
  await me.settle();
});

test('an app that says no at once: the panel says so, the words stay, and Enter tries again', async (t) => {
  for (const no of [() => { throw new Error('No room'); }, async () => { throw new Error('No room'); }]) {
    const me = await chosen(t), { accept } = me.editor;
    me.editor.accept = no;
    await wrote(me);
    deepEqual([me.now(), alt(), me.panel(), me.warns()], [PICTURE, 'A pier', ALT_NOT_IN, true]);
    me.editor.accept = accept;
    await me.press('Enter');
    deepEqual([me.now(), me.stored(), me.panel()], [PIER, PIER, '']);
    await me.settle();
  }
});

test('an app that says no late: the same, and new words in the field are left alone', async (t) => {
  const me = await chosen(t, { late: true });
  await wrote(me);
  deepEqual([me.waits(), me.panel()], [1, '']);
  await me.answer(true, 0);
  deepEqual([me.now(), alt(), me.panel()], [PICTURE, 'A pier', ALT_NOT_IN]);
  await me.press('Enter');
  await me.write('alt', 'A pier at dawn');
  await me.answer(true, 0);
  deepEqual([me.now(), alt()], [PICTURE, 'A pier at dawn']);
  await me.press('Enter');
  await me.answer();
  deepEqual([me.now().alt, me.stored(), me.panel()], ['A pier at dawn', me.now(), '']);
  await me.settle();
});

test('a late no when another block is chosen: the panel names the block, and the words are there again', async (t) => {
  const me = await chosen(t, { late: true });
  await me.write('alt', 'A pier');
  await me.choose('p1');
  equal(me.left(), '');
  await me.answer(true, 0);
  match(me.left(), LEFT);
  await me.choose('img');
  deepEqual([alt(), me.panel(), me.left()], ['A pier', ALT_NOT_IN, '']);
  await me.press('Enter');
  await me.answer();
  deepEqual([me.now(), me.stored(), me.panel()], [PIER, PIER, '']);
  await me.settle();
});

test('a late no when the block was left and chosen again: the words are back, unless newer ones stand', async (t) => {
  for (const newer of ['', 'A quay']) {
    const me = await chosen(t, { late: true });
    await me.write('alt', 'A pier');
    await me.choose('p1');
    await me.choose('img');
    if (newer) await me.write('alt', newer);
    await me.answer(true, 0);
    deepEqual([me.now(), alt()], [PICTURE, newer || 'A pier']);
    await me.press('Enter');
    await me.answer();
    equal(me.stored().alt, newer || 'A pier');
    await me.settle();
  }
});

test('a late yes when another block is chosen: it is in, and nothing is said', async (t) => {
  const me = await chosen(t, { late: true });
  await me.write('alt', 'A pier');
  await me.choose('p1');
  await me.answer();
  deepEqual([me.now(), me.left()], [PIER, '']);
  await me.choose('img');
  deepEqual([alt(), me.panel()], ['A pier', '']);
  await me.settle();
});

const DROPS = /** @type {[string, (editor: any) => void][]} */ ([
  ['rev', (editor) => { editor.rev = '7'; }], ['fieldRevs', (editor) => { editor.fieldRevs = { title: 1 }; }],
]);
for (const [what, drop] of DROPS) {
  test(`the host sets ${what} before the app has answered: the panel says that it isn’t in the page`, async (t) => {
    const me = await chosen(t, { late: true });
    await wrote(me);
    drop(me.editor);
    await me.later(300);
    deepEqual([me.now(), alt(), me.panel()], [PICTURE, 'A pier', ALT_NOT_IN]);
    await me.settle();
  });
}

const DAWN = 'A pier at dawn';
/** One text on its way, and a newer one that the editor was too busy for. @param {import('node:test').TestContext} t
 * @param {Parameters<typeof chosen>[2]} [block] */
async function two(t, block) {
  const me = await chosen(t, { late: true }, block);
  await wrote(me);
  await me.write('alt', DAWN);
  await me.press('Enter');
  deepEqual([me.waits(), me.now(), alt(), me.panel()], [1, PICTURE, DAWN, ALT_NOT_IN]);
  return me;
}
/** Nothing older is in the field, kept, said or sent, also when the author goes on. @param {any} me */
async function newest(me) {
  await me.later(300);
  equal(me.left(), '');
  await me.choose('img');
  deepEqual([me.now().alt, alt(), me.panel(), me.left()], [DAWN, DAWN, '', '']);
  field('alt').focus();
  await me.leave('alt');
  await me.choose('p1');
  await me.choose('img');
  deepEqual([me.now().alt, alt(), me.panel(), me.left(), me.waits()], [DAWN, DAWN, '', '', 0]);
}

for (const [what, drop] of DROPS) for (const other of [false, true]) {
  const where = other ? 'another block chosen' : 'the same block chosen';
  test(`the host sets ${what}, and a newer alt text goes out at once, ${where}: the older stays away`, async (t) => {
    // Whether the app says yes to the newer one, and what it says of the dropped one: first, afterwards or never.
    for (const no of [false, true]) for (const old of ['never', 'first', 'last']) {
      const me = await two(t);
      drop(me.editor);
      if (other) await me.choose('p1');
      else await me.press('Enter');
      equal(me.waits(), 2, 'the newer one goes out');
      if (old === 'first') await me.answer(true, 0);
      await me.answer(no, 0, old === 'first' ? 0 : 1);
      if (old !== 'first') await me.answer(true, 0);
      await me.later(300);
      if (no) {
        equal(me.now().alt, undefined);
        if (other) {
          match(me.left(), LEFT);
          await me.choose('img');
        }
        deepEqual([alt(), me.panel()], [DAWN, ALT_NOT_IN]);
        await me.press('Enter');
        await me.answer();
      }
      equal(me.stored().alt, DAWN);
      await newest(me);
      await me.settle();
    }
  });
}

test('a dropped step’s late yes changes nothing after a newer alt text has gone in', async (t) => {
  const me = await two(t);
  me.editor.rev = '7';
  await me.press('Enter');
  await me.answer(false, 250, 1);
  await me.answer();
  await newest(me);
  await me.settle();
});

for (const other of [false, true]) for (const no of [false, true]) {
  const name = `${no ? 'no' : 'yes'} to the older alt text${other ? ', another block chosen' : ''}`;
  test(`a late ${name}: the newer one that was refused as busy stands, and is said, and goes in`, async (t) => {
    for (const again of [false, true]) {
      const me = await two(t);
      if (other) await me.choose('p1');
      await me.answer(no);
      deepEqual(me.now(), no ? PICTURE : PIER);
      if (other) {
        match(me.left(), LEFT);
        await me.choose('img');
      }
      // After a yes the block has an alt text, and the newer one waits in its field as any other change does.
      deepEqual([alt(), me.panel()], [DAWN, no ? ALT_NOT_IN : '']);
      await me.press('Enter');
      if (again && no) {
        await me.answer(true);
        deepEqual([me.now(), alt(), me.panel()], [PICTURE, DAWN, ALT_NOT_IN]);
        await me.press('Enter');
      }
      await me.answer();
      equal(me.stored().alt, DAWN);
      await newest(me);
      await me.settle();
    }
  });
}

test('a caption that went out with the older alt text comes back when only the alt text was sent anew', async (t) => {
  const me = await chosen(t, { late: true });
  await me.write('alt', 'A pier');
  me.editor.setAttribute('readonly', '');
  await quiet();
  await me.write('caption', 'At noon');
  me.editor.removeAttribute('readonly');
  await quiet();
  await me.press('Enter');
  await me.write('alt', DAWN);
  me.editor.rev = '7';
  await me.press('Enter');
  equal(me.waits(), 2);
  await me.answer(true, 0);
  await me.answer();
  await me.later(300);
  deepEqual([me.now().alt, me.now().caption, alt(), field('caption').value], [DAWN, '', DAWN, 'At noon']);
  field('caption').focus();
  await me.leave('caption');
  await me.answer();
  deepEqual([me.stored().alt, me.stored().caption], [DAWN, 'At noon']);
  await me.settle();
});

test('another page before the answer gets none of the words, and nothing is said there', async (t) => {
  const me = await chosen(t, { late: true });
  await wrote(me);
  me.editor.section = startPage();
  await me.choose('img');
  await me.answer(true);
  deepEqual([me.editor.section, me.panel(), me.left()], [startPage(), '', '']);
  await me.settle();
});

test('written before the app has said yes to the picture, it waits in the field, and Enter puts it in', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  await me.bring('chosen');
  await me.write('alt', 'A pier');
  await me.leave('alt');
  match(me.panel(), /ready for the page/);
  await me.answer();
  deepEqual([me.now(), alt(), me.panel()], [PICTURE, 'A pier', ALT_NOT_IN]);
  field('alt').focus();
  await me.leave('alt');
  await me.answer();
  deepEqual([me.now(), me.stored(), me.panel()], [PIER, PIER, '']);
  await me.settle();
});

test('the block deleted: Undo brings it back with its alt text, and refused words are named', async (t) => {
  const more = [{ ...EMPTY, id: 'two' }], bar = (/** @type {any} */ me) => me.bar().replace(/\s+/g, ' ');
  for (const no of [false, true]) {
    const me = await story(t, { ...PIER, alt: 'A boat' }, { late: true, more });
    me.editor.focusBlock('two');
    await quiet();
    await me.bring('chosen');
    await me.answer();
    await me.write('alt', 'A pier');
    await me.leave('alt');
    await me.answer(no, 0);
    ok(me.editor.deleteBlock());
    await me.answer();
    equal(me.block('two'), undefined);
    equal(/“Image” was deleted, so words you hadn’t applied there are gone: A pier/.test(bar(me)), no, bar(me));
    me.undo();
    await me.answer();
    deepEqual(me.block('two'), { ...PICTURE, id: 'two', ...no ? {} : { alt: 'A pier' } });
    await me.settle();
  }
});

test('a picture with an older key is still refused: the panel says so, and the words stay', async (t) => {
  for (const older of [{ child: { alt: 'Older' } }, { content: { caption: 'Older' } }]) {
    const block = { ...PICTURE, ...older }, me = await story(t, block);
    await me.write('alt', 'A pier');
    await me.leave('alt');
    deepEqual([me.now(), alt(), me.panel(), me.sent], [block, 'A pier', ALT_NEVER, []]);
    await me.write('alt', 'A pier at dawn');
    equal(me.panel(), '', 'the author writes on');
    await me.settle();
  }
});

test('a picture filled from a field, with a fallback, is refused too, and the panel says so', async (t) => {
  const binding = { field: 'photo', mode: 'media', fallback: '/x.png' };
  for (const block of [{ ...EMPTY, binding }, { ...PICTURE, binding }]) {
    const me = await story(t, block), choose = async (/** @type {string} */ id) => {
      me.editor.focusBlock(id);
      await quiet();
    };
    equal(field('alt').readOnly, false);
    await me.write('alt', 'A pier');
    await me.leave('alt');
    deepEqual([me.now(), alt(), me.panel(), me.sent], [block, 'A pier', ALT_NEVER, []]);
    await choose('p1');
    match(leftWords(), LEFT);
    await choose('img');
    deepEqual([alt(), me.panel()], ['A pier', ALT_NEVER]);
    await me.settle();
  }
});

test('a picture that waited for an open text is on its way until the app answers', async (t) => {
  const me = await story(t, EMPTY, { late: true });
  let writing = true;
  const query = me.editor.querySelector;
  me.editor.querySelector = (/** @type {string} */ what) =>
    what.startsWith('[data-agility-unsaved]:not([data-block-type])') && writing ? view.document.body
      : query.call(me.editor, what);
  await me.bring('chosen');
  equal(me.panel(), READY);
  writing = false;
  await me.later(300);
  deepEqual([me.waits(), me.panel()], [1, 'Getting “shot.png” ready for the page…']);
  await me.answer();
  deepEqual([me.now().src, me.panel()], [SRC, NO_WORDS]);
  await me.settle();
});

test('a late no to the picture of a block that is deleted then: Undo brings it back with nothing said', async (t) => {
  const more = [{ ...EMPTY, id: 'two' }], me = await story(t, EMPTY, { late: true, more });
  me.editor.focusBlock('two');
  await quiet();
  await me.bring('chosen');
  match(me.panel(), /ready for the page/);
  await me.answer(true, 0);
  ok(me.editor.deleteBlock());
  await me.answer();
  me.undo();
  await me.answer();
  me.editor.focusBlock('two');
  await quiet();
  deepEqual([me.block('two'), me.panel()], [{ ...EMPTY, id: 'two' }, '']);
  await me.settle();
});
