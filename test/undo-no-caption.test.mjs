// Undo of a picture's first caption, in an app under contract 0.2: the picture is drawn as it was before the author
// wrote, for the author and for every reader. The app merges the patch into the block, as Core does, so the caption is
// there, and empty (../src/element/words-back.js). One the author has emptied is drawn the same, and is still written
// in the same place.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse } from '../test-support/drawn-page.mjs';
import { drawn, page, shown } from '../test-support/core-app.mjs';
import { asks, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, SRC = 'https://a.example/a.png';
const PICTURE = { type: 'figure', src: SRC, alt: 'A pier' };

/** The editor in that app, on a page with `block` in it. @param {import('node:test').TestContext} t
 * @param {Record<string, unknown>} block @param {boolean} [article] @param {string} [contract] */
async function story(t, block, article = false, contract = '0.2') {
  const me = await asks(t), { editor } = me, start = page(block, article);
  let stored = structuredClone(start), rev = 1;
  editor.contract = contract;
  const accept = async (/** @type {any[]} */ ops) => {
    for (const { id, patch, set = patch } of JSON.parse(JSON.stringify(ops))) {
      stored = { ...stored, blocks: stored.blocks.map((/** @type {any} */ each) => each.id === id
        ? { ...each, ...set } : each) };
    }
    return { rev: String(++rev), field_revs: {} };
  };
  editor.accept = accept;
  editor.section = structuredClone(start);
  await quiet();
  const node = () => editor.querySelector('[data-block-id=p1]');
  return { ...me, start, stored: () => stored, node,
    figure: () => node().querySelector('figure').outerHTML,
    box: () => /** @type {any} */ (editor.querySelector('[data-slot=agility-text]')),
    step: async (/** @type {'undo' | 'redo'} */ side) => { ok(me[side]()); await quiet(); },
    /** The same page, opened again as it was stored. */
    async reload() {
      editor.section = JSON.parse(JSON.stringify(stored));
      await quiet();
    } };
}

/** What each reader gets. Email holds an empty line where a picture has no alt text, and writes which way it reads as
 * soon as there is a caption, also an empty one: nobody sees it. @param {any} section */
const readers = (section) => ({ ...drawn(section), email: shown(section).email });

const caption = '12 סירות ליד Pier 3';

test('a mixed caption takes its own direction on the canvas and the Web as in mail', () => {
  const { canvas, live, site, judged, email } = drawn(page({ ...PICTURE, caption }));
  const direction = (html, tag) => {
    const root = new view.DOMParser().parseFromString(html, 'text/html');
    return [...root.querySelectorAll(tag)].filter(node => node.textContent === caption).map(node => node.dir);
  };
  deepEqual(direction(email, 'p'), ['auto']);
  deepEqual([canvas, live, site, judged].map(html => direction(html, 'figcaption')),
    [['auto'], ['auto'], ['auto'], ['auto']]);
});

test('a changed caption takes its own direction after Undo, Redo and reopening', async t => {
  const me = await story(t, { ...PICTURE, caption });
  await me.open('p1');
  equal(me.box().dir, 'auto');
  const next = caption + '!';
  me.box().value = next;
  await me.key('Escape');
  await quiet();
  const read = () => {
    const line = me.node().querySelector('figcaption');
    equal(line.textContent, me.stored().blocks[1].caption);
    return [line.textContent, line.dir];
  };
  const changed = read();
  await me.step('undo');
  const back = read();
  await me.step('redo');
  const again = read();
  await me.reload();
  deepEqual([changed, back, again, read()],
    [[next, 'auto'], [caption, 'auto'], [next, 'auto'], [next, 'auto']]);
});

for (const [what, block] of /** @type {[string, Record<string, unknown>][]} */ ([
  ['a picture with an alt text', PICTURE], ['a picture without one', { type: 'image', src: SRC }],
  ['an Image block without a picture', { type: 'figure' }],
])) for (const article of [false, true]) {
  test(`${what}${article ? ', in an article' : ''}: Undo of its first caption leaves nothing`, async (t) => {
    const me = await story(t, block, article), before = me.figure(), all = readers(me.start);
    doesNotMatch(before, /figcaption/);
    await me.open('p1');
    await me.type('At dawn');
    await me.key('Escape');
    await quiet();
    match(me.figure(), /<figcaption dir="auto">At dawn<\/figcaption>/);
    for (let round = 0; round < 2; round++) {
      await me.step('undo');
      equal(me.figure(), before);
      deepEqual(readers(me.stored()), all);
      equal(me.stored().blocks[1].caption, '', 'what the app is sent is as before');
      await me.step('redo');
      match(me.figure(), /<figcaption dir="auto">At dawn<\/figcaption>/);
      equal(me.stored().blocks[1].caption, 'At dawn');
    }
    await me.step('undo');
    await me.reload();
    equal(me.figure(), before);
    // And a caption is written there again.
    await me.open('p1');
    await me.type('At noon');
    await me.key('Escape');
    await quiet();
    match(me.figure(), /<figcaption dir="auto">At noon<\/figcaption>/);
    await me.step('undo');
    equal(me.figure(), before);
  });
}

for (const contract of ['0.1', '0.2']) {
  test(`contract ${contract}: a caption the author emptied is written in again, with Undo and Redo`, async (t) => {
    const me = await story(t, { ...PICTURE, caption: 'Old' }, true, contract);
    const said = () => me.stored().blocks[1].caption;
    await me.open('p1');
    me.box().value = '';
    await me.key('Escape');
    await quiet();
    deepEqual([said(), me.box()], ['', null]);
    doesNotMatch(me.figure(), /figcaption/);
    await me.open('p1');
    const { value, placeholder, style } = me.box();
    deepEqual([value, placeholder, style.position, style.bottom], ['', 'Image caption', 'absolute', '0px']);
    equal(style.font, 'var(--cap, inherit)', 'in the type of a caption, as where its words are');
    ok(me.node().querySelector('figure').contains(me.box()));
    await me.type('New');
    await me.key('Escape');
    await quiet();
    equal(said(), 'New');
    for (const [side, words] of /** @type {const} */ ([['undo', ''], ['undo', 'Old'], ['redo', ''], ['redo', 'New']])) {
      await me.step(side);
      equal(said(), words);
      equal(me.node().querySelector('figcaption')?.textContent ?? '', words);
    }
  });
}

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: a double click on a picture with an emptied caption opens it, one click doesn’t`, async (t) => {
    const { getComputedStyle } = view, me = await way(t), { editor } = me, now = editor.section;
    t.after(() => { view.getComputedStyle = getComputedStyle; });
    now.blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Draft' }, { id: 'p1', ...PICTURE, caption: '' }];
    editor.section = now;
    await quiet();
    const canvas = editor.querySelector('[data-slot=agility-canvas]'), at = { x: 180, y: 205 };
    draw(view, canvas);
    const hand = mouse(view, quiet), figure = () => canvas.querySelector('[data-block-id=p1] figure');
    await hand.click(figure(), at);
    deepEqual([editor.selected, canvas.querySelector('textarea')], [['p1'], null]);
    hand.send(figure(), 'dblclick', at);
    await quiet();
    equal(doc.activeElement, figure().querySelector('textarea'));
    await me.type('At dawn');
    await me.key('Escape');
    await me.settle();
    equal(figure().querySelector('figcaption').textContent, 'At dawn');
  });
}

for (const block of [{ type: 'figure', caption: '' }, { type: 'figure' }]) {
  test(`letters for a caption, and the page is put in anew: not “gone”, on ${JSON.stringify(block)}`, async (t) => {
    const me = await asks(t), { editor } = me, now = editor.section;
    now.blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Draft' }, { id: 'p1', ...block }];
    editor.section = now;
    await quiet();
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    editor.focusBlock('p1');
    await quiet();
    for (const key of ['Enter', 'a', 'b']) await me.key(key);
    const anew = structuredClone(editor.section);
    anew.blocks[0].heading = 'Theirs';
    editor.section = anew;
    for (let i = 0; i < 3; i++) {
      await new Promise((done) => { setTimeout(done, 60); });
      await me.settle();
    }
    match(doc.body.textContent, /Not written: “ab”\. The text was no longer open\./);
    doesNotMatch(doc.body.textContent, /is gone/);
  });
}
