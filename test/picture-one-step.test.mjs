// A dropped or pasted picture is one step: one Undo takes it away with its block, and one that can't be used leaves
// the page as it was. The file is read first, which takes time, and the page can change meanwhile.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { PAGE_FULL, unreadable } from '../src/chrome/image-file.js';
import { replacedWords } from '../src/chrome/picture-page.js';
import { comingWords, READY, undoneWords } from '../src/chrome/picture-said.js';
import { mountWritingPage } from '../src/chrome/writing-page.js';
import { draftPayload, MAX_DRAFT_BYTES } from '../src/model/draft-size.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';
import { picture, url } from '../test-support/picture-panel.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const TEXT = '[data-slot=agility-text]', ALT = '[data-block-type=figure] [name=alt]';
const page = async (/** @type {import('node:test').TestContext} */ t, section = startPage()) =>
  pictures(t, await own(t, PANELS, /** @type {any} */ ({ section })));
const undo = async (/** @type {any} */ me, side = 'undo') => { me[side](); await quiet(); };
/** The page with its own look too, which lends Undo the first letters. */
const sheet = async (/** @type {import('node:test').TestContext} */ t) => pictures(t, await own(t, [...PANELS,
  { id: 'writing-page', mount: (/** @type {any} */ { editor }) => { mountWritingPage(doc, editor); } }],
/** @type {any} */ ({ section: startPage() })));
const button = () => /** @type {HTMLElement} */ (
  doc.querySelector('[data-slot=toolbar] ui-button[aria-label=Undo] [data-slot=button]'));
/** What Undo in the bar says it does, or 'off'. */
const says = () => button().hasAttribute('data-disabled') ? 'off' : button().title;
const press = async () => {
  button().dispatchEvent(new view.Event('click', { bubbles: true }));
  await quiet();
};
const ADD = 'Undo: add picture', WROTE = 'Undo: what you wrote';

for (const how of ['drop', 'paste']) {
  test(`one Undo takes back a picture after a ${how}, and one Redo brings it back`, async (t) => {
    const me = await page(t), start = structuredClone(me.editor.section), order = me.ids();
    me.editor.focusBlock('p1');
    await quiet();
    await (how === 'drop' ? me.drop('p1') : me.paste());
    const [, , added] = me.ids(), after = structuredClone(me.editor.section);
    deepEqual([me.ids(), me.holds(added), me.editor.selected], [order.toSpliced(2, 0, added), true, [added]]);
    equal(doc.activeElement, doc.querySelector(ALT), 'its description is next');
    equal(me.bar().includes('ready for the page'), false);
    await undo(me);
    deepEqual(me.editor.section, start);
    await undo(me, 'redo');
    deepEqual(me.editor.section, after);
    await me.settle();
  });
}

test('a damaged file and a full page leave the page unchanged, and say why', async (t) => {
  const me = await page(t), start = structuredClone(me.editor.section);
  await me.drop('p1', file('torn.png', Buffer.from('not a picture')));
  me.said(unreadable('torn.png'));
  deepEqual(me.editor.section, start);
  // As many letters more as the page has room for, less the ones that go.
  const { section, fields, rev, values } = me.editor;
  const room = MAX_DRAFT_BYTES - draftPayload(section, fields, rev, undefined, values).length;
  me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'a'.repeat(room) } });
  await quiet();
  const full = structuredClone(me.editor.section);
  await me.drop('h1');
  me.said(PAGE_FULL);
  deepEqual([me.editor.section, me.warns()], [full, true]);
  await undo(me);
  deepEqual(me.editor.section, start, 'no step of its own');
  await me.settle();
});

test('while it is read the bar says so and leaving asks, and then neither', async (t) => {
  const me = await page(t), open = me.slow(), start = me.ids();
  equal(me.warns(), false);
  await me.drop('p1');
  deepEqual([me.ids(), me.warns()], [start, true]);
  match(me.bar(), new RegExp(comingWords('shot.png')));
  me.editor.focusBlock('h1');
  await quiet();
  match(me.bar(), /ready for the page/, 'also when another block is chosen');
  await open();
  deepEqual([me.ids().length, me.editor.selected], [start.length + 1, ['h1']], 'who went on is left there');
  equal(me.bar().includes('ready for the page'), false);
  await me.settle();
  await quiet();
  equal(me.warns(), false);
});

test('another page meanwhile doesn’t get it', async (t) => {
  const me = await page(t), open = me.slow();
  await me.drop('p1');
  me.editor.section = startPage();
  await open();
  await me.later(20);
  deepEqual(me.editor.section, startPage());
  equal(doc.body.textContent?.includes(replacedWords('shot.png')), true);
});

test('when the block above is deleted meanwhile it comes where that was', async (t) => {
  const me = await page(t), open = me.slow(), [h1, p1, ...rest] = me.ids();
  await me.drop(p1);
  me.editor.apply({ op: 'remove-block', id: p1 });
  await quiet();
  await open();
  const [, added] = me.ids();
  deepEqual([me.ids(), me.holds(added)], [[h1, added, ...rest], true]);
  await me.settle();
});

test('it waits for a text that is opened meanwhile', async (t) => {
  const me = await page(t), open = me.slow(), start = me.ids();
  await me.drop('p1');
  await me.open('h1');
  await me.type('!');
  await open();
  deepEqual([me.ids(), Boolean(doc.querySelector(TEXT))], [start, true]);
  match(me.bar(), new RegExp(READY.slice(0, 22)));
  await me.key('Escape');
  await me.later(300);
  equal(me.holds(me.ids()[2]), true);
  match(me.block('h1').heading, /!/);
  await me.settle();
});

for (const [how, id] of [['a new picture', 'p1'], ['a picture in another one’s place', 'img']]) {
  test(`Undo while ${how} is read gives it up, and the author’s words can still be had back`, async (t) => {
    const me = await page(t), open = me.slow(), was = me.block('p1').text, words = `${was} NEW`;
    me.replaces();
    await me.open('p1');
    await me.type(' NEW');
    await me.key('Escape');
    await me.settle();
    const start = structuredClone(me.editor.section);
    await me.drop(id);
    equal(me.warns(), true);
    await undo(me);
    deepEqual(me.editor.section, start, 'the page is left alone');
    match(me.bar(), /ot added.* you pressed Undo/);
    equal(me.warns(), false);
    await open();
    await me.later(300);
    deepEqual(me.editor.section, start, 'and it doesn’t come later');
    await undo(me);
    equal(me.block('p1').text, was, 'the next Undo is the page’s own');
    await undo(me, 'redo');
    equal(me.block('p1').text, words);
    await me.settle();
  });
}

test('Undo gives up the newest of two, the button is on for it, and the other one still comes', async (t) => {
  const me = await page(t), open = me.slow(), start = me.ids();
  const button = doc.querySelector('[data-slot=toolbar] [data-slot=button]');
  equal(button?.hasAttribute('data-disabled'), true, 'nothing to undo');
  await me.drop('h1', file('one.png'), 20);
  await me.drop('p1', file('two.png'), 20);
  equal(button?.hasAttribute('data-disabled'), false);
  button?.dispatchEvent(new view.Event('click', { bubbles: true }));
  await quiet();
  await open();
  await me.later(30);
  deepEqual([me.ids().length, me.holds(me.ids()[1])], [start.length + 1, true]);
  await undo(me);
  deepEqual(me.ids(), start);
  await me.settle();
});

test('Undo after another page came is that page’s own', async (t) => {
  const me = await page(t), open = me.slow();
  await me.drop('p1');
  me.editor.section = startPage();
  me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Other' } });
  await quiet();
  await undo(me);
  deepEqual(me.editor.section, startPage());
  await open();
  await me.later(20);
  await me.settle();
});

test('on another page Undo is off for the old page’s picture, and on for one of its own', async (t) => {
  const me = await page(t), open = me.slow();
  await me.drop('p1', file('old.png'), 20);
  equal(says(), ADD);
  me.editor.section = startPage();
  await quiet();
  equal(says(), 'off');
  await me.drop('p1', file('new.png'), 20);
  equal(says(), ADD);
  await press();
  me.said(undoneWords('new.png'));
  equal(says(), 'off');
  await open();
  await me.later(20);
  deepEqual([me.editor.section, says()], [startPage(), 'off']);
  await me.settle();
});

test('words written while a picture is read have the button once the picture is given up', async (t) => {
  const me = await sheet(t), open = me.slow(), was = me.block('h1').heading;
  await me.drop('p1', file(), 20);
  await me.open('h1');
  await me.type('XY');
  equal(says(), ADD, 'the picture first');
  await press();
  me.said(undoneWords('shot.png'));
  deepEqual([me.box().value, says()], [`${was}XY`, WROTE], 'with no letter more');
  await press();
  deepEqual([me.box().value, says()], [was, 'off']);
  await open();
  await me.settle();
});

test('words written on another page have the button, not the old page’s picture', async (t) => {
  const me = await sheet(t), open = me.slow(), was = me.block('h1').heading;
  await me.drop('p1', file(), 20);
  me.editor.section = startPage();
  await quiet();
  await me.open('h1');
  await me.type('XY');
  equal(says(), WROTE);
  await press();
  deepEqual([me.box().value, says()], [was, 'off']);
  await open();
  await me.settle();
});

test('two pasted right after each other come in that order', async (t) => {
  const me = await page(t), open = me.slow(), start = me.ids();
  me.editor.focusBlock('p1');
  await quiet();
  await me.drop('p1', file('one.png'), 70);
  await me.drop('p1', file('two.png', picture(2)), 70);
  await open();
  const first = me.ids()[2];
  await open();
  await me.later(20);
  const [, , one, two] = me.ids();
  deepEqual([one, me.holds(two), me.ids().length], [first, true, start.length + 2]);
  await me.settle();
});

test('Undo while the second pasted picture is loading leaves the first for the next Undo', async (t) => {
  const me = await page(t), start = structuredClone(me.editor.section);
  const one = picture(1), two = picture(2), reading = Promise.withResolvers(), finish = Promise.withResolvers();
  t.after(() => finish.resolve());
  t.mock.method(view.Image.prototype, 'decode', function () {
    if (this.src !== url(two)) return Promise.resolve();
    reading.resolve();
    return finish.promise;
  });

  me.editor.focusBlock('p1');
  await quiet();
  for (const pasted of [file('one.png', one), file('two.png', two)]) {
    const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
      { clipboardData: { files: [pasted], types: ['Files'], getData: () => '' } });
    (doc.activeElement ?? doc.body).dispatchEvent(event);
    equal(event.defaultPrevented, true);
  }
  await reading.promise;
  const first = structuredClone(me.editor.section);
  equal(first.blocks[2].src, url(one));
  deepEqual(first.blocks.toSpliced(2, 1), start.blocks);

  await undo(me);
  deepEqual(me.editor.section, first, 'the first picture stays');
  finish.resolve();
  await quiet();
  deepEqual(me.editor.section, first, 'the second picture never comes');
  await undo(me);
  deepEqual(me.editor.section, start);
  await undo(me, 'redo');
  deepEqual(me.editor.section, first);
  await me.settle();
});

test('two at once both come, each as its own step', async (t) => {
  const me = await page(t), open = me.slow(), start = me.ids();
  await me.drop('h1', file('one.png'), 20);
  await me.drop('p1', file('two.png'), 20);
  await open();
  await open();
  const now = me.ids();
  deepEqual([now.length, me.holds(now[1]), me.holds(now[3])], [start.length + 2, true, true]);
  await undo(me);
  await undo(me);
  deepEqual(me.ids(), start);
  await me.settle();
});

for (const words of ['New words', '']) {
  test(`dropped while a new paragraph is open${words ? '' : ', with no words'}, it comes below that`, async (t) => {
    const me = await page(t), start = me.ids();
    await me.open('p1');
    await me.key('Enter');
    equal(me.box().dataset.draft, '', 'it has no block yet');
    await me.type(words);
    await me.drop('p1');
    const [, , next, after] = me.ids();
    equal(me.holds(words ? after : next), true);
    if (words) equal(me.block(next).text, words);
    equal(me.ids().length, start.length + (words ? 2 : 1));
    await me.settle();
  });
}

test('dropped on another block while a new paragraph is open, it comes below that block', async (t) => {
  const me = await page(t);
  await me.open('p1');
  await me.key('Enter');
  await me.type('New words');
  await me.drop('h1');
  const [h1, added, p1, next] = me.ids();
  deepEqual([h1, me.holds(added), p1, me.block(next).text], ['h1', true, 'p1', 'New words']);
  await me.settle();
});
