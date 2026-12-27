// An app that is asked about each step (`accept`) says no to Reset or to a number under Layout, after a while. The no
// is the end of that Reset: when the app then resets the view itself, a number the author typed stays. And the bar
// stops saying that a number isn't applied once it has gone in (docs/TEXT-OWNER.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { resolvePlaces } from '../src/canvas/grid.js';
import { frameAt, isPinned } from '../src/model/place.js';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, PIN = 'Pin frame', RESET = 'Reset to derived layout', APPLY = 'Apply layout';
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  ...['One', 'Two', 'Three'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }))],
layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] }, p1: { area: [3, 5, 5, 21] },
    p2: { area: [5, 5, 7, 21] }, p3: { area: [7, 5, 9, 21] } } } } } });

/** An app with Layout open on “One” in Compact, which is pinned. From then on each step waits for `answer`.
 * @param {import('node:test').TestContext} t @param {string} [contract] */
async function page(t, contract = '0.1') {
  const main = doc.createElement('main');
  doc.body.replaceChildren(main);
  const app = await mountAgilityEditor(main, { section: /** @type {any} */ (section()) });
  const editor = /** @type {any} */ (app.editor);
  t.after(app.destroy);
  editor.frame = 'compact';
  await quiet();
  /** @type {((well: boolean) => void)[]} */ const owed = [];
  let rev = 1;
  const box = (/** @type {string} */ name) => /** @type {any} */ (
    doc.querySelector(`[data-slot=agility-place-inspector] [name=${name}]`));
  const it = { app, editor, owed, box,
    pinned: () => isPinned(frameAt(editor.section, 'compact') ?? /** @type {any} */ ({})),
    /** Row, column and their spans, as they are in the page. */
    place() {
      const [r0, c0, r1, c1] = resolvePlaces(editor.section, 'compact').p1.area;
      return { row: r0, col: c0, rowSpan: r1 - r0, colSpan: c1 - c0 };
    },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async press(/** @type {string} */ label) {
      const button = /** @type {any} */ ([...doc.querySelectorAll(`ui-button[aria-label="${label}"]`)]
        .find((each) => !each.closest('[hidden]')));
      button.querySelector('[data-slot=button]').click();
      await quiet();
    },
    async answer(well = true) {
      assert.ok(owed.length, 'the app was asked');
      owed.shift()?.(well);
      await quiet();
    },
    async write(/** @type {Record<string, string>} */ numbers) {
      for (const [name, value] of Object.entries(numbers)) {
        box(name).focus();
        box(name).value = value;
        box(name).dispatchEvent(new view.Event('input', { bubbles: true }));
      }
      await quiet();
    },
    /** Types the numbers, presses Apply layout, and the app answers. */
    async put(/** @type {Record<string, string>} */ numbers, well = true) {
      await it.write(numbers);
      await it.press(APPLY);
      await it.answer(well);
    },
    /** The app resets Compact itself, and says yes to it. */
    async appResets() {
      assert.ok(editor.apply({ op: 'pin-frame', section: 's1', frame: 'compact', pin: null }, 'Reset'));
      await quiet();
      await it.answer();
      assert.equal(it.pinned(), false, 'it is reset');
    },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
  };
  await it.choose('p1');
  await it.press('Layout');
  await it.press(PIN);
  assert.equal(it.pinned(), true);
  editor.contract = contract;
  // Another contract counts as another page, and what is typed goes with the old one: the panel hears of it first.
  await it.choose('p2');
  await it.choose('p1');
  editor.accept = () => new Promise((yes, refuse) => {
    owed.push((well) => well ? yes({ rev: String(++rev), field_revs: {} }) : refuse(new Error('No room')));
  });
  return it;
}
const GONE = /The layout of “One” changed, so numbers you hadn’t applied are gone: Column span 3\./;
const refused = (/** @type {string} */ numbers) =>
  new RegExp(`Not applied on “One”: ${numbers}\\. The editor refused the change\\.`);

for (const contract of ['0.1', '0.2']) {
  test(`contract ${contract}: a late no to Reset, and then the app’s own: the number stays`, async (t) => {
    const me = await page(t, contract);
    await me.write({ colSpan: '3' });
    await me.press(RESET);
    await me.answer(false);
    assert.deepEqual([me.pinned(), me.box('colSpan').value], [true, '3']);
    assert.match(me.shown(), /Not applied on “Compact”: Reset to derived layout\./, 'the no is said');
    await me.appResets();
    assert.equal(me.box('colSpan').value, '3');
    assert.doesNotMatch(me.shown(), /gone/);
    await me.press(APPLY);
    await me.answer();
    assert.equal(me.place().colSpan, 3, 'and it can go in');
    me.app.undo();
    await quiet();
    await me.answer();
    assert.equal(me.place().colSpan === 3, false, 'one Undo takes the number back');
    assert.equal(me.pinned(), false, 'and leaves the app’s reset');
    me.app.redo();
    await quiet();
    await me.answer();
    assert.equal(me.place().colSpan, 3);
    assert.doesNotMatch(me.shown(), /gone|Not applied/);
  });

  test(`contract ${contract}: a late yes to Reset takes the number, and names it`, async (t) => {
    const me = await page(t, contract);
    await me.write({ colSpan: '3' });
    await me.press(RESET);
    assert.equal(me.box('colSpan').value, '3', 'not before the answer');
    await me.answer();
    assert.equal(me.pinned(), false);
    assert.notEqual(me.box('colSpan').value, '3');
    assert.match(me.shown(), GONE);
  });
}

test('a no, and Reset pressed again: the yes takes the number', async (t) => {
  const me = await page(t);
  await me.write({ colSpan: '3' });
  await me.press(RESET);
  await me.answer(false);
  await me.press(RESET);
  await me.answer();
  assert.notEqual(me.box('colSpan').value, '3');
  assert.match(me.shown(), GONE);
});

test('Reset pressed twice before the yes: it is the author’s all the same', async (t) => {
  const me = await page(t);
  await me.write({ colSpan: '3' });
  await me.press(RESET);
  await me.press(RESET);
  assert.equal(me.owed.length, 1);
  await me.answer();
  assert.equal(me.pinned(), false);
  assert.notEqual(me.box('colSpan').value, '3');
  assert.match(me.shown(), GONE);
});

test('contract 0.2: the host sets `rev` while Reset waits, and then resets the view: the number stays', async (t) => {
  const me = await page(t, '0.2');
  await me.write({ colSpan: '3' });
  await me.press(RESET);
  me.editor.rev = '9';
  await quiet();
  me.owed.length = 0;
  await me.appResets();
  assert.equal(me.box('colSpan').value, '3');
  assert.doesNotMatch(me.shown(), /gone/);
});

test('another page comes while Reset waits, and the app resets that: the number typed there stays', async (t) => {
  const me = await page(t), pinned = me.editor.section;
  await me.press(RESET);
  me.editor.section = pinned;
  await quiet();
  me.owed.length = 0;
  await me.choose('p1');
  await me.write({ colSpan: '3' });
  await me.appResets();
  assert.equal(me.box('colSpan').value, '3');
  assert.doesNotMatch(me.shown(), /gone/);
});

for (const contract of ['0.1', '0.2']) {
  test(`contract ${contract}: a refused number goes in with another: the bar stops saying it`, async (t) => {
    const me = await page(t, contract);
    await me.put({ colSpan: '3' }, false);
    assert.match(me.shown(), refused('Column span 3'));
    await me.put({ rowSpan: '4', colSpan: '3' });
    assert.deepEqual([me.place().rowSpan, me.place().colSpan], [4, 3]);
    assert.doesNotMatch(me.shown(), /Not applied/);
    for (const [step, colSpan] of /** @type {const} */ ([['undo', false], ['redo', true]])) {
      me.app[step]();
      await quiet();
      await me.answer();
      assert.equal(me.place().colSpan === 3, colSpan);
      assert.doesNotMatch(me.shown(), /Not applied/, `nor after ${step}`);
    }
  });
}

test('the row it was given closes up to another: it went in all the same, and the bar stops saying it', async (t) => {
  const me = await page(t);
  await me.put({ row: '30' }, false);
  assert.match(me.shown(), refused('Row 30'));
  await me.put({ row: '30', colSpan: '3' });
  assert.notEqual(me.place().row, 30, 'the empty rows are closed');
  assert.equal(me.place().colSpan, 3);
  assert.doesNotMatch(me.shown(), /Not applied/);
});

test('two are refused, and one goes in: the bar names the other', async (t) => {
  const me = await page(t);
  await me.put({ rowSpan: '4', colSpan: '3' }, false);
  assert.match(me.shown(), refused('Row span 4, Column span 3'));
  await me.put({ colSpan: '3' });
  assert.equal(me.place().colSpan, 3);
  assert.match(me.shown(), refused('Row span 4'));
});

test('refused, and refused again with another: both are named, once', async (t) => {
  const me = await page(t);
  await me.put({ colSpan: '3' }, false);
  await me.put({ rowSpan: '4', colSpan: '3' }, false);
  assert.match(me.shown(), refused('Row span 4, Column span 3'));
  assert.equal(me.shown().split('Not applied').length, 2, me.shown());
});

test('another number, or the same for another block, goes in: the refused one is still said', async (t) => {
  const me = await page(t);
  await me.put({ colSpan: '3' }, false);
  await me.put({ colSpan: '4' });
  assert.match(me.shown(), refused('Column span 3'));
  await me.choose('p2');
  await me.put({ colSpan: '3' });
  assert.match(me.shown(), refused('Column span 3'));
});

test('the same number goes in for the other view, beside another: the refused one is still said', async (t) => {
  const me = await page(t);
  await me.put({ colSpan: '3' }, false);
  me.editor.frame = 'wide';
  await quiet();
  await me.put({ rowSpan: '4', colSpan: '3' });
  const [r0, c0, r1, c1] = resolvePlaces(me.editor.section, 'wide').p1.area;
  assert.deepEqual([r1 - r0, c1 - c0], [4, 3]);
  assert.match(me.shown(), refused('Column span 3'));
});

test('the same number goes in alone for the other view: the refused one is still said', async (t) => {
  const me = await page(t);
  await me.put({ colSpan: '3' }, false);
  me.editor.frame = 'wide';
  await quiet();
  await me.put({ colSpan: '3' });
  const [, c0, , c1] = resolvePlaces(me.editor.section, 'wide').p1.area;
  assert.equal(c1 - c0, 3);
  assert.match(me.shown(), refused('Column span 3'));
});

for (const [what, value] of /** @type {const} */ ([['rev', '9'], ['fieldRevs', { title: 1 }],
  ['docId', 'd1']])) {
  test(`contract 0.2: a refused number is asked for beside another, and ${what} drops that: it is still said`,
    async (t) => {
      const me = await page(t, '0.2');
      await me.put({ colSpan: '3' }, false);
      await me.write({ rowSpan: '4', colSpan: '3' });
      await me.press(APPLY);
      assert.match(me.shown(), refused('Column span 3'), 'the app has yet to answer');
      if (what === 'docId') me.editor.setAttribute('doc-id', value);
      else me.editor[what] = value;
      await quiet();
      await me.answer();
      assert.notEqual(me.place().colSpan, 3, 'a yes comes too late');
      assert.match(me.shown(), refused('Column span 3'));
      assert.ok(me.editor.apply({ op: 'place', section: 's1', frame: 'compact', id: 'p1',
        area: [9, 1, 10, 3] }, 'Moved'));
      await quiet();
      await me.answer();
      assert.match(me.shown(), refused('Column span 3'), 'nor does another step count as its yes');
    });
}

/** How Reset is refused at once when it is pressed again. */
for (const how of ['the app says no at once', 'the app’s own step waits']) {
  test(`contract 0.2: fieldRevs drops Reset, and ${how} as it is pressed again: the app’s own leaves the number`,
    async (t) => {
      const me = await page(t, '0.2'), slow = me.editor.accept;
      await me.write({ colSpan: '3' });
      await me.press(RESET);
      me.editor.fieldRevs = { title: 1 };
      await quiet();
      me.owed.length = 0;
      if (how === 'the app says no at once') {
        me.editor.accept = () => { throw new Error('No room'); };
        await me.press(RESET);
        me.editor.accept = slow;
        await me.appResets();
      } else {
        assert.ok(me.editor.apply({ op: 'pin-frame', section: 's1', frame: 'compact', pin: null }, 'Reset'));
        await me.press(RESET);
        assert.equal(me.owed.length, 1);
        await me.answer();
      }
      assert.equal(me.pinned(), false);
      assert.equal(me.box('colSpan').value, '3');
      assert.doesNotMatch(me.shown(), /gone/);
    });
}

test('a refused number that comes in the page in another way: the bar stops saying it', async (t) => {
  const me = await page(t);
  await me.put({ colSpan: '3' }, false);
  assert.match(me.shown(), refused('Column span 3'));
  const { row, col, rowSpan } = me.place();
  assert.ok(me.editor.apply({ op: 'place', section: 's1', frame: 'compact', id: 'p1',
    area: [row, col, row + rowSpan, col + 3] }, 'Resized'));
  await quiet();
  assert.match(me.shown(), refused('Column span 3'), 'the app has yet to answer');
  await me.answer();
  assert.equal(me.place().colSpan, 3);
  assert.doesNotMatch(me.shown(), /Not applied/);
});

test('a number refused at once as the block is left, and then typed again: the bar stops saying it', async (t) => {
  const me = await page(t), slow = me.editor.accept;
  await me.write({ colSpan: '3' });
  me.editor.accept = () => { throw new Error('No room'); };
  await me.choose('p2');
  assert.match(me.shown(), refused('Column span 3'));
  me.editor.accept = slow;
  await me.choose('p1');
  await me.put({ colSpan: '3' });
  assert.equal(me.place().colSpan, 3);
  assert.doesNotMatch(me.shown(), /Not applied/);
});

/** What can come while the app has a number to answer, and leaves it waiting.
 * @type {[string, (me: Awaited<ReturnType<typeof page>>) => void][]} */
const WAITS = [
  ['nothing comes', () => {}],
  ['the author goes to the other view', (me) => { me.editor.frame = 'wide'; }],
  ['the page is locked', (me) => { me.editor.readOnly = true; }],
  ['the app hands over a page the editor can’t read', (me) => { me.editor.section = { type: 'section', id: 7 }; }],
];
for (const contract of ['0.1', '0.2']) for (const [what, comes] of WAITS) {
  test(`contract ${contract}: ${what} while a number waits: nothing is said, and then the answer counts`, async (t) => {
    for (const well of [true, false]) {
      const me = await page(t, contract);
      await me.write({ colSpan: '3' });
      await me.choose('p2');
      comes(me);
      await quiet();
      assert.doesNotMatch(me.shown(), /Not applied|gone/);
      await me.answer(well);
      assert.equal(me.place().colSpan === 3, well);
      if (well) assert.doesNotMatch(me.shown(), /Not applied|gone/);
      else assert.match(me.shown(), refused('Column span 3'));
    }
  });
}

// What is left in row 79 of docs/FAULTS.md: the number goes, and the bar should name it. It says nothing false.
for (const [contract, what, value] of /** @type {const} */ ([['0.2', 'rev', '9'], ['0.2', 'fieldRevs', { title: 1 }],
  ['0.1', 'docId', 'd1'], ['0.2', 'docId', 'd1'], ['0.1', 'contract', '0.2'], ['0.2', 'contract', '0.1']])) {
  test(`contract ${contract}: the host sets ${what} while a number waits: it is dropped, without a word`, async (t) => {
    const me = await page(t, contract);
    await me.write({ colSpan: '3' });
    await me.choose('p2');
    if (what === 'docId') me.editor.setAttribute('doc-id', value);
    else me.editor[what] = value;
    await quiet();
    await me.answer();
    assert.notEqual(me.place().colSpan, 3, 'a yes comes too late');
    assert.equal(me.shown(), '');
  });
}
