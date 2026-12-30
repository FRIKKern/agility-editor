// One press with the mouse on the words of a picture's caption puts the caret there, as in every other text, and the
// next letter goes in. A press on the picture itself still chooses it.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { asks, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const WORDS = 'A boat by the pier', PICTURE = { type: 'figure', src: 'https://a.example/a.png', alt: 'A boat' };
const later = (ms = 40) => new Promise((done) => { setTimeout(done, ms); });

/** The page with a paragraph above a picture, and a mouse. @param {any} t @param {(t: any) => Promise<any>} way
 * @param {Record<string, unknown>} [block] */
async function open(t, way, block = { ...PICTURE, caption: WORDS }) {
  const { getComputedStyle } = view, me = await way(t), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const page = editor.section;
  page.blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Draft' }, { id: 'p1', ...block }];
  editor.section = page;
  await quiet();
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const hand = mouse(view, quiet), part = (/** @type {string} */ name) =>
    canvas.querySelector(`[data-block-id=p1] ${name}`);
  return { ...me, canvas, hand, part, at: (n = 0) => placeOf(canvas, 'p1', n),
    // An empty one isn't drawn: then on the picture.
    caption: (n = 0) => hand.click(part('figcaption') ?? part('figure'), placeOf(canvas, 'p1', n)),
    title: (n = 0) => hand.click(canvas.querySelector('[data-block-id=h1] > *'), placeOf(canvas, 'h1', n)),
    boxes: () => canvas.querySelectorAll('[data-slot=agility-text]').length,
    block: () => editor.section.blocks[1],
    async press(/** @type {string} */ letters) {
      for (const letter of letters) { await me.key(letter); await me.type(letter); }
    } };
}

for (const [where, way] of Object.entries(WAYS).slice(0, 1)) {
  test(`${where}: the caret goes where the button went down in a caption, and the letters with it`, async (t) => {
    const me = await open(t, way);
    await me.caption(6);
    deepEqual(me.caret(), ['p1', WORDS, 6, 6]);
    equal(me.boxes(), 1);
    await me.press('! ');
    await me.key('Escape');
    await me.settle();
    deepEqual(me.block(), { id: 'p1', ...PICTURE, caption: 'A boat! by the pier' });
    me.undo();
    await quiet();
    deepEqual(me.block(), { id: 'p1', ...PICTURE, caption: WORDS });
  });

  test(`${where}: from a title to a caption and back, each letter is where it was typed`, async (t) => {
    const me = await open(t, way);
    await me.title(5);
    await me.press('!');
    await me.caption(18);
    await me.press('?');
    await me.title(0);
    await me.press('A ');
    await me.key('Escape');
    await me.settle();
    deepEqual([me.editor.section.blocks[0].heading, me.block().caption], ['A Draft!', `${WORDS}?`]);
  });

  test(`${where}: a press on the picture chooses it, also from its open caption, and keeps those words`, async (t) => {
    const me = await open(t, way);
    await me.hand.click(me.part('img'), me.at(3));
    deepEqual([me.editor.selected, me.boxes()], [['p1'], 0]);
    await me.caption(18);
    await me.press('!');
    await me.hand.click(me.part('img'), me.at(3));
    await me.settle();
    deepEqual([me.editor.selected, me.boxes(), me.block().caption], [['p1'], 0, `${WORDS}!`]);
  });

  test(`${where}: a press on the handle that lies over a chosen picture’s caption writes there`, async (t) => {
    const me = await open(t, way);
    await me.hand.click(me.part('img'), me.at(3));
    for (const edge of ['s', 'se']) {
      await me.hand.click(me.part(`[data-resize=${edge}] > span`), me.at(6));
      deepEqual(me.caret(), ['p1', WORDS, 6, 6], edge);
      await me.key('Escape');
      await me.settle();
    }
    // Under the words, on the handle for the width, or as a drag begins, it is the handle's.
    const { x, y } = me.at(6), below = { x, y: y + 40 };
    await me.hand.click(me.part('[data-resize=s] > span'), below);
    await me.hand.click(me.part('[data-resize=e] > span'), me.at(6));
    await me.hand.down(me.part('[data-resize=s] > span'), me.at(6));
    me.hand.send(me.canvas, 'pointermove', { x, y: y + 6 }, { buttons: 1 });
    await me.hand.up(me.canvas, me.at(6));
    deepEqual([me.editor.selected, me.boxes(), me.block().caption], [['p1'], 0, WORDS]);
  });

  test(`${where}: a drag from a caption, a finger and a pen don’t open it`, async (t) => {
    const me = await open(t, way), from = me.at(3);
    await me.hand.down(me.part('figcaption'), from);
    me.hand.send(me.canvas, 'pointermove', { x: from.x + 4, y: from.y }, { buttons: 1 });
    await me.hand.up(me.canvas, from);
    equal(me.boxes(), 0);
    for (const kind of ['touch', 'pen']) {
      await mouse(view, quiet, kind).click(me.part('figcaption'), from);
      deepEqual([me.editor.selected, me.boxes()], [['p1'], 0], kind);
    }
  });

  test(`${where}: no words, a picture from a field, and a page that can’t be edited: nothing opens`, async (t) => {
    for (const block of [{ ...PICTURE, caption: '' }, { ...PICTURE, caption: ' ' },
      { type: 'image', caption: WORDS, binding: { field: 'photo', mode: 'media' } }]) {
      const me = await open(t, way, block), start = me.block();
      await me.caption();
      deepEqual([me.editor.selected, me.boxes(), me.block()], [['p1'], 0, start], JSON.stringify(block));
    }
    const me = await open(t, way);
    me.editor.readOnly = true;
    await quiet();
    await me.caption(3);
    equal(me.boxes(), 0);
    match(me.editor.querySelector('[data-slot=agility-key-note]').textContent, /can’t be edited now/);
  });
}

test('letters typed after the press, while an app decides on the step before, go into the caption', async (t) => {
  const me = await open(t, asks);
  await me.title(5);
  await me.press('!');
  await me.caption(6);
  await me.press(' xy');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual(me.caret(), ['p1', 'A boat xy by the pier', 9, 9]);
  await me.key('Escape');
  for (let i = 0; i < 4; i++) { await me.answer(); await later(); }
  deepEqual([me.editor.section.blocks[0].heading, me.block().caption], ['Draft!', 'A boat xy by the pier']);
});

test('a caption that shows a label opens with it, and nothing is changed by looking', async (t) => {
  const me = await open(t, asks, { ...PICTURE, label: 'The harbour' }), start = me.block();
  me.editor.contract = '0.2';
  await quiet();
  await me.caption(3);
  deepEqual(me.caret(), ['p1', 'The harbour', 3, 3]);
  await me.key('Escape');
  await quiet();
  ok(!me.boxes());
  deepEqual(me.block(), start);
});
