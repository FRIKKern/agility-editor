// An app under contract 0.2 that sends a step the editor can't take back is told, in the refusal's technical text, what
// it can do instead. Each piece of advice is followed here word for word, and goes in, in an app that stores each step
// as the seams say. What the author reads is as before, and so is what the panel sends.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../scripts/lib/start-page.mjs';
import { fromCoreOp } from '../src/element/core-ops.js';
import { applyEditorOp } from '../src/element/proof.js';
import { validateSection } from '../src/model/place.js';
import { applyMoveBlock } from '../src/ops/move-block.js';
import { app, page } from '../test-support/core-app.mjs';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet } from '../test-support/held-saves.mjs';

const SAID = 'This can’t be done here. The page is unchanged.';
const BASE = 'Core cannot represent this patch or its inverse as JSON';
const PLACES = ' pin-frame for each frame with a place for this heading, with the pin (or null) and the places it has, '
  + 'but the new id for this one;';
const FRONT = ' move-block with the section’s id, that puts the new one at 0;';
const heading = (/** @type {string} */ more) => `${BASE}. Instead, send these ops in one call: insert-after with a new `
  + `heading after this one, with an id of its own and the fields this one should have;${more} `
  + 'remove-block for this one.';
const SIZES = 'send it again without the width and height that the block has no key for.';
const picture = (/** @type {string} */ type) =>
  `send insert-after with a new block of type ${type}, with an id of its own and the fields of this patch.`;
const only = (/** @type {string} */ advice) => `${BASE}. Instead, ${advice}`;
const FIELDS = { src: '/favicon.svg', alt: 'A pier' };

/** Any page, in an app that does with each step what the seams say. @param {any} section */
function host(section) {
  const me = app(section), { el } = me, all = { page: structuredClone(section) };
  let rev = 0;
  el.accept = async (/** @type {any[]} */ ops) => {
    for (const { ifRev, ...op } of JSON.parse(JSON.stringify(ops))) {
      ok(ifRev);
      const own = fromCoreOp(op, all.page);
      all.page = own.op === 'move-block' ? applyMoveBlock(all.page, own).section : applyEditorOp(all.page, own).section;
    }
    return { rev: String(++rev), field_revs: {} };
  };
  const step = async (/** @type {boolean} */ done) => {
    ok(done, JSON.stringify(me.errors));
    await setImmediate();
    deepEqual(el.section, all.page, 'the editor and the app hold the same page');
    return all.page;
  };
  return { ...me, step,
    refused(/** @type {any} */ op) {
      const before = el.section;
      equal(el.apply(op), false);
      deepEqual([el.section, all.page, me.errors.length], [before, before, 1]);
      const [{ code, message, retryable, technical }] = me.errors.splice(0);
      deepEqual([code, message, retryable], ['patch', SAID, false], 'all but the technical text is as before');
      return technical;
    } };
}

const patch = (/** @type {string} */ id, /** @type {any} */ set) => ({ op: 'patch-block', id, set });
const unpinned = (/** @type {any} */ section) => {
  for (const frame of Object.values(section.layout.frames)) { delete frame.places; delete frame.pin; }
  return section;
};
const HEADING = { type: 'heading', level: 2, heading: 'Words' };

for (const [where, make] of /** @type {[string, (block: any) => any][]} */ ([
  ['a pinned page', page], ['an article', (block) => {
    const section = /** @type {any} */ (startPage());
    section.blocks[1] = { id: 'p1', ...block };
    return section;
  }], ['a page without places', (block) => unpinned(page(block))],
])) for (const id of ['h1', 'p1']) for (const taken of [false, true]) {
  const what = taken ? 'taking a link target away' : 'a first link target', first = id === 'h1';
  test(`${what} on ${where}, ${first ? 'first' : 'later'}: the advice goes in, and one Undo takes it`, async () => {
    const start = make(HEADING), old = start.blocks.find((/** @type {any} */ each) => each.id === id);
    if (taken) old.anchor = 'here';
    const me = host(start), frames = Object.entries(start.layout.frames).filter(([, frame]) => frame.places);
    equal(me.refused(patch(id, { anchor: taken ? undefined : 'here' })),
      heading(`${frames.length ? PLACES : ''}${first ? FRONT : ''}`));
    const { anchor: _, ...bare } = old, block = { ...bare, id: 'new', ...(!taken && { anchor: 'here' }) };
    const renamed = (/** @type {any} */ places) =>
      Object.fromEntries(Object.entries(places).map(([key, place]) => [key === id ? 'new' : key, place]));
    const now = await me.step(me.el.apply([
      { op: 'insert-after', afterId: id, block },
      ...frames.map(([frame, { pin = null, places }]) => ({ op: 'pin-frame', frame, pin, places: renamed(places) })),
      ...(first ? [{ op: 'move-block', section: start.id, id: 'new', to: 0 }] : []),
      { op: 'remove-block', id },
    ]));
    const want = structuredClone(start);
    want.blocks[first ? 0 : 1] = block;
    for (const [frame] of frames) want.layout.frames[frame].places = renamed(want.layout.frames[frame].places);
    deepEqual([now, validateSection(now)], [want, validateSection(start)], 'only that heading is another');
    deepEqual(await me.step(me.el.undo()), start);
    deepEqual(await me.step(me.el.redo()), want);
  });
}

for (const type of ['figure', 'image']) {
  for (const more of [{ label: 'Pier' }, { title: 'Pier' }, { name: 'Pier' }, { text: 'Pier' }, { content: ' ' },
    { child: { src: '/old.png' } }, { slots: { media: { src: '/old.png' } } }, { caption: 7 }]) {
    test(`a first picture in ${JSON.stringify({ type, ...more })}: a new block takes it`, async () => {
      const start = page({ type, ...more }), me = host(start), set = { ...FIELDS, width: 40, height: 30 };
      equal(me.refused(patch('p1', set)), only(picture(type)), 'without the size it is refused too');
      equal(me.refused(patch('p1', FIELDS)), only(picture(type)));
      const now = await me.step(me.el.apply({ op: 'insert-after', afterId: 'p1', block: { type, id: 'new', ...set } }));
      deepEqual(now.blocks.toSpliced(2, 1), start.blocks);
      deepEqual(await me.step(me.el.undo()), start);
    });
  }

  for (const size of [{ width: 40, height: 30 }, { width: 40 }, { height: 30 }]) {
    test(`a first picture with ${JSON.stringify(size)} in an empty ${type}: both ways go in`, async () => {
      for (const way of [patch('p1', FIELDS),
        { op: 'insert-after', afterId: 'p1', block: { type, id: 'new', ...FIELDS, ...size } }]) {
        const me = host(page({ type, caption: '' }));
        equal(me.refused(patch('p1', { ...FIELDS, ...size })), only(`${SIZES} Or ${picture(type)}`));
        await me.step(me.el.apply(way));
      }
    });
  }
}

test('one size the block has a key for stays in the step', async () => {
  const me = host(page({ type: 'figure', width: 4 })), set = { ...FIELDS, width: 40 };
  match(me.refused(patch('p1', { ...set, height: 30 })), /without the width and height that the block has no key for/);
  equal((await me.step(me.el.apply(patch('p1', set)))).blocks[1].width, 40);
});

test('no advice is given where it wouldn’t go in, or for another step', () => {
  const related = page(HEADING), bound = page({ ...HEADING, binding: { field: 'title', slot: 'heading' } });
  related.layout.relations = /** @type {any} */ ([{ rel: 'align', edge: 'left', blocks: ['h1', 'p1'] }]);
  for (const [section, set] of /** @type {[any, any][]} */ ([
    [related, { anchor: 'here' }], [bound, { anchor: 'here' }],
    [page({ ...HEADING, anchor: 'here' }), { anchor: undefined, level: 9 }],
    [page({ type: 'quote', title: 'Older' }), { text: 'New' }],
    [page({ type: 'figure', src: '/a.png', label: 'Pier' }), { caption: 'New' }],
  ])) equal(host(section).refused(patch('p1', set)), BASE, JSON.stringify(set));
});

test('nothing of the page or the step is in it', () => {
  const secret = 'Zebra', blocks = [{ ...HEADING, heading: secret }, { type: 'figure', label: secret }];
  for (const [at, set] of [{ anchor: 'zebra' }, { src: 'https://zebra.example/a.png', alt: secret }].entries()) {
    const technical = host(page(blocks[at])).refused(patch('p1', set));
    doesNotMatch(technical, /zebra|p1|s1/i);
    match(technical, /Instead/);
  }
});

test('contract 0.1 answers as before: two fields, and no advice', () => {
  const { el, errors } = app(page({ type: 'figure', label: 'Pier' }), '0.1');
  equal(el.apply(patch('p1', { src: 'nowhere: ' })), false);
  deepEqual(Object.keys(errors[0]), ['code', 'message']);
});

test('the panel sends as often as before: an alt text goes alone only when the picture is there', async (t) => {
  const block = { ...EMPTY, label: 'Pier' }, me = await story(t, block), { apply } = me.editor;
  /** @type {any[]} */ const tried = [];
  me.editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...more) => {
    tried.push(Object.keys([op].flat()[0].set).sort().join());
    return apply.call(me.editor, op, ...more);
  };
  await me.write('alt', 'A pier');
  await me.write('caption', 'At dawn');
  await me.leave('caption');
  await me.bring('chosen');
  // As it was before the advice came: no `alt` alone follows a refusal, since there is no picture.
  deepEqual([me.now(), me.sent, tried], [block, [], ['alt', 'alt,caption', 'alt,caption,src']]);
  match(me.panel(), /^The image was not added: this block can’t be changed that way here\. Add a new Image block/);
  deepEqual([field('alt').value, field('caption').value], ['A pier', 'At dawn']);
  tried.length = 0;
  ok(me.editor.apply(patch('img', { label: 'Quay' })));
  await quiet();
  deepEqual([me.now(), me.sent.length, tried], [{ ...block, label: 'Quay' }, 1, ['label']]);
  await me.settle();
  const other = await story(t, { id: 'img', type: 'figure', src: SRC, label: 'Pier' });
  await other.write('caption', 'At dawn');
  await other.write('alt', 'A pier');
  await other.leave('alt');
  deepEqual([other.sent, other.now().alt, field('caption').value], [[{ alt: 'A pier' }], 'A pier', 'At dawn']);
  await other.settle();
});
