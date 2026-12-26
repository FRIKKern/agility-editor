// The author writes in a panel field exactly what somebody else has just put there, goes away, and changes it later:
// their words go from the page then, and the bar says so once. In a form whose questions have no ids it says nothing
// for as long as all of theirs still stands (docs/TEXT-OWNER.md, "Someone else's step arrives by itself").
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, SAID = shortOf(REPLACED), PANEL = '[data-slot=agility-block-inspector]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const ask = (/** @type {string} */ prompt, more = {}) => ({ type: 'text', prompt, ...more });
const blocks = (/** @type {any[]} */ questions) => /** @type {any[]} */ ([
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' },
  { id: 'li', type: 'list', ordered: true, start: 1, items: ['Oil', 'Wick'] },
  { id: 'fo', type: 'form', title: 'Ask us', intro: 'Hello', submitLabel: 'Send', questions },
  { id: 'h2', type: 'heading', level: 2, heading: 'Second' }]);

/** @param {import('node:test').TestContext} t @param {any[]} [questions] */
async function page(t, questions = [ask('Name'), ask('Town')]) {
  const all = blocks(questions), places = all.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }]);
  const section = { type: 'section', id: 's1', blocks: all, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(places) } } } };
  const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }], /** @type {any} */ ({ section }));
  const { editor } = me;
  const block = (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  const field = (/** @type {string} */ name, i = 0) => /** @type {HTMLInputElement[]} */ (
    [...doc.querySelectorAll(`${PANEL} :is(input, textarea)[name="${name}"]`)])
    .filter((each) => !each.closest('[hidden]'))[i];
  const it = { ...me, block, field,
    async leave() { /** @type {HTMLElement | null} */ (doc.activeElement)?.blur(); await later(); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await later(); },
    async write(/** @type {string} */ name, /** @type {string} */ value, i = 0) {
      const input = field(name, i);
      input.focus();
      input.value = value;
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    /** Somebody else's step, as an app puts it in. @param {string} id @param {any} set */
    async theirs(id, set) {
      assert.ok(editor.apply({ op: 'patch-block', id, set }, 'Theirs'));
      await quiet();
    },
    said: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .some((each) => each.textContent.includes(SAID)),
    /** The other's words went: said once, and one Undo brings them. @param {string} id @param {any} set */
    async told(id, set) {
      await later();
      assert.ok(it.said(), 'the bar says that a change was replaced');
      editor.undo();
      await later();
      assert.deepEqual(block(id), { ...block(id), ...set }, 'one Undo brings it back');
      await me.settle();
    },
    async silent() {
      await later();
      assert.ok(!it.said(), 'the bar says nothing');
      await me.settle();
    },
  };
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** The part, its field, what the author began on, theirs, the word both write, what the author writes later.
 * @type {[string, string, string, any, string, string][]} */
const PARTS = [['h1', 'heading', 'Lam', { heading: 'Lamp' }, 'Lamp', 'Lamp post'],
  ['li', 'list-item', 'Oil x', { items: ['Oil y', 'Wick'] }, 'Oil y', 'Oil yard'],
  ['li', 'list-start', '2', { start: 7 }, '7', '72'],
  ['fo', 'form-title', 'Lam', { title: 'Lamp' }, 'Lamp', 'Lamp post']];
/** The author writes the same as somebody else. @param {Me} me @param {typeof PARTS[number]} part */
async function agree(me, [id, name, began, theirs, both]) {
  await me.choose(id);
  await me.write(name, began);
  await me.theirs(id, theirs);
  await me.write(name, both);
}
/** An app that answers when it is told to. @param {Me} me @param {boolean} yes */
function late({ editor }, yes) {
  /** @type {(() => void) | undefined} */ let answer;
  editor.accept = () => new Promise((done, refuse) => {
    answer = () => yes ? done({ rev: '77' }) : refuse(new Error('No room'));
  });
  return async () => {
    assert.ok(answer, 'the app is asked');
    editor.accept = null;
    answer();
    await later();
  };
}

/** @type {[string, (me: Me, id: string, name: string) => Promise<unknown>][]} */ const AWAY = [
  ['the field is left', (me) => me.leave()],
  ['Escape', (me) => me.key('Escape')],
  ['another block is chosen', async (me, id) => { await me.choose('h2'); await me.choose(id); }],
  ['the page is locked and opened again', async (me) => {
    await me.leave();
    me.editor.readOnly = true;
    await later();
    me.editor.readOnly = false;
    await later();
  }],
  ['somebody else changes another part', async (me, id, name) => {
    await me.leave();
    await me.theirs(id, /** @type {any} */ ({ heading: { level: 2 }, 'list-item': { start: 4 },
      'list-start': { items: ['Theirs'] }, 'form-title': { intro: 'Theirs' } })[name]);
  }]];
for (const part of PARTS) for (const [how, away] of AWAY) {
  const [id, name, , theirs, , last] = part;
  test(`${name}: the author writes the same as somebody else, ${how}, and they write on: told once`, async (t) => {
    const me = await page(t);
    await agree(me, part);
    await away(me, id, name);
    await me.silent();
    await me.write(name, last);
    await me.leave();
    await me.told(id, theirs);
    // Theirs is shown by now.
    await me.write(name, last);
    await me.leave();
    await me.silent();
  });
}

test('nothing is said when theirs is shown in the field, or is gone already', async (t) => {
  /** @type {[string, (me: Me) => Promise<unknown>][]} */ const ways = [
    ['they change the same words once more', (me) => me.theirs('h1', { heading: 'Door' })],
    ['theirs is undone', async (me) => { me.editor.undo(); await later(); }],
    ['the author has replaced it, and writes on', async (me) => {
      await me.write('heading', 'Mine');
      await me.leave();
      assert.ok(me.said());
      me.editor.undo();
      me.editor.redo();
      await later();
    }]];
  for (const [what, go] of ways) await t.test(what, async (s) => {
    const me = await page(s);
    await agree(me, PARTS[0]);
    await me.leave();
    await go(me);
    await me.write('heading', 'Lamp post');
    await me.leave();
    assert.equal(me.block('h1').heading, 'Lamp post');
    await me.silent();
  });
});

test('an app that answers late: told after a yes, and after a no first when the words go in', async (t) => {
  for (const part of PARTS) for (const left of [true, false]) for (const other of [true, false]) {
    for (const yes of [true, false]) {
      const what = [part[1], left ? 'left in between' : 'written on', other && 'another block is chosen',
        yes ? 'yes' : 'no'].filter(Boolean).join(', ');
      await t.test(what, async (s) => {
        const [id, name, , theirs, , last] = part, me = await page(s);
        await agree(me, part);
        if (left) await me.leave();
        const answer = late(me, yes);
        await me.write(name, last);
        if (other) await me.choose('h2'); else await me.leave();
        await later();
        assert.ok(!me.said(), 'theirs is still in the page');
        await answer();
        assert.equal(me.said(), yes);
        if (yes) return me.told(id, theirs);
        if (other) await me.choose(id);
        await me.write(name, `${last}1`);
        await me.leave();
        return me.told(id, theirs);
      });
    }
  }
});

test('composed letters and emoji: none goes, and Undo and Redo bring theirs and the author’s back', async (t) => {
  const me = await page(t), theirs = 'Lampe 👩‍🚒 é', mine = 'Lampe 👩‍🚒 é 語🇳🇴';
  await agree(me, ['h1', 'heading', 'Lampe', { heading: theirs }, theirs, mine]);
  await me.leave();
  const input = me.field('heading');
  input.focus();
  input.dispatchEvent(new view.CompositionEvent('compositionstart', { bubbles: true }));
  await me.write('heading', `${theirs} ご`);
  assert.equal(me.block('h1').heading, theirs);
  await me.write('heading', mine);
  input.dispatchEvent(new view.CompositionEvent('compositionend', { bubbles: true }));
  await me.leave();
  assert.equal(me.block('h1').heading, mine);
  await later();
  assert.ok(me.said());
  me.editor.undo();
  await later();
  assert.equal(me.block('h1').heading, theirs);
  me.editor.redo();
  await later();
  assert.equal(me.block('h1').heading, mine);
  await me.settle();
});

test('the author alone writes the same on the canvas as waits in the panel: nothing is said later', async (t) => {
  for (const slow of [false, true]) for (const away of [false, true]) {
    const me = await page(t);
    await me.choose('h1');
    await me.write('anchor', 'not good');
    await me.write('heading', 'Lamp');
    await me.leave();
    await me.open('h1');
    me.box().select();
    await me.type('Lamp');
    const answer = slow ? late(me, true) : null;
    await me.key('Escape');
    await answer?.();
    assert.equal(me.block('h1').heading, 'Lamp');
    if (away) { await me.choose('h2'); await me.choose('h1'); }
    await me.write('anchor', 'good');
    await me.leave();
    await me.write('heading', 'Lamp post');
    await me.leave();
    assert.deepEqual([me.block('h1').heading, me.block('h1').anchor], ['Lamp post', 'good']);
    await me.silent();
  }
});

/** Theirs is in the first question, and the author has written the same there. @param {Me} me @param {any[]} theirs */
async function sameInForm(me, theirs) {
  await me.choose('fo');
  await me.write('form-label-0', 'Agen');
  await me.theirs('fo', { questions: theirs });
  await me.write('form-label-0', 'Agent');
}
const prompts = (/** @type {Me} */ me) => me.block('fo').questions.map((/** @type {any} */ each) => each.prompt);
for (const [ids, town] of /** @type {[string, any][]} */ ([['no question has an id', ask('Town')],
  ['one question has an id', ask('Town', { id: 'q2' })]])) {
  test(`${ids}: their word stands as another question is changed, and is told of first when it goes`, async (t) => {
    const me = await page(t, [ask('Name'), town]);
    await sameInForm(me, [ask('Agent'), town]);
    await me.write('form-label-1', 'Village');
    await me.leave();
    assert.deepEqual(prompts(me), ['Agent', 'Village']);
    await me.silent();
    await me.write('form-label-0', 'Agents');
    await me.leave();
    assert.deepEqual(prompts(me), ['Agents', 'Village']);
    await me.told('fo', { questions: [ask('Agent'), { ...town, prompt: 'Village' }] });
  });
  test(`${ids}: what somebody else changed beside the words goes with none of the author’s`, async (t) => {
    const me = await page(t, [ask('Name'), town]), theirs = [ask('Name', { required: true }), town];
    await me.choose('fo');
    await me.write('form-label-1', 'Village');
    await me.theirs('fo', { questions: theirs });
    await me.leave();
    assert.deepEqual(prompts(me), ['Name', 'Village']);
    await me.told('fo', { questions: theirs });
  });
}
