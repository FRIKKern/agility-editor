// The first picture in an empty Image block, in an app that is asked about each step under contract 0.2, and does with
// it what Core does (test-support/core-app.mjs). Undo leaves an empty address, which every reader takes for none.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { validateSection } from '../src/model/place.js';
import { app, drawn, page, shown } from '../test-support/core-app.mjs';

const ADDRESS = '/favicon.svg', FILE = 'data:image/png;base64,iVBORw0KGgo=';
/** Empty Image blocks that take a first picture: the first is what + Block, Image puts in. */
const EMPTY = [{ type: 'figure', caption: '' }, { type: 'figure' }, { type: 'image' }, { type: 'image', caption: '' },
  { type: 'figure', caption: 'At dawn' }, { type: 'figure', caption: '', alt: 'A pier' },
  { type: 'image', alt: 'A pier', width: 40, height: 30 }, { type: 'figure', aspect: '16:9', decorative: 'yes' }];
const PICTURE = { src: ADDRESS, alt: 'A pier', width: 40, height: 30 };
/** Blocks that don't, and what is put in them: all but an empty Image block with a plain caption at most.
 * @type {[Record<string, unknown>, Record<string, unknown>?][]} */
const REFUSED = [
  // A picture under an older key, or words there.
  [{ type: 'figure', child: PICTURE }], [{ type: 'image', content: PICTURE }], [{ type: 'figure', content: ADDRESS }],
  [{ type: 'figure', caption: '', media: PICTURE }], [{ type: 'figure', slots: { media: PICTURE } }],
  [{ type: 'figure', content: ' ' }], [{ type: 'figure', child: { alt: 'A pier' } }],
  [{ type: 'figure', content: { src: '', caption: 'At dawn' } }],
  ...['heading', 'text', 'label', 'title', 'name', 'description', 'body', 'badge'].map((key) =>
    /** @type {[Record<string, unknown>]} */ ([{ type: 'figure', caption: '', [key]: 'Pier' }])),
  // A caption that isn't plain words.
  ...[null, 7, [{ type: 'text', text: 'Pier', marks: ['strong'] }]].map((caption) =>
    /** @type {[Record<string, unknown>]} */ ([{ type: 'figure', caption }])),
  // Another first key together with the picture, that isn't its alt text or its caption.
  ...[{ width: 40, height: 30 }, { width: 40 }, { label: 'Pier' }].map((more) =>
    /** @type {[Record<string, unknown>, Record<string, unknown>]} */ ([EMPTY[0], { src: FILE, ...more }])),
  [EMPTY[1], { src: FILE, alt: 'A pier', label: 'Pier' }],
];

/** The editor in that app, and a step that must go through. @param {any} section */
function story(section) {
  const me = app(section), { el, errors, host } = me;
  const step = async (/** @type {() => boolean} */ run) => {
    ok(run(), JSON.stringify(errors));
    await setImmediate();
    deepEqual(errors, []);
    deepEqual(el.section, host.page, 'the editor and the app hold the same page');
    return host.page.blocks[1];
  };
  return { ...me, undo: () => step(() => el.undo()), redo: () => step(() => el.redo()),
    put: (/** @type {Record<string, unknown>} */ set) => step(() => el.apply({ op: 'patch-block', id: 'p1', set })) };
}

test('an empty address is drawn as a missing one', () => {
  for (const block of EMPTY) for (const article of [false, true]) {
    const without = page(block, article), empty = page({ ...block, src: '' }, article);
    deepEqual(drawn(empty), drawn(without));
    deepEqual(validateSection(empty), validateSection(without));
  }
});

for (const block of [EMPTY[0], EMPTY[6]]) {
  const name = JSON.stringify(block);
  test(`the first picture is stored, with Undo, Redo and another picture after Undo, on ${name}`, async () => {
    const start = page(block), { put, undo, redo, host } = story(start), before = start.blocks[1];
    for (const src of [ADDRESS, FILE]) {
      deepEqual(await put({ src }), { ...before, src });
      for (let round = 0; round < 2; round++) {
        deepEqual(await undo(), { ...before, src: '' });
        deepEqual(drawn(host.page), drawn(start));
        deepEqual(await redo(), { ...before, src });
      }
      deepEqual(await undo(), { ...before, src: '' });
    }
  });
}

test('words typed with the first picture go and come back with it, where the block has a key for them', async () => {
  const words = { alt: 'A pier', caption: 'The pier at dawn' };
  for (const [block, typed] of /** @type {[any, any][]} */ ([
    [{ type: 'figure', caption: '' }, { caption: words.caption }], [{ type: 'image', alt: '', caption: '' }, words],
    [{ type: 'image', alt: 'A boat', caption: 'At noon' }, words],
  ])) {
    const { put, undo, redo } = story(page(block)), told = { ...block, id: 'p1', src: FILE, ...typed };
    deepEqual(await put({ src: FILE, ...typed }), told);
    deepEqual(await undo(), { ...block, id: 'p1', src: '' });
    deepEqual(await redo(), told);
    deepEqual(await undo(), { ...block, id: 'p1', src: '' });
  }
});

test('first words that come with the first picture go and come back with it, and Undo looks as before', async () => {
  const words = { alt: 'A pier', caption: 'The pier at dawn' };
  for (const block of [EMPTY[0], EMPTY[6]]) for (const typed of [{ alt: words.alt }, { caption: words.caption },
    words]) {
    const start = page(block), { put, undo, redo, host } = story(start);
    const told = { ...start.blocks[1], src: FILE, ...typed };
    const none = Object.fromEntries(Object.keys(typed).map((key) => [key, '']));
    const back = { ...none, ...start.blocks[1], src: '' };
    deepEqual(await put({ src: FILE, ...typed }), told);
    for (let round = 0; round < 2; round++) {
      deepEqual(await undo(), back);
      // Without a picture, Email has an empty line there both times (test/undo-no-caption.test.mjs).
      deepEqual({ ...drawn(host.page), email: shown(host.page).email }, { ...drawn(start), email: shown(start).email });
      deepEqual(validateSection(host.page), validateSection(start));
      deepEqual(await redo(), told);
    }
  }
});

test('a page stored after Undo opens again as it was, and takes a picture', async () => {
  const start = page(EMPTY[0]), first = story(start);
  await first.put({ src: ADDRESS });
  await first.undo();
  const again = story(JSON.parse(JSON.stringify(first.host.page)));
  deepEqual(drawn(again.el.section), drawn(start));
  equal((await again.put({ src: FILE })).src, FILE);
  equal((await again.undo()).src, '');
  equal((await again.redo()).src, FILE);
});

test('a second picture still gives way to the first one', async () => {
  const { put, undo } = story(page(EMPTY[0]));
  await put({ src: ADDRESS });
  await put({ src: FILE });
  equal((await undo()).src, ADDRESS);
  equal((await undo()).src, '');
});

test('a first alt text with another picture than the first: Undo gives the old one and no alt text', async () => {
  const old = { type: 'figure', caption: '', src: ADDRESS }, { put, undo, redo } = story(page(old));
  const told = await put({ src: FILE, alt: 'A pier' });
  deepEqual(told, { ...old, id: 'p1', src: FILE, alt: 'A pier' });
  deepEqual(await undo(), { ...old, id: 'p1', alt: '' });
  deepEqual(await redo(), told);
});

test('the first caption and the first picture are undone one at a time, in either order', async () => {
  const caption = 'The pier at dawn', bare = { type: 'figure', id: 'p1' };
  for (const [one, other] of [[{ src: FILE }, { caption }], [{ caption }, { src: FILE }]]) {
    const { put, undo, redo } = story(page(bare)), none = Object.fromEntries(Object.keys(one).map((key) => [key, '']));
    await put(one);
    deepEqual(await put(other), { ...bare, src: FILE, caption });
    await undo();
    deepEqual(await undo(), { ...bare, src: '', caption: '', ...none });
    await redo();
    deepEqual(await redo(), { ...bare, src: FILE, caption });
  }
});

test('an app changes a key before or after the first picture, and as many Undos bring it all back', async () => {
  for (const block of [EMPTY[0], { type: 'figure', caption: '', label: 'Pier' }]) {
    for (const spelled of [(/** @type {any} */ set) => ({ set }), (/** @type {any} */ patch) => ({ patch })]) {
      for (const key of ['caption', 'alt', 'label', 'title', 'name', 'src']) {
        const change = spelled({ [key]: key === 'src' ? ADDRESS : 'Changed' });
        for (const order of [[change, { set: { src: FILE } }], [{ set: { src: FILE } }, change]]) {
          const start = page(block), { el, errors, host } = app(start), what = JSON.stringify([block, order]);
          let steps = 0;
          for (const step of order) {
            if (el.apply({ op: 'patch-block', id: 'p1', ...step })) steps++;
            await setImmediate();
          }
          for (; steps; steps--) {
            ok(el.undo(), JSON.stringify(errors));
            await setImmediate();
          }
          deepEqual(el.section, host.page, what);
          // What had no key is empty now, and nothing else is changed.
          const { src = '', caption = '', alt = '', ...rest } = host.page.blocks[1];
          deepEqual({ src, caption, alt, ...rest }, { src: '', caption: '', alt: '', ...start.blocks[1] }, what);
        }
      }
    }
  }
});

test('a block that holds something else refuses the picture before it is sent', async () => {
  for (const [block, set = { src: FILE }] of REFUSED) {
    const start = page(block), { el, errors, host } = app(start), what = JSON.stringify([block, set]);
    equal(el.apply({ op: 'patch-block', id: 'p1', set }), false, what);
    await setImmediate();
    deepEqual([errors.length, errors[0].code, host.sent], [1, 'patch', []], what);
    deepEqual([el.section, host.page], [start, start], what);
  }
});

test('a page of our own still gets the key taken away', () => {
  const start = page(EMPTY[0]), { el } = app(start, '0.1');
  el.accept = null;
  ok(el.apply({ op: 'patch-block', id: 'p1', set: { src: ADDRESS } }));
  ok(el.undo());
  deepEqual(el.section, start);
});
