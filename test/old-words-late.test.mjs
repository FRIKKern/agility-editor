// Words an old page keeps under another name, in an app that takes its time to answer, and while somebody else changes
// them: what opens is what is seen, and no letter goes.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { own, quiet } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';
import { slow } from '../test-support/slow-app.mjs';

const REPLACED = /other words or formatting that the page didn’t show/;
/** What an eye meets in the bar. The line for screen readers beside it gets the sentence later and keeps it for 2 s.
 * @param {any} me */
const seen = (me) => {
  const lines = [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')];
  ok(lines.length, 'the bar has its line');
  return lines.filter((each) => !each.hidden).map((each) => each.textContent).join(' ');
};
const LIST = [{ type: 'text', value: 'Hidden' }], OLD = { id: 'b', text: 'Old words' };

for (const [what, block, own] of /** @type {[string, any, string][]} */ ([
  ['a heading', { ...OLD, type: 'heading', level: 2, content: LIST }, 'heading'],
  ['a paragraph', { ...OLD, type: 'paragraph', content: LIST }, 'text'],
])) for (const well of [true, false]) {
  test(`${what}: letters after Enter are kept, and so is what was hidden, on a ${well ? 'yes' : 'no'}`, async (t) => {
    const me = await slow(t, [{ id: 'top', type: 'paragraph', text: 'Top' }, block]);
    await me.open('b');
    equal(me.box().value, 'Old words');
    await me.type('!');
    await me.key('Enter');
    await me.type('New');
    if (!well) me.fail('no');
    await me.answer();
    const now = me.editor.section.blocks[1];
    if (!well) {
      deepEqual([now, me.boxes()], [block, ['Old words!\nNew']], 'nothing is replaced');
      doesNotMatch(me.said(), REPLACED);
      return;
    }
    deepEqual([now[own], now.text, now.content], ['Old words!', 'Old words!', [{ type: 'text', value: 'Old words!' }]]);
    deepEqual(me.boxes(), ['New']);
    await me.type('er');
    doesNotMatch(seen(me), REPLACED, 'beside new words it would seem to be about them');
    await me.key('Escape');
    await me.all();
    equal(me.editor.section.blocks[2].text, 'Newer');
    me.undo();
    await me.all();
    me.undo();
    await me.all();
    deepEqual(me.editor.section.blocks[1], block, 'two Undos give back all of it');
  });
}

test('somebody else changes words kept under another name: the author has theirs, or keeps their own', async (t) => {
  for (const [key, type] of [['text', 'heading'], ['content', 'heading'], ['content', 'paragraph']]) {
    for (const wrote of [false, true]) {
      const old = { id: 'b', type, ...(type === 'heading' && { level: 2 }), [key]: 'Old words' };
      const me = await own(t, [], { section: pageWith(old) }), { editor } = me;
      await me.open('b');
      const box = me.box();
      equal(box.value, 'Old words', `${type} in ${key}`);
      if (wrote) await me.type('!');
      const mine = type === 'heading' ? 'heading' : 'text';
      ok(editor.apply({ op: 'patch-block', id: 'b', set: { [mine]: 'Theirs' } }, 'Changed'));
      await quiet();
      equal(box.value, wrote ? 'Old words!' : 'Theirs');
      await me.key('Escape');
      await me.key('Escape');
      const now = editor.section.blocks.find((/** @type {any} */ each) => each.id === 'b');
      equal(now[mine], wrote ? 'Old words!' : 'Theirs');
      if (!wrote) continue;
      match(box.isConnected ? 'open' : 'closed', /closed/);
      me.undo();
      await quiet();
      equal(editor.section.blocks.find((/** @type {any} */ each) => each.id === 'b')[mine], 'Theirs');
    }
  }
});

test('a heading’s name changes only with the words that take its place', async (t) => {
  const block = { id: 'b', type: 'heading', level: 2, name: 'Old words' };
  const me = await own(t, [], { section: pageWith(block) });
  const at = () => me.editor.section.blocks[1];
  ok(!me.editor.apply({ op: 'patch-block', id: 'b', set: { name: 'Other' } }, 'Changed'));
  deepEqual(at(), block);
  await me.open('b');
  await me.type('!');
  await me.key('Escape');
  deepEqual([at().heading, at().name], ['Old words!', 'Old words!']);
  me.undo();
  await quiet();
  deepEqual(at(), block);
});
