// An app under contract 0.2 that has the panel. A picture has a label, and no caption or alt text: a first caption is
// refused there, and waits in its field, but the first alt text goes in (words-back.test.mjs). It goes in also when the
// caption waits beside it. And where no alt text can go in, since the picture is in the block's `child` or `content`,
// the panel says so.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const LABEL = 'Pier 4', PICTURE = { id: 'img', type: 'figure', src: SRC, label: LABEL };
const ALT = 'A pier', CAPTION = 'At dawn', PIER = { ...PICTURE, alt: ALT };
// Written out here (src/chrome/first-alt.js), so that these tests also run, and fail, on the version before.
const ALT_NOT_IN = 'The alt text isn’t in the page. The words are still here. Press Enter in the field to try again.';
const ALT_NEVER = 'The alt text was not added: this block can’t be changed that way here. The words are still here.';
const LEFT = /^Your edit to Block content on “Pier 4” wasn’t applied\. .* Select the block to return to it\.$/;
const WAITS = /Undo waits\. Your edit to Block content on “Pier 4” isn’t applied\./;
const words = () => [field('alt').value, field('caption').value];

/** @param {import('node:test').TestContext} t @param {any} [block] @param {Parameters<typeof story>[2]} [how] */
async function app(t, block = PICTURE, how = {}) {
  const me = await story(t, block, how);
  return { ...me,
    async put(/** @type {string} */ name, /** @type {string} */ typed) {
      await me.write(name, typed);
      await me.leave(name);
    },
    async choose(/** @type {string} */ id) {
      me.editor.focusBlock(id);
      await quiet();
    },
    async press(/** @type {string} */ key) {
      field('alt').dispatchEvent(new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await quiet();
    },
    async undid() { me.undo(); await quiet(); },
    async redid() { me.redo(); await quiet(); },
    left: () => view.document.querySelector('[data-slot=agility-block-errors]')?.textContent ?? '' };
}
/** The caption the app never got. @param {any[]} sent */
const captions = (sent) => sent.filter((patch) => 'caption' in patch);

for (const type of ['figure', 'image']) for (const older of ['label', 'title', 'name']) {
  test(`a caption that waits doesn’t keep the first alt text out: ${type} with a ${older}`, async (t) => {
    const block = { id: 'img', type, src: SRC, [older]: LABEL }, me = await app(t, block);
    await me.put('caption', CAPTION);
    deepEqual([me.now(), me.sent, me.errors.length, words()], [block, [], 1, ['', CAPTION]]);
    match(me.bar(), /This can’t be done here/);
    await me.put('alt', ALT);
    deepEqual([me.now(), me.stored(), me.sent], [{ ...block, alt: ALT }, me.now(), [{ alt: ALT }]]);
    deepEqual([words(), me.panel()], [[ALT, CAPTION], '']);
    ok(me.warns(), 'the page still has words that aren’t in it');
    await me.settle();
  });
}

test('Undo waits for the caption, says so, and goes on when the author gives it up; so does Redo', async (t) => {
  for (const order of [['caption', 'alt'], ['alt', 'caption']]) {
    const me = await app(t);
    for (const name of order) await me.put(name, name === 'alt' ? ALT : CAPTION);
    deepEqual([me.now(), words()], [PIER, [ALT, CAPTION]], order.join());
    await me.undid();
    match(me.bar(), WAITS);
    deepEqual([me.now(), words()], [PIER, [ALT, CAPTION]], 'nothing is undone, and nothing is lost');
    await me.put('caption', LABEL);
    for (let round = 0; round < 2; round++) {
      await me.undid();
      deepEqual([me.now(), me.stored(), field('alt').value], [{ ...PICTURE, alt: '' }, me.now(), '']);
      await me.redid();
      deepEqual([me.now(), me.stored(), field('alt').value], [PIER, PIER, ALT]);
    }
    deepEqual([captions(me.sent), me.sent.length], [[], 5]);
    await me.settle();
  }
});

for (const [what, leave] of /** @type {[string, (me: any) => Promise<void>][]} */ ([
  ['Enter', (me) => me.press('Enter')], ['Escape', (me) => me.press('Escape')],
  ['another block', (me) => me.choose('p1')], ['Undo, which waits', (me) => me.undid()],
])) {
  test(`it goes in with ${what} too, and the caption is there when the block is chosen again`, async (t) => {
    const me = await app(t);
    await me.put('caption', CAPTION);
    await me.write('alt', ALT);
    await leave(me);
    await me.choose('p1');
    match(me.left(), LEFT);
    await me.choose('img');
    deepEqual([me.now(), me.stored(), words(), me.left()], [PIER, PIER, [ALT, CAPTION], '']);
    deepEqual(me.sent, [{ alt: ALT }]);
    await me.settle();
  });
}

for (const no of [false, true]) for (const other of [false, true]) {
  const where = other ? 'another block chosen' : 'the block still chosen';
  test(`an app that says ${no ? 'no' : 'yes'} after a while, ${where}: only the alt text went out`, async (t) => {
    const me = await app(t, PICTURE, { late: true });
    await me.put('caption', CAPTION);
    await me.put('alt', ALT);
    deepEqual([me.waits(), words()], [1, [ALT, CAPTION]]);
    if (other) {
      await me.choose('p1');
      match(me.left(), LEFT);
    }
    await me.answer(no);
    if (other) {
      match(me.left(), LEFT);
      await me.choose('img');
    }
    deepEqual([me.now(), words(), me.panel()], [no ? PICTURE : PIER, [ALT, CAPTION], no ? ALT_NOT_IN : '']);
    if (no) {
      await me.press('Enter');
      await me.answer();
      deepEqual([me.now(), words(), me.panel()], [PIER, [ALT, CAPTION], '']);
    }
    deepEqual([me.stored(), me.sent, me.waits()], [PIER, [{ alt: ALT }], 0]);
    await me.settle();
  });
}

test('an app that says no at once: both stay, the panel says so, and Enter puts the alt text in', async (t) => {
  const me = await app(t), { accept } = me.editor;
  me.editor.accept = () => { throw new Error('No room'); };
  await me.put('caption', CAPTION);
  await me.put('alt', ALT);
  deepEqual([me.now(), words(), me.panel()], [PICTURE, [ALT, CAPTION], ALT_NOT_IN]);
  me.editor.accept = accept;
  await me.press('Enter');
  deepEqual([me.now(), words(), me.panel(), me.sent], [PIER, [ALT, CAPTION], '', [{ alt: ALT }]]);
  await me.settle();
});

test('somebody else’s alt text stands while the caption waits, as before', async (t) => {
  const me = await app(t);
  await me.put('caption', CAPTION);
  await me.write('alt', ALT);
  ok(me.editor.apply({ op: 'patch-block', id: 'img', set: { alt: 'Theirs' } }));
  await quiet();
  await me.leave('alt');
  deepEqual([me.now().alt, me.stored().alt, words()], ['Theirs', 'Theirs', [ALT, CAPTION]]);
  await me.settle();
});

test('a first caption that can go in still goes in with the alt text, in one step', async (t) => {
  const { label, ...bare } = PICTURE, me = await app(t, bare);
  ok(label);
  await me.write('alt', ALT);
  me.editor.setAttribute('readonly', '');
  await quiet();
  await me.write('caption', CAPTION);
  me.editor.removeAttribute('readonly');
  await quiet();
  await me.press('Enter');
  deepEqual([me.now(), me.sent], [{ ...bare, alt: ALT, caption: CAPTION }, [{ alt: ALT, caption: CAPTION }]]);
  await me.settle();
});

test('contract 0.1 takes both, each as a step of its own', async (t) => {
  const me = await app(t, PICTURE, { contract: '' });
  await me.put('caption', CAPTION);
  await me.put('alt', ALT);
  deepEqual([me.now(), me.errors], [{ ...PIER, caption: CAPTION }, []]);
  await me.undid();
  deepEqual(me.now(), { ...PICTURE, caption: CAPTION });
  await me.undid();
  deepEqual(me.now(), PICTURE);
  await me.settle();
});

/** Blocks whose alt text can't go in, with the picture itself in another place, or none. */
const ELSEWHERE = /** @type {any[]} */ ([{ child: { src: SRC } }, { child: { src: SRC, alt: 'Older' } },
  { content: { src: SRC } }, { content: SRC }, { child: { alt: 'Older' } }]);
for (const place of ELSEWHERE) for (const beside of [false, true]) {
  const where = JSON.stringify(place).replaceAll(SRC, 'a picture');
  test(`the panel says that the alt text was not added: ${where}${beside ? ', a caption waits' : ''}`, async (t) => {
    const block = { id: 'img', type: 'figure', ...place }, me = await app(t, block);
    if (beside) await me.put('caption', CAPTION);
    await me.put('alt', ALT);
    deepEqual([me.now(), me.sent, me.panel()], [block, [], ALT_NEVER]);
    deepEqual([words(), me.errors.length], [[ALT, beside ? CAPTION : ''], beside ? 2 : 1], 'tried once');
    await me.write('alt', 'A quay');
    equal(me.panel(), '', 'the author writes on');
    await me.write('alt', ALT);
    await me.choose('p1');
    match(me.left(), /wasn’t applied/);
    await me.choose('img');
    deepEqual([words(), me.panel()], [[ALT, beside ? CAPTION : ''], ALT_NEVER]);
    await me.settle();
  });
}

for (const how of ['at once', 'after a while']) {
  test(`contract 0.1, a picture in the \`child\` or the \`content\`: an app’s no ${how} is said`, async (t) => {
    for (const place of [{ child: { src: SRC } }, { content: { src: SRC } }]) {
      const block = { id: 'img', type: 'figure', ...place }, me = await app(t, block, { contract: '' });
      me.editor.accept = () => {
        if (how === 'at once') throw new Error('No room');
        return new Promise((_, no) => { setTimeout(() => no(new Error('No room')), 5); });
      };
      await me.put('alt', ALT);
      await me.later(250);
      deepEqual([me.now(), field('alt').value, me.panel()], [block, ALT, ALT_NOT_IN]);
      await me.settle();
    }
  });
}

test('an Image block without a picture says nothing: its alt text waits for one', async (t) => {
  const me = await app(t, { id: 'img', type: 'figure', caption: '' });
  await me.put('alt', ALT);
  deepEqual([me.panel(), field('alt').value], ['', ALT]);
  await me.settle();
});
