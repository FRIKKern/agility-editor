// Words in the panel beside the canvas (docs/TEXT-OWNER.md, rules 2, 3 and 6): Undo never writes over them, what is
// kept for a block that Undo changed goes with a sentence, and somebody else's version doesn't take the caret.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const TITLE = 'Lamp notes', ONE = 'The lamp stands here.';
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p1', type: 'paragraph', text: ONE },
  { id: 'p2', type: 'paragraph', text: 'A drawer holds string.' }],
layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  relations: [], frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    p1: { area: [3, 5, 5, 21] }, p2: { area: [5, 5, 7, 21] } } } } } });

/** The page with its panel, and the author in it. @param {import('node:test').TestContext} t
 * @param {(blocks: any[]) => void} [change] */
async function page(t, change) {
  const start = section();
  change?.(start.blocks);
  const me = await own(t, PANELS, /** @type {any} */ ({ section: start })), { editor } = me;
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (
    [...doc.querySelectorAll(`[data-slot=agility-block-inspector] [name=${name}]`)]
      .find((input) => !input.closest('[hidden]')));
  return { ...me, field,
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async write(/** @type {string} */ name, /** @type {string} */ value) {
      const input = field(name);
      input.focus();
      input.value = value;
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    async leave() { /** @type {HTMLElement} */ (doc.activeElement).blur(); await quiet(); },
    async press(/** @type {string} */ label) {
      await this.leave();
      /** @type {HTMLElement} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
      await quiet();
    },
    heading: () => editor.section.blocks[0].heading,
    /** What the bar's place shows now. */
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((box) => !box.hidden)
      .map((box) => box.textContent).join(' '),
  };
}

test('Undo and Redo wait while words in the panel can’t be applied, and say why', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.leave();
  assert.equal(me.heading(), `${TITLE} two`);
  await me.write('anchor', 'opening hours');
  await me.press('Undo');
  assert.equal(me.heading(), `${TITLE} two`, 'nothing is undone');
  assert.equal(me.field('anchor').value, 'opening hours');
  assert.match(me.shown(), /^Undo waits\. Your edit to Link target on “Lamp notes two” isn’t applied\. Use /);
  await me.write('anchor', 'opening-hours');
  assert.doesNotMatch(me.shown(), /waits/, 'it is over when the author writes on');
  await me.press('Undo');
  assert.deepEqual([me.heading(), me.field('anchor').value], [`${TITLE} two`, ''], 'it was applied, as one step');
  await me.press('Undo');
  assert.equal(me.heading(), TITLE);
  await me.write('anchor', 'opening hours');
  await me.press('Redo');
  assert.equal(me.heading(), TITLE);
  assert.match(me.shown(), /^Redo waits\. /);
  await me.settle();
});

test('words kept for a block that Undo changes are gone, and the page says so', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.leave();
  await me.write('anchor', 'opening hours');
  await me.leave();
  await me.choose('p2');
  await me.settle();
  assert.ok(me.warns(), 'leaving asks: the words are kept');
  await me.key('z', { metaKey: true });
  assert.equal(me.heading(), TITLE);
  assert.equal(me.shown(), 'Undo changed the block, so words you hadn’t applied there are gone: opening hours');
  await me.choose('p2');
  await me.choose('h1');
  assert.equal(me.field('anchor').value, '', 'and they don’t come back');
  assert.doesNotMatch(me.shown(), /gone/);
  await me.settle();
  assert.ok(!me.warns());
});

test('which words are gone is seen also while an error stands', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.leave();
  me.fail('refused');
  await me.answer();
  await me.write('anchor', 'the “old” pier');
  await me.write('anchor', 'the “old”  pier');
  await me.leave();
  await me.choose('p2');
  await me.key('z', { metaKey: true });
  assert.equal(me.heading(), TITLE);
  assert.match(me.shown(), /No room/, 'what is wrong with the save');
  assert.match(me.shown(), /are gone: the "old" pier/, 'and the words, in marks that are never cut');
  me.fail('');
  await me.settle();
});

test('an edit without words that Undo goes past is named too', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.leave();
  await me.write('heading', '');
  await me.leave();
  await me.choose('p2');
  await me.key('z', { metaKey: true });
  assert.equal(me.heading(), TITLE);
  assert.equal(me.shown(), 'Undo changed the block, so your edit that wasn’t applied there is gone.');
  await me.settle();
});

test('words kept for a list that Undo changes are gone, and the page says which', async (t) => {
  const me = await page(t, (blocks) => { blocks[1] = { id: 'p1', type: 'list', ordered: true, start: 1,
    items: ['Oil', 'Wick'] }; });
  await me.choose('p1');
  await me.write('list-item', 'Lamp oil');
  await me.leave();
  assert.deepEqual(me.editor.section.blocks[1].items, ['Lamp oil', 'Wick']);
  await me.write('list-start', '');
  await me.write('list-item', 'Whale oil');
  await me.leave();
  await me.choose('p2');
  await me.key('z', { metaKey: true });
  assert.deepEqual(me.editor.section.blocks[1].items, ['Oil', 'Wick']);
  assert.match(me.shown(), /are gone: Whale oil$/);
  await me.choose('p1');
  assert.equal(me.field('list-item').value, 'Oil');
  await me.settle();
});

test('words that aren’t applied go with a block that is deleted, and the page says which', async (t) => {
  for (const how of ['canvas', 'panel']) {
    const me = await page(t);
    await me.choose('h1');
    await me.write('anchor', 'opening hours');
    if (how === 'panel') await me.press('Delete block');
    else {
      await me.choose('h1');
      await me.key('Delete');
    }
    assert.equal(me.editor.section.blocks.length, 2);
    assert.equal(me.shown(),
      'The block is deleted, so words you hadn’t applied there are gone: opening hours');
    await me.press('Undo');
    assert.equal(me.heading(), TITLE);
    assert.equal(me.field('anchor').value, '');
    assert.doesNotMatch(me.shown(), /are gone/);
    await me.settle();
    // Nothing is said of a block that had nothing left to apply.
    await me.choose('p1');
    await me.key('Delete');
    assert.match(me.shown(), /^Deleted /);
    await me.settle();
  }
});

test('words kept for a block that Undo doesn’t change stay', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' More.');
  await me.key('Escape');
  await me.choose('h1');
  await me.write('anchor', 'opening hours');
  await me.leave();
  await me.choose('p1');
  await me.key('z', { metaKey: true });
  assert.equal(me.editor.section.blocks[2].text, 'A drawer holds string.');
  await me.choose('h1');
  assert.equal(me.field('anchor').value, 'opening hours');
  await me.settle();
});

test('somebody else’s version is told of, and the caret stays in the panel', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' Earlier.');
  await me.key('Escape');
  await me.choose('h1');
  await me.write('heading', `${TITLE} and mo`);
  const input = me.field('heading');
  me.fail('conflict');
  await me.answer();
  assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'the page says so');
  assert.equal(doc.activeElement?.getAttribute('name'), 'heading');
  assert.ok(doc.activeElement === input, 'it is the same field');
  assert.equal(input.value, `${TITLE} and mo`);
  await me.write('heading', `${TITLE} and more`);
  await me.leave();
  assert.equal(me.heading(), `${TITLE} and more`);
  me.fail('');
});

test('somebody else’s version is told of, and the caret stays in "Edit paragraph"', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' Earlier.');
  await me.key('Escape');
  await me.choose('p1');
  await me.press('Edit paragraph');
  await me.type(' And mo');
  const input = me.box();
  assert.equal(input.value, `${ONE} And mo`);
  me.fail('conflict');
  await me.answer();
  assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'the page says so');
  await me.type('re');
  assert.ok(me.box() === input);
  assert.equal(input.value, `${ONE} And more`);
  me.fail('');
});

test('nobody writes: the message about somebody else’s version gets the focus, as before', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' Earlier.');
  await me.key('Escape');
  me.fail('conflict');
  await me.answer();
  assert.equal(doc.activeElement?.id, 'draft-error');
  me.fail('');
});
