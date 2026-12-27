// Words in the panel beside the canvas (docs/TEXT-OWNER.md, rules 2, 3 and 6): Undo never writes over them, what is
// kept for a block that Undo changed goes with a sentence, and somebody else's version doesn't take the caret.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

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
  assert.match(me.shown(),
    /^Undo waits\. Your edit to Link target on “Lamp notes two” isn’t applied\. Use .* empty the field and press Escape\.$/);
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

test('Undo waits for words and numbers in the panel also while a save is on its way', async (t) => {
  const me = await page(t);
  const saving = () => [me.waiting(), me.editor.getAttribute('draft-saving')];
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.leave();
  assert.deepEqual(saving(), [1, 'save']);
  await me.write('anchor', 'opening hours');
  await me.press('Undo');
  assert.equal(me.heading(), `${TITLE} two`);
  assert.equal(me.field('anchor').value, 'opening hours');
  assert.match(me.shown(), /^Undo waits/);
  await me.write('anchor', '');
  await me.press('Layout');
  await me.write('row', '0');
  assert.deepEqual(saving(), [1, 'save'], 'it still has no answer');
  await me.press('Undo');
  assert.equal(me.heading(), `${TITLE} two`);
  assert.equal(me.field('row').value, '0');
  assert.match(me.shown(), /^Undo waits/);
  await me.settle();
});

/** The author has had time to read what is said. @param {import('node:test').TestContext} t */
const reads = (t) => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: now + 9000 });
};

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
  assert.equal(me.shown(), 'Undo changed “Lamp notes two”, so words you hadn’t applied there are gone: opening hours');
  await me.choose('p2');
  assert.match(me.shown(), /gone/, 'a quick choice doesn’t take it away');
  reads(t);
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
  assert.equal(me.shown(), 'Undo changed “Lamp notes two”, so your edit that wasn’t applied there is gone.');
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
      '“Lamp notes” was deleted, so words you hadn’t applied there are gone: opening hours');
    await me.press('Undo');
    assert.equal(me.heading(), TITLE);
    assert.equal(me.field('anchor').value, 'opening hours', 'the block comes back, and the words with it');
    assert.doesNotMatch(me.shown(), /gone/);
    assert.ok(me.warns());
    await me.settle();
    // Nothing is said of a block that had nothing left to apply.
    await me.choose('p1');
    await me.key('Delete');
    assert.match(me.shown(), /^Deleted /);
    await me.settle();
  }
});

/** What a screen reader is given while `run` runs. @param {any} me @param {() => Promise<unknown>} run */
async function heard({ editor }, run) {
  /** @type {string[]} */ const all = [], aloud = editor.querySelector('[data-slot=agility-said-aloud]');
  const hears = new view.MutationObserver((changes) => { for (const { addedNodes } of changes)
    for (const node of addedNodes) all.push(node.textContent ?? ''); });
  hears.observe(aloud, { childList: true });
  await run();
  await new Promise((done) => { setTimeout(done, 80); });
  hears.disconnect();
  return all;
}

test('which words are gone stands through more Undos and a letter, until a block is chosen', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' More.');
  await me.key('Escape');
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.write('anchor', 'opening hours');
  await me.leave();
  await me.choose('p1');
  const GONE = /words you hadn’t applied there are gone: opening hours$/;
  await me.key('z', { metaKey: true });
  assert.match(me.shown(), GONE);
  reads(t); // from here on it is an answer like the others
  const all = await heard(me, () => me.key('z', { metaKey: true }));
  assert.equal(me.editor.section.blocks[2].text, 'A drawer holds string.');
  assert.match(me.shown(), GONE, 'after the second Undo');
  assert.ok(all.some((words) => GONE.test(words)), 'and it is read out again');
  await me.key('z', { metaKey: true, shiftKey: true });
  assert.match(me.shown(), GONE, 'after Redo');
  await me.write('text', 'A drawer');
  assert.match(me.shown(), GONE, 'after a letter in the panel');
  await me.leave();
  await me.choose('h1');
  assert.doesNotMatch(me.shown(), /gone/);
  await me.press('Undo');
  assert.doesNotMatch(me.shown(), /gone/, 'and then it is over');
  await me.settle();
});

test('words that went come back when Redo makes the block again what it was', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.write('anchor', 'opening hours');
  await me.leave();
  await me.choose('p2');
  for (let i = 0; i < 2; i++) {
    await me.key('z', { metaKey: true });
    assert.equal(me.heading(), TITLE);
    assert.equal(me.field('anchor').value, '');
    assert.match(me.shown(), /are gone: opening hours$/);
    await me.key('z', { metaKey: true, shiftKey: true });
    assert.equal(me.heading(), `${TITLE} two`);
    assert.equal(me.field('anchor').value, 'opening hours', 'at once');
    assert.doesNotMatch(me.shown(), /gone/);
    await me.choose('p2');
  }
  await me.settle();
  assert.ok(me.warns(), 'leaving asks again');
  await me.choose('h1');
  assert.equal(me.field('anchor').value, 'opening hours');
  // Emptied, the field holds nothing any more, and then nothing waits for it.
  await me.press('Undo');
  assert.match(me.shown(), /^Undo waits/);
  await me.write('anchor', '');
  await me.key('Escape');
  assert.equal(me.field('anchor').value, '');
  assert.doesNotMatch(me.shown(), /waits/);
  await me.press('Undo');
  assert.equal(me.heading(), TITLE);
  await me.settle();
});

test('why Undo waits is read out once, also by key, and nothing waits on a locked page', async (t) => {
  const me = await page(t);
  await me.choose('h1');
  await me.write('heading', `${TITLE} two`);
  await me.write('anchor', 'opening hours');
  await me.leave();
  me.editor.querySelector('[data-block-id=h1]').focus();
  const all = await heard(me, () => me.key('z', { metaKey: true }));
  assert.equal(me.heading(), `${TITLE} two`);
  assert.equal(all.filter((words) => /^Undo waits/.test(words)).length, 1, all.join(' | '));
  // In a browser each listener's words are read out on their own, so nobody else may try the same key.
  const { undo } = me.editor;
  let tried = 0;
  me.editor.undo = () => { tried++; return undo.call(me.editor); };
  await me.key('z', { metaKey: true });
  delete me.editor.undo;
  assert.equal(tried, 0);
  await me.settle();
  await me.write('anchor', 'opening hours now');
  await me.leave();
  me.editor.readOnly = true;
  await quiet();
  me.undo();
  await quiet();
  assert.doesNotMatch(me.shown(), /waits/);
  assert.equal(me.heading(), `${TITLE} two`);
  assert.equal(me.field('anchor').value, 'opening hours now');
  me.editor.readOnly = false;
  await quiet();
});

test('of many words the first are named, and the number of the rest', async (t) => {
  const items = Array.from({ length: 30 }, (_, i) => `Item ${i}`);
  const me = await page(t, (blocks) => { blocks[1] = { id: 'p1', type: 'list', ordered: true, start: 1, items }; });
  await me.choose('p1');
  await me.write('list-start', '4');
  await me.leave();
  await me.write('list-start', '');
  for (const [i, input] of doc.querySelectorAll('[data-slot=agility-block-inspector] [name=list-item]').entries()) {
    /** @type {HTMLInputElement} */ (input).value = `New ${i}`;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  await me.leave();
  await me.choose('p2');
  await me.key('z', { metaKey: true });
  assert.match(me.shown(), /are gone: New 0; New 1; New 2; and 27 more$/);
  await me.settle();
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

/** Where the paragraph is, and how wide. @param {any} editor @param {string} [id] */
const span = (editor, id = 'p1') => {
  const [, from, , to] = editor.section.layout.frames.wide.places[id].area;
  return to - from;
};

test('Layout numbers that are typed go in the page when another block is chosen, as one step', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  assert.equal(span(me.editor), 16);
  await me.choose('p2');
  assert.equal(span(me.editor), 10);
  assert.equal(span(me.editor, 'p2'), 16, 'and only there');
  assert.equal(me.field('colSpan').value, '16');
  assert.doesNotMatch(me.shown(), /applied|gone/, 'nothing is wrong');
  me.undo();
  await quiet();
  assert.equal(span(me.editor), 16);
  await me.settle();
});

test('Layout numbers wait until a press on the canvas is over, so that the pressed block stays under it', async (t) => {
  const me = await page(t), canvas = me.editor.querySelector('[data-slot=agility-canvas]');
  const press = (/** @type {string} */ type) => canvas.dispatchEvent(new view.Event(type, { bubbles: true }));
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  const pressed = me.editor.querySelector('[data-block-id=p2]');
  press('pointerdown');
  await me.choose('p2');
  assert.equal(span(me.editor), 16);
  assert.ok(pressed.isConnected, 'the canvas is not drawn again');
  press('pointerup');
  await new Promise((done) => { setTimeout(done, 5); });
  await quiet();
  assert.equal(span(me.editor), 10);
  assert.deepEqual(me.editor.selected, ['p2']);
  assert.equal(doc.querySelector('[data-slot=agility-place-said]').textContent, '');
  await me.settle();
});

test('words in a field go in when a press on the canvas is over, and before the pressed text opens', async (t) => {
  for (const to of ['p2', 'h1']) {
    const me = await page(t), canvas = me.editor.querySelector('[data-slot=agility-canvas]');
    const press = (/** @type {string} */ type) => canvas.dispatchEvent(new view.Event(type, { bubbles: true }));
    await me.choose('h1');
    await me.write('heading', `${TITLE} two`);
    const pressed = me.editor.querySelector(`[data-block-id=${to}]`);
    press('pointerdown');
    me.editor.focusBlock(to);
    await me.leave();
    assert.equal(me.heading(), TITLE);
    assert.ok(pressed.isConnected, 'the canvas is not drawn again');
    press('pointerup');
    await new Promise((done) => { setTimeout(done, 5); });
    await quiet();
    assert.equal(me.heading(), `${TITLE} two`);
    assert.equal(me.field(to === 'p2' ? 'text' : 'heading').value, to === 'p2' ? 'A drawer holds string.'
      : `${TITLE} two`, 'the panel shows the pressed block');
    await me.settle();
  }
});

test('Layout numbers under a press never go into a page that takes the old one’s place', async (t) => {
  const me = await page(t), canvas = me.editor.querySelector('[data-slot=agility-canvas]');
  const press = (/** @type {string} */ type) => canvas.dispatchEvent(new view.Event(type, { bubbles: true }));
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  press('pointerdown');
  await me.choose('p2');
  me.editor.section = section();
  press('pointerup');
  await new Promise((done) => { setTimeout(done, 5); });
  await quiet();
  assert.equal(span(me.editor), 16);
  await me.settle();
  assert.equal(span(me.editor), 16);
});

test('in an app Layout numbers never go into a page that is opened again', async (t) => {
  const me = await WAYS['an app'](t), { editor } = me;
  const [first] = editor.section.blocks.map((/** @type {any} */ block) => block.id);
  const box = () => /** @type {any} */ (doc.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));
  editor.focusBlock(first);
  await quiet();
  const was = box().value, before = JSON.stringify(editor.section.layout);
  box().value = String(Number(was) - 1);
  box().dispatchEvent(new view.Event('input', { bubbles: true }));
  await me.renew();
  editor.focusBlock(first);
  await quiet();
  assert.equal(JSON.stringify(editor.section.layout), before);
  assert.equal(box().value, was);
  assert.equal(me.waiting(), 0, 'and nothing is saved');
});

test('Layout numbers that can’t be applied are named, and Undo waits for them', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  await me.press('Apply layout');
  await me.write('row', '0');
  await me.press('Undo');
  assert.equal(span(me.editor), 10, 'nothing is undone');
  assert.equal(me.field('row').value, '0');
  assert.match(me.shown(), /^Undo waits\. Your edit to Row on “.+” isn’t applied\. Enter a whole row number/);
  await me.choose('p2');
  assert.match(me.shown(), /^Not applied on “.+”: Row 0\. Enter a whole row number/);
  reads(t);
  await me.choose('p1');
  assert.doesNotMatch(me.shown(), /applied/);
  assert.equal(span(me.editor), 10);
  await me.write('colSpan', '8');
  await me.press('Undo');
  assert.equal(span(me.editor), 10, 'the number was applied as one step, and that step is taken back');
  await me.press('Redo');
  assert.equal(span(me.editor), 8);
  await me.settle();
});

test('Layout numbers stay when the block gets another place, and are named when it is deleted', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p1', area: [3, 5, 5, 17] }, 'Resized');
  await quiet();
  assert.equal(me.field('colSpan').value, '10');
  assert.doesNotMatch(me.shown(), /numbers/);
  await me.write('row', '');
  await me.write('colSpan', '9');
  await me.press('Delete block');
  assert.match(me.shown(), /^“The lamp.*” was deleted, so numbers .* are gone: Row empty, Column span 9\.$/);
  await me.settle();
});

test('Layout numbers never go into a page that takes the old one’s place', async (t) => {
  const me = await page(t);
  await me.open('p2');
  await me.type(' Earlier.');
  await me.key('Escape');
  me.fail('conflict');
  await me.answer();
  await me.choose('p1');
  await me.press('Layout');
  await me.write('colSpan', '10');
  me.fail('');
  await me.renew();
  await me.choose('p1');
  assert.equal(span(me.editor), 16);
  assert.equal(me.field('colSpan').value, '16');
  await me.settle();
  assert.equal(me.stored().layout.frames.wide.places.p1.area[3], 21);
});

test('in an app the same holds for Layout numbers', async (t) => {
  const me = await WAYS['an app'](t), { editor } = me;
  const [first, other] = editor.section.blocks.map((/** @type {any} */ block) => block.id);
  const box = () => /** @type {any} */ (doc.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));
  const write = async (/** @type {string} */ value) => {
    box().focus();
    box().value = value;
    box().dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const choose = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); };
  await choose(first);
  const was = Number(box().value);
  await write(String(was - 1));
  await choose(other);
  await choose(first);
  assert.equal(Number(box().value), was - 1);
  await write('0');
  me.undo();
  await quiet();
  assert.equal(box().value, '0');
  assert.match(editor.textContent, /Undo waits\. /);
  await write(String(was - 1));
  me.undo();
  await quiet();
  assert.equal(Number(box().value), was);
  await me.settle();
});
