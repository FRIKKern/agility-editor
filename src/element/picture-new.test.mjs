// A picture dropped where there is none: read first, then block and picture in one step, or nothing at all. The editor
// under it is the real one; a file is read when the test says so.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { PAGE_FULL } from '../chrome/image-file.js';
import { putSaid, stopSaid } from '../chrome/said-place.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mount } from './embed-harness.mjs';
import { COMING, goneWords, newPictures } from './picture-new.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const SRC = 'data:image/png;base64,AAAA';

/** @param {import('node:test').TestContext} t @param {any} [section] */
function open(t, section = undefined) {
  const { window } = new JSDOM(`<bp-agility><div data-slot="agility-bar"></div>
    <div data-slot="agility-canvas"></div></bp-agility><p id="reset-status"></p>`);
  const { el } = mount({ frame: 'wide' }, section), doc = window.document;
  const editor = /** @type {any} */ (doc.querySelector('bp-agility'));
  for (const name of ['section', 'rev', 'readOnly', 'selected', 'frame', 'fields', 'values']) {
    Object.defineProperty(editor, name, { get: () => el[name] });
  }
  let prepare = () => {};
  editor[STANDALONE_HISTORY] = () => ({ prepare });
  editor.apply = el.apply.bind(el);
  for (const type of ['bp-agility:ops', 'bp-agility:error']) el.addEventListener(type, (event) =>
    editor.dispatchEvent(Object.assign(new window.Event(type), { detail: /** @type {any} */ (event).detail })));
  /** @type {any[]} */ const files = [], said = [], shown = [];
  const add = newPictures(doc, editor, (words) => said.push(words), (id) => shown.push(id), /** @type {any} */ (
    (_win, file, fits, given, wanted) => new Promise((done) => {
      files.push({ name: file.name, fits, given, wanted, done });
    })));
  t.after(() => { stopSaid(editor); window.close(); });
  return {
    el, doc, window, editor, files, said, shown,
    drop: (/** @type {string} */ after, name = 'a.jpg') => add(after, new window.File(['x'], name)),
    ids: () => el.section.blocks.map((/** @type {any} */ { id }) => id),
    page: () => JSON.stringify(el.section),
    /** What stands in the bar. */
    bar: () => [...doc.querySelector('[data-slot=agility-said-line]').children]
      .filter((node) => !(/** @type {HTMLElement} */ (node).hidden)).map((node) => node.textContent).join(' '),
    replace: () => { prepare = () => {}; },
    leave() {
      const event = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

test('nothing is on the page until the file is read; then block and picture are one step, and one Undo', async (t) => {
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

test('a file that can’t be used, or that the page has no room for, leaves the page as it was', async (t) => {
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

test('two pictures below one block lie as they were dropped, and a third one later goes right under it', async (t) => {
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

test('the picture follows the block it was dropped at, and goes nowhere when that is gone', async (t) => {
  const i = open(t), done = i.drop('p1');
  i.el.select(['p1']);
  ok(i.el.deleteBlock());
  equal(i.files[0].wanted(), false, 'it isn’t even read');
  equal(i.files[0].given.aborted, true, 'and what was begun stops');
  const before = i.page();
  i.files[0].done({ src: SRC });
  await done;
  deepEqual([i.page(), i.said, i.bar()], [before, [goneWords('a.jpg')], '']);
});

test('another page in its place takes nothing, and says so with what the reset says', async (t) => {
  const i = open(t), before = i.page(), done = i.drop('p1');
  i.replace();
  i.files[0].done({ src: SRC });
  await done;
  await sleep(5);
  deepEqual([i.page(), i.said], [before, []]);
  match(i.doc.getElementById('reset-status')?.textContent ?? '', /“a\.jpg” was not added, since the page/);
});

test('leaving asks while one is on its way, and an answer covers the words that stand', async (t) => {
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

test('it waits for a text that is open, and leaves an author who has gone on where they are', async (t) => {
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

/** The last characters of the pictures that went in, from the top. @param {ReturnType<typeof open>} i */
const landed = (i) => i.el.section.blocks.filter((/** @type {any} */ { src }) => src?.startsWith(SRC))
  .map((/** @type {any} */ { src }) => src.slice(-1)).join('');

test('the first one dropped goes in first, also when the second is ready to go in before it', async (t) => {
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

test('dropped at two parts of one layout, they lie after it as they were dropped', async (t) => {
  const { state, blockIds: [a, b] } = instantiateTemplate('hero', /** @type {any} */ (
    { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } }));
  const i = open(t, state.section), one = i.drop(a), two = i.drop(b);
  i.files[0].done({ src: SRC + '1' });
  await one;
  i.files[1].done({ src: SRC + '2' });
  await two;
  equal(landed(i), '12');
});

test('it goes in below the block where that is now, when it was moved while the file was read', async (t) => {
  const i = open(t), done = i.drop('p1'), area = [30, 1, 32, 13];
  ok(i.el.apply({ op: 'place', frame: 'wide', id: 'p1', area }));
  i.files[0].done({ src: SRC });
  await done;
  const { id } = i.el.section.blocks.find((/** @type {any} */ { src }) => src === SRC);
  const { places } = i.el.section.layout.frames.wide;
  equal(places[id].area[0], places.p1.area[2]);
});

test('nothing is said, shown or let go of before the host has answered; a no is said with its reason', async (t) => {
  for (const yes of [true, false]) {
    const i = open(t), before = i.ids();
    /** @type {{ resolve: (rev: any) => void, reject: (error: Error) => void }} */ let host;
    i.el.accept = () => new Promise((resolve, reject) => { host = { resolve, reject }; });
    const done = i.drop('p1');
    i.files[0].done({ src: SRC, from: 9e6, to: 4e5 });
    await sleep(20);
    deepEqual([i.ids(), i.shown, i.said, i.leave()], [before, [], [], true]);
    match(i.bar(), /^Getting/);
    if (yes) host.resolve({ rev: '9' });
    else host.reject(new Error('The page is closed.'));
    await done;
    equal(i.leave(), false);
    if (yes) {
      deepEqual([i.ids().length, i.shown], [before.length + 1, [i.ids()[2]]]);
      match(i.said[0], /^Added to the page as a smaller copy/);
    } else deepEqual([i.ids(), i.shown, i.said], [before, [], ['“a.jpg” was not added. The page is closed.']]);
  }
});

test('an editor that is taken away leaves nothing behind in the page', async (t) => {
  const i = open(t), done = i.drop('p1');
  i.editor.remove();
  i.replace();
  i.doc.getElementById('reset-status')?.remove();
  i.files[0].done({ src: SRC });
  await done;
  await sleep(5);
  deepEqual([i.doc.body.textContent.trim(), i.said, i.leave()], ['', [], false]);
});
