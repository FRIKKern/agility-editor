// An app that mounts the editor and is asked about each step (`accept`) says no to Pin frame or to Reset to derived
// layout under Layout. The bar says so, as of a number there, and never of a layout that is pinned or reset
// (docs/TEXT-OWNER.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { frameAt, isPinned } from '../src/model/place.js';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, PIN = 'Pin frame', RESET = 'Reset to derived layout';
const no = (/** @type {string} */ what, size = 'Compact') =>
  new RegExp(`Not applied on “${size}”: ${what}\\. The editor refused the change\\.`);
/** @param {boolean} [free] only the title is placed, so that the app may delete the others */
const section = (free = false) => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  ...['One', 'Two', 'Three'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }))],
layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  ...free && { article: true, compactOrder: 'article' },
  frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    ...!free && { p1: { area: [3, 5, 5, 21] }, p2: { area: [5, 5, 7, 21] }, p3: { area: [7, 5, 9, 21] } } } } } } });

/** An app with Layout open on “One” in Compact.
 * @param {import('node:test').TestContext} t @param {string} [contract] @param {boolean} [pinned]
 * @param {boolean} [free] */
async function page(t, contract = '0.1', pinned = false, free = false) {
  const main = doc.createElement('main');
  doc.body.replaceChildren(main);
  const app = await mountAgilityEditor(main, { section: /** @type {any} */ (section(free)) });
  const editor = /** @type {any} */ (app.editor);
  t.after(app.destroy);
  editor.frame = 'compact';
  await quiet();
  /** @type {((well: boolean) => void)[]} */ const owed = [];
  let rev = 1;
  const slow = () => {
    editor.contract = contract;
    editor.accept = () => new Promise((yes, refuse) => {
      owed.push((well) => well ? yes({ rev: String(++rev), field_revs: {} }) : refuse(new Error('No room')));
    });
  };
  const button = (/** @type {string} */ label) => /** @type {any} */ (
    [...doc.querySelectorAll(`ui-button[aria-label="${label}"]`)].find((each) => !each.closest('[hidden]')));
  const it = { app, editor, owed, slow, button,
    pinned: (frame = 'compact') => isPinned(frameAt(editor.section, frame) ?? /** @type {any} */ ({})),
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async press(/** @type {string} */ label) {
      button(label).querySelector('[data-slot=button]').click();
      await quiet();
    },
    async answer(well = true) {
      assert.ok(owed.length, 'the app was asked');
      owed.shift()?.(well);
      await quiet();
    },
    async number(/** @type {string} */ value) {
      const input = /** @type {any} */ (doc.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));
      input.focus();
      input.value = value;
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
  };
  await it.choose('p1');
  await it.press('Layout');
  if (pinned) await it.press(PIN);
  assert.equal(it.pinned(), pinned);
  slow();
  return it;
}

const BOTH = /** @type {const} */ ([[PIN, false], [RESET, true]]);
for (const contract of ['0.1', '0.2']) for (const [label, pinned] of BOTH) {
  test(`contract ${contract}: a late no to ${label} is said, and not before it comes`, async (t) => {
    const me = await page(t, contract, pinned);
    await me.press(label);
    assert.doesNotMatch(me.shown(), /Not applied/);
    await me.answer(false);
    assert.equal(me.pinned(), pinned, 'as before');
    assert.match(me.shown(), no(label));
  });
}

for (const [label, pinned] of BOTH) {
  test(`${label}: a yes, however late, says nothing of a no`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    await me.choose('p2');
    await me.answer();
    assert.equal(me.pinned(), !pinned);
    assert.doesNotMatch(me.shown(), /Not applied/);
  });

  test(`${label}: a no, and then a yes: the bar stops saying it when it is asked for again`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    await me.answer(false);
    assert.match(me.shown(), no(label), 'the no is said first');
    await me.press(label);
    assert.doesNotMatch(me.shown(), /Not applied/, 'the app has yet to answer');
    await me.answer();
    assert.equal(me.pinned(), !pinned);
    assert.doesNotMatch(me.shown(), /Not applied/);
  });

  test(`${label}: a no at once is said`, async (t) => {
    const me = await page(t, '0.1', pinned);
    me.editor.accept = () => { throw new Error('No room'); };
    await me.press(label);
    assert.equal(me.pinned(), pinned);
    assert.match(me.shown(), no(label));
  });

  test(`${label}: pressed twice before the answer, the app is asked once and a no is said once`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    await me.press(label);
    assert.equal(me.owed.length, 1);
    assert.doesNotMatch(me.shown(), /Not applied/, 'the second press isn’t a no');
    await me.answer(false);
    assert.equal(me.shown().split('Not applied').length, 2, me.shown());
  });

  test(`${label}: another block chosen before the no, it is said all the same, and not of that block`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    await me.choose('p2');
    await me.answer(false);
    assert.match(me.shown(), no(label));
    assert.deepEqual(me.editor.selected, ['p2']);
  });

  test(`${label}: the page is locked before the no: it is said, and nothing is changed`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    me.editor.readOnly = true;
    await quiet();
    await me.answer(false);
    assert.equal(me.pinned(), pinned);
    assert.match(me.shown(), no(label));
  });

  test(`${label}: a page the editor can’t read comes while the app thinks: that is no answer`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    me.editor.section = { type: 'section', id: 7 };
    await quiet();
    assert.equal(me.owed.length, 1);
    assert.doesNotMatch(me.shown(), /Not applied/);
    await me.answer();
    assert.equal(me.pinned(), !pinned, 'the app said yes');
    assert.doesNotMatch(me.shown(), /Not applied/);
  });

  test(`${label}: the app puts in another page before its no: nothing is said on that page`, async (t) => {
    const me = await page(t, '0.1', pinned);
    await me.press(label);
    me.editor.section = section();
    await quiet();
    await me.answer(false);
    assert.doesNotMatch(me.shown(), /Not applied/);
  });
}

test('the block is deleted after the no: what is said of the layout stands, and the next yes is no no', async (t) => {
  const me = await page(t, '0.1', false, true);
  await me.press(PIN);
  await me.answer(false);
  me.editor.deleteBlock();
  await quiet();
  await me.answer();
  assert.equal(me.editor.section.blocks.some((/** @type {any} */ { id }) => id === 'p1'), false);
  assert.match(me.shown(), no(PIN));
});

test('a later step that is refused isn’t said to be Pin frame', async (t) => {
  const me = await page(t);
  await me.press(PIN);
  await me.answer();
  me.editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'New' } }, 'Edited');
  await quiet();
  await me.answer(false);
  assert.equal(me.pinned(), true);
  assert.doesNotMatch(me.shown(), /Not applied/);
});

test('Undo and Redo of a pin: a no to Reset is said until the layout is no longer pinned', async (t) => {
  const me = await page(t);
  await me.press(PIN);
  await me.answer();
  await me.press(RESET);
  await me.answer(false);
  assert.match(me.shown(), no(RESET));
  me.app.undo();
  await quiet();
  assert.match(me.shown(), no(RESET), 'the app has yet to answer');
  await me.answer();
  assert.equal(me.pinned(), false);
  assert.doesNotMatch(me.shown(), /Not applied/, 'it is reset now');
  me.app.redo();
  await quiet();
  await me.answer();
  assert.equal(me.pinned(), true);
  assert.doesNotMatch(me.shown(), /Not applied/, 'nor does it come back');
});

test('a number and Pin frame, one after the other: each no names its own', async (t) => {
  const me = await page(t);
  await me.number('3');
  await me.press('Apply layout');
  await me.press(PIN);
  assert.equal(me.owed.length, 1, 'the app is asked of the number only');
  assert.doesNotMatch(me.shown(), /Not applied/);
  await me.answer(false);
  assert.match(me.shown(), /Not applied on “One”: Column span 3\./);
  assert.doesNotMatch(me.shown(), /Pin frame/, 'the app was never asked');
  await me.press(PIN);
  await me.answer(false);
  assert.match(me.shown(), no(PIN));
});

test('a number the app has yet to answer isn’t refused by a page the editor can’t read', async (t) => {
  const me = await page(t);
  await me.number('3');
  await me.press('Apply layout');
  me.editor.section = { type: 'section', id: 7 };
  await quiet();
  assert.doesNotMatch(me.shown(), /Not applied/);
  await me.answer();
  assert.doesNotMatch(me.shown(), /Not applied/);
});

for (const [sets, value] of /** @type {const} */ ([['rev', '9'], ['fieldRevs', { title: 1 }]]))
for (const what of ['Pin frame', 'a number']) {
  test(`contract 0.2: the app sets ${sets} before it answers ${what}: a later no to something else isn’t about it`,
    async (t) => {
      const me = await page(t, '0.2');
      if (what === 'a number') await me.number('3');
      await me.press(what === 'a number' ? 'Apply layout' : PIN);
      me.editor[sets] = value;
      await quiet();
      me.owed.length = 0;
      me.editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'New' } }, 'Edited');
      await quiet();
      await me.answer(false);
      assert.doesNotMatch(me.shown(), /Not applied/);
    });
}
