// A lifted block, or several, dropped by key in an app that is asked about each step (`accept`) and takes its time: it
// is said to be dropped when the app has said yes, and not before. Until then the bar says that the page waits. What is
// said where the app answers in the same call is held here too, word for word.
import { deepEqual, doesNotMatch, equal, notDeepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { sayWords } from '../src/element/key-note.js';
import { later, slow, view } from '../test-support/slow-app.mjs';

const NAME = 'Paragraph “Draft”', WAITS = 'The page waits for an answer.';
const TEXTS = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'A third']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));
/** @typedef {{ both?: boolean, article?: boolean }} Page */
/** @param {any} t @param {Page} [page] */
async function app(t, { both = false, article = true } = {}) {
  const me = await slow(t, structuredClone(TEXTS)), { editor, canvas } = me;
  const { section } = editor, { places } = section.layout.frames.wide;
  Object.assign(places, { p1: { area: [2, 5, 3, 21] }, p2: { area: [3, 5, 4, 21] } });
  if (!article) for (const each of ['article', 'compactOrder']) delete section.layout[each];
  editor.section = section;
  if (both) editor.select(['h1', 'p1']);
  else editor.focusBlock('h1');
  canvas.querySelector('[data-block-id=h1]').focus();
  await later(70);
  const of = (/** @type {string} */ slot) => editor.querySelector(`[data-slot=${slot}]`);
  /** Every sentence that stood anywhere for a screen reader, or in the bar. @type {string[]} */ const ever = [];
  const watch = new view.MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      const { slot } = /** @type {any} */ (target).dataset;
      if (slot !== 'agility-status' && slot !== 'agility-said-aloud') continue;
      for (const { textContent } of addedNodes) if (textContent) ever.push(textContent);
    }
  });
  watch.observe(editor, { childList: true, subtree: true });
  t.after(() => watch.disconnect());
  return { ...me, ever, both, places: () => structuredClone(editor.section.layout.frames.wide.places),
    bar: () => [...of('agility-said-line').children].filter((at) => !at.hidden)
      .map((at) => at.firstElementChild.textContent),
    /** What a screen reader has got since the last time. */
    async heard() { await later(200); return ever.splice(0); },
    /** Lifts and moves, and drops by `drop`. */
    async drops(drop = ' ', arrow = 'ArrowRight') {
      await me.key(' ');
      await me.key(arrow);
      await later(70);
      ever.length = 0;
      await me.key(drop);
    } };
}
/** @typedef {Awaited<ReturnType<typeof app>>} App */

/** @type {[string, Page, string, string][]} */ const PAGES = [];
for (const article of [true, false]) for (const both of [false, true]) {
  PAGES.push([`${both ? 'two blocks' : 'one block'} ${article ? 'in an article' : 'on a page with places'}`,
    { both, article }, both ? '2 blocks' : NAME, both ? 'selected blocks' : NAME]);
}
/** What is said, word for word, where the answer comes in the same call. */
const PLACED = { one: `Dropped ${NAME}`, two: 'Dropped 2 blocks' };
/** Its row closes under it as it lands, and it covers another: the drop says where it is then. */
const LANDS = { both: false, article: false };
/** @param {any} t */
async function lands(t) {
  const me = await app(t, LANDS);
  me.editor.accept = () => ({ rev: '7' });
  await me.drops(' ', 'ArrowDown');
  const [said] = me.bar(), after = me.places(), again = await app(t, LANDS);
  ok(/^Dropped .*Row \d, column 5/.test(said), said);
  await again.drops(' ', 'ArrowDown');
  return { me: again, said, after };
}

for (const [what, page, who, no] of PAGES) {
  const asked = `Dropping ${who}. ${WAITS}`, dropped = page.both ? PLACED.two : PLACED.one;

  test(`${what}: a yes in the same call, or without an app, is told of as ever`, async (t) => {
    for (const accept of [() => ({ rev: '7' }), null]) {
      const me = await app(t, page);
      /** @type {string[][]} */ const seen = [];
      me.editor.addEventListener('bp-agility:ops', () => seen.push(me.bar()));
      me.editor.accept = accept;
      await me.drops();
      deepEqual([seen, me.bar(), await me.heard()], [[[dropped]], [dropped], [dropped]]);
    }
  });

  test(`${what}: a slow yes is waited for, and then the drop is said`, async (t) => {
    const me = await app(t, page), was = me.places();
    await me.drops();
    equal(me.waiting(), 1);
    deepEqual([me.bar(), await me.heard()], [[asked], [asked]]);
    await me.answer();
    deepEqual([me.bar(), await me.heard()], [[dropped], [dropped]]);
    notDeepEqual(me.places(), was);
    await later(2100);
    deepEqual(await me.heard(), [], 'once');
  });

  test(`${what}: a yes straight away is all that is heard`, async (t) => {
    const me = await app(t, page);
    me.editor.accept = async () => ({ rev: '7' });
    await me.drops('Enter');
    deepEqual([me.bar(), await me.heard()], [[dropped], [dropped]]);
  });

  test(`${what}: a no, slow or straight away, is said once, and nothing was dropped`, async (t) => {
    const said = `Could not move ${no}. No room`;
    for (const ms of [0, 300]) {
      const me = await app(t, page), was = me.places();
      me.editor.accept = async () => { if (ms) await later(ms); throw new Error('No room'); };
      await me.drops();
      await later(ms && ms + 20);
      deepEqual([me.bar(), await me.heard(), me.places()], [[said], ms ? [asked, said] : [said], was]);
      // And nothing of it comes up with the next step.
      me.editor.accept = () => ({ rev: '9' });
      await me.key('ArrowLeft', { shiftKey: true });
      doesNotMatch([...me.bar(), ...await me.heard()].join(' '), /Dropp/);
    }
  });

  test(`${what}: put back with Escape, no app is asked`, async (t) => {
    const me = await app(t, page), was = me.places();
    await me.drops('Escape');
    deepEqual([me.waiting(), me.bar(), me.places()], [0, [`${who} put back`], was]);
  });
}

const ASKED = `Dropping ${NAME}. ${WAITS}`;
test('no answer ever: nothing untrue is said, and the author gets on to the next block', async (t) => {
  const me = await app(t);
  await me.drops();
  await me.key('Escape');
  await me.key(' ');
  await me.key('ArrowDown');
  equal(me.box().closest('[data-block-id]').dataset.blockId, 'p1');
  await later(2100);
  doesNotMatch([...me.bar(), ...await me.heard()].join(' '), /Dropped|Could not/);
  equal(me.waiting(), 1);
});

test('a second lift waits for the first, and each is told of by its own answer', async (t) => {
  const me = await app(t);
  await me.drops();
  await me.key(' ');
  await me.key('ArrowRight');
  deepEqual([me.waiting(), me.bar()], [1, [ASKED]]);
  await me.answer();
  deepEqual(me.bar(), [PLACED.one]);
  await me.drops();
  deepEqual(me.bar(), [ASKED]);
  await me.answer();
  deepEqual(me.bar(), [PLACED.one]);
  equal(me.places().h1.area[1], 7);
});

/** @type {[string, (me: App) => unknown, RegExp][]} */ const NEWER = [
  ['Undo', (me) => me.editor.undo(), /Undo/],
  ['Delete', (me) => me.key('Delete'), /^Wait for the save to finish/],
  ['another choice', (me) => me.key('ArrowDown', { shiftKey: true }), /2 blocks selected/],
  ['words that wait for a place', (me) => sayWords(me.canvas, 'Not written: “abc”.'), /^Not written/]];
for (const [what, step, said] of NEWER) test(`${what} in the wait: what is said of it stands`, async (t) => {
  const me = await app(t);
  await me.drops();
  await me.heard();
  await step(me);
  const newer = me.bar();
  ok(newer.length === 1 && said.test(newer[0]), String(newer));
  await me.heard();
  await me.answer();
  deepEqual([me.bar(), await me.heard()], [newer, [PLACED.one]], 'and the drop is read out');
});

test('another block chosen in the wait: the answer is read out, and doesn’t stand by that block', async (t) => {
  const me = await app(t);
  await me.drops();
  await me.heard();
  me.editor.focusBlock('p2');
  deepEqual(me.bar(), []);
  await me.answer();
  deepEqual([me.bar(), await me.heard()], [[], [PLACED.one]]);
});

test('other blocks chosen in the wait: a no isn’t said of them', async (t) => {
  const me = await app(t, { both: true });
  me.editor.accept = async () => { await later(90); throw new Error('No room'); };
  await me.drops();
  me.editor.select(['p1', 'p2']);
  await later(120);
  deepEqual(me.bar(), ['Could not move 2 blocks. No room']);
});

test('the page is locked in the wait: the yes is still told of', async (t) => {
  const me = await app(t);
  await me.drops();
  me.editor.readOnly = true;
  await me.heard();
  await me.answer();
  ok((await me.heard()).includes(PLACED.one));
});

test('another layout is shown in the wait: no place in it is named', async (t) => {
  const { me } = await lands(t);
  me.editor.frame = 'compact';
  await me.heard();
  await me.answer();
  deepEqual(await me.heard(), [`Dropped ${NAME}`]);
});

test('a slow yes says where the block is, as a yes in the same call does', async (t) => {
  const { me, said, after } = await lands(t);
  deepEqual(me.bar(), [ASKED]);
  await me.answer();
  deepEqual([me.bar(), await me.heard(), me.places()], [[said], [said], after]);
});

for (const gone of [false, true]) {
  test(`somebody else ${gone ? 'deletes' : 'moves'} the block in the wait: no drop is claimed`, async (t) => {
    const me = await app(t), { section } = me.editor;
    await me.drops();
    if (gone) { section.blocks.shift(); delete section.layout.frames.wide.places.h1; }
    else section.layout.frames.wide.places.h1.area = [1, 1, 2, 9];
    me.editor.section = section;
    deepEqual(me.bar(), []);
    await me.heard();
    // The next block is dropped, and answered, before the first answer comes.
    const slowly = me.editor.accept, id = gone ? 'p1' : 'h1';
    me.editor.accept = () => ({ rev: '9' });
    me.editor.focusBlock(id);
    await me.drops();
    const said = me.bar();
    ok(said[0].startsWith('Dropped '));
    await me.heard();
    me.editor.accept = slowly;
    await me.answer();
    deepEqual([me.bar(), await me.heard()], [said, []], 'the late answer says nothing');
  });
}

test('the host gives a new revision in the wait: the page waits on, and then the drop is said', async (t) => {
  const me = await app(t);
  me.editor.contract = '0.2';
  const slowly = me.editor.accept;
  me.editor.accept = async () => ({ ...await slowly(), field_revs: {} });
  await later(70);
  me.editor.focusBlock('h1');
  await me.drops();
  deepEqual(me.bar(), [ASKED]);
  const was = me.places();
  me.editor.rev = '12';
  deepEqual([me.bar(), me.places()], [[ASKED], was]);
  await me.answer();
  deepEqual(me.bar(), [PLACED.one]);
  notDeepEqual(me.places(), was);
});
