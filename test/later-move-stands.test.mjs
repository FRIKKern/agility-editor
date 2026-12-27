// A number is typed under Layout and not applied, and then the author moves or resizes the same block by hand or by
// key, or resets the view. What they did last stands: the number goes and is named, and never goes in over it, with the
// panel under the page and beside it (docs/TEXT-OWNER.md). An app's step isn't the author's, and leaves the number.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { resolvePlaces } from '../src/canvas/grid.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { applyOps } from '../src/ops/place.js';
import { panelPage } from '../test-support/panel-page.mjs';

const PX = 40, COLS = { wide: 24, compact: 8 };
const section = () => {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
    ...['One', 'Two', 'Three'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }))];
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(
      blocks.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 15] }])) } } } };
};

/** The author with Layout open on “Two”.
 * @param {import('node:test').TestContext} t @param {string} where the panel is
 * @param {'wide' | 'compact'} [frame] @param {(app: any) => void} [app] what the page's host does first */
async function page(t, where, frame = 'wide', app = () => {}) {
  const i = panelPage(t), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  // The panel beside the page is told by the grid it stands in (index.html, from 1660 px).
  if (where === 'beside') /** @type {HTMLElement} */ (doc.querySelector('main')).style.display = 'grid';
  Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 5000, configurable: true });
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), read = win.getComputedStyle;
  let held = 0;
  // jsdom reads no style of a ::before, and prints that each time: the element's own here (held-saves.mjs).
  win.getComputedStyle = (/** @type {any} */ node) => node !== canvas ? read.call(win, node) : {
    gridTemplateColumns: '30px '.repeat(COLS[frame]), gridTemplateRows: '30px '.repeat(40), columnGap: '10px',
    rowGap: '10px' };
  t.after(() => { win.getComputedStyle = read; });
  Object.assign(canvas, { setPointerCapture(/** @type {number} */ id) { held = id; },
    hasPointerCapture: (/** @type {number} */ id) => held === id, releasePointerCapture() { held = 0; } });
  editor.section = section();
  editor.frame = frame;
  app(editor);
  editor.focusBlock('p2');
  await pause(5);
  i.press('Layout');
  await pause(5);
  assert.equal(doc.querySelector('.inspector')?.hasAttribute('data-line'), where === 'under');
  i.steps.length = 0;
  const node = (/** @type {string} */ id) => editor.querySelector(`[data-block-id=${id}]`);
  const it = { ...i, editor, node,
    area: (id = 'p2', at = frame) => resolvePlaces(editor.section, at)[id].area.join(),
    async write(/** @type {string} */ name, /** @type {string} */ value) { i.type(name, value); await pause(5); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await pause(20); },
    async press(/** @type {string} */ label) { i.press(label); await pause(5); },
    /** Drags “Two”, or its right-hand handle, by columns and rows. */
    async drag(/** @type {number} */ cols, /** @type {number} */ rows, edge = false) {
      /** @type {HTMLElement | null} */ (doc.activeElement)?.blur();
      const box = (/** @type {number[]} */ [r0, c0, r1, c1]) => /** @type {any} */ ({ left: (c0 - 1) * PX,
        top: (r0 - 1) * PX, right: (c1 - 1) * PX - 10, bottom: (r1 - 1) * PX - 10, width: (c1 - c0) * PX - 10,
        height: (r1 - r0) * PX - 10 });
      canvas.getBoundingClientRect = () => box([1, 1, 41, COLS[frame] + 1]);
      for (const [id, { area }] of Object.entries(resolvePlaces(editor.section, frame)))
        node(id).getBoundingClientRect = () => box(area);
      const send = (/** @type {string} */ type, /** @type {Element} */ at, x = 0, y = 0) => at.dispatchEvent(
        Object.assign(new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, detail: 1, clientX: 400 + x, clientY: 200 + y }),
        { pointerType: 'mouse', pointerId: 1, isPrimary: true }));
      send('pointerdown', edge ? node('p2').querySelector('[data-resize=e]') : node('p2'));
      send('pointermove', canvas, cols * PX / 2, rows * PX / 2);
      send('pointermove', canvas, cols * PX, rows * PX);
      send('pointerup', canvas, cols * PX, rows * PX);
      await pause(40);
    },
    async alt(/** @type {string} */ key) {
      node('p2').focus();
      for (const [type, name] of [['keydown', key], ['keyup', 'Alt']]) doc.activeElement?.dispatchEvent(
        new win.KeyboardEvent(type, { key: name, altKey: type === 'keydown', bubbles: true, cancelable: true }));
      await pause(20);
    },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
  };
  return it;
}

/** What the author does with the block after the number is typed. @type {[string, string, string, string,
 *   (me: Awaited<ReturnType<typeof page>>) => Promise<void>][]} */
const ACTS = [
  ['a drag', 'row', '30', 'Row 30', (me) => me.drag(0, 6)],
  ['a pull of the right-hand handle', 'colSpan', '4', 'Column span 4', (me) => me.drag(4, 0, true)],
  ['Alt and an arrow', 'row', '30', 'Row 30', (me) => me.alt('ArrowRight')],
];
for (const where of ['under', 'beside']) for (const [what, name, value, said, act] of ACTS) {
  test(`${what} stands over ${said}, with the panel ${where} the page`, async (t) => {
    const me = await page(t, where), was = me.area();
    await me.write(name, value);
    await act(me);
    const now = me.area();
    assert.notEqual(now, was, 'it is in the page');
    assert.equal(me.steps.length, 1, 'one step, and it is the author’s last');
    const [top, left, end, right] = now.split(',').map(Number), at = { row: top, colSpan: right - left };
    assert.notEqual(Object(at)[name], Number(value));
    assert.equal(Number(me.box('rowSpan').value), end - top);
    assert.equal(Number(me.box(name).value), Object(at)[name], 'the field shows it');
    assert.match(me.shown(),
      new RegExp(`The layout of “Two” changed, so numbers you hadn’t applied are gone: ${said}\\.`));
    await me.choose('p3');
    assert.deepEqual([me.area(), me.steps.length], [now, 1], 'also when another block is chosen');
    assert.doesNotMatch(me.shown(), /You replaced a change/);
    me.editor.undo();
    await pause(5);
    assert.equal(me.area(), was, 'one Undo brings the old place back');
  });
}

for (const where of ['under', 'beside']) {
  test(`Reset stands over Row 30, with the panel ${where} the page`, async (t) => {
    const me = await page(t, where, 'compact');
    await me.press('Pin frame');
    await me.write('row', '30');
    const pinned = me.area();
    await me.press('Reset to derived layout');
    const now = me.area();
    assert.equal(me.editor.section.layout.frames.compact?.places, undefined);
    assert.notEqual(me.box('row').value, '30');
    assert.match(me.shown(), /The layout of “Two” changed, so numbers you hadn’t applied are gone: Row 30\./);
    await me.choose('p3');
    assert.equal(me.editor.section.layout.frames.compact?.places, undefined, 'Compact isn’t pinned again');
    assert.equal(me.area(), now);
    me.editor.undo();
    await pause(5);
    assert.ok(me.editor.section.layout.frames.compact?.places, 'one Undo brings the pin back');
    assert.equal(me.area(), pinned);
  });

  test(`an app’s step leaves Row 30, and one Undo brings its place back, panel ${where} the page`, async (t) => {
    const me = await page(t, where);
    await me.write('row', '30');
    me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p2', area: [11, 5, 13, 15] }, 'Moved');
    await pause(5);
    assert.deepEqual([me.box('row').value, me.area()], ['30', '11,5,13,15']);
    assert.doesNotMatch(me.shown(), /gone|replaced/);
    await me.choose('p3');
    assert.notEqual(me.area(), '11,5,13,15');
    assert.match(me.shown(), /You replaced a change\. Undo brings it back\./);
    me.editor.undo();
    await pause(5);
    assert.equal(me.area(), '11,5,13,15');
  });
}

test('an app that resets the view itself leaves Row 30', async (t) => {
  const me = await page(t, 'beside', 'compact');
  await me.press('Pin frame');
  await me.write('row', '30');
  assert.ok(me.editor.apply({ op: 'pin-frame', section: 's1', frame: 'compact', pin: null }, 'Reset'));
  await pause(5);
  assert.equal(me.editor.section.layout.frames.compact?.places, undefined);
  assert.equal(me.box('row').value, '30');
});

test('in an app that answers later, the drag stands after a yes, and Row 30 stays after a no', async (t) => {
  for (const yes of [true, false]) {
    /** @type {any} */ let answer;
    const me = await page(t, 'under', 'wide', (editor) => {
      editor.accept = () => new Promise((done, refuse) => {
        answer = () => yes ? done({ rev: '7' }) : refuse(new Error('No room'));
      });
    });
    const was = me.area();
    await me.write('row', '30');
    await me.drag(0, 6);
    assert.deepEqual([me.area(), me.box('row').value], [was, '30'], 'nothing is in the page yet');
    answer();
    await pause(20);
    assert.equal(me.area() === was, !yes);
    assert.equal(me.box('row').value === '30', !yes);
    if (yes) assert.match(me.shown(), /gone: Row 30\./);
    else assert.doesNotMatch(me.shown(), /gone: Row 30/);
  }
});

for (const yes of [true, false]) {
  test(`in an app that answers later, Row 30 has replaced a change only after ${yes ? 'its yes' : 'a yes, not a no'}`,
    async (t) => {
      const me = await page(t, 'beside'), theirs = '11,5,13,15';
      const moves = async (/** @type {number[]} */ area) => {
        assert.ok(me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p2', area }, 'Moved'));
        await pause(5);
      };
      /** @type {any} */ let answer;
      await me.write('row', '30');
      await moves([11, 5, 13, 15]);
      me.editor.accept = () => new Promise((done, refuse) => {
        answer = () => yes ? done({ rev: '7' }) : refuse(new Error('No room'));
      });
      await me.choose('p3');
      assert.ok(answer, 'the app is asked');
      assert.equal(me.area(), theirs);
      assert.doesNotMatch(me.shown(), /replaced/, 'nothing is in the page yet');
      answer();
      await pause(20);
      assert.equal(me.area() === theirs, !yes);
      if (yes) return assert.match(me.shown(), /You replaced a change\. Undo brings it back\./);
      assert.doesNotMatch(me.shown(), /replaced/);
      me.editor.accept = null;
      await moves([13, 5, 15, 15]);
      assert.doesNotMatch(me.shown(), /replaced/, 'nor of a later step');
    });
}

for (const how of ['another block is chosen', 'Apply layout is pressed']) {
  test(`in an app that says no late, Row 30 is named when ${how}`, async (t) => {
    const me = await page(t, 'beside'), theirs = '11,5,13,15';
    /** @type {any} */ let refuse;
    await me.write('row', '30');
    assert.ok(me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p2', area: [11, 5, 13, 15] }, 'Moved'));
    await pause(5);
    assert.equal(me.box('row').value, '30');
    me.editor.accept = () => new Promise((_, no) => { refuse = () => no(new Error('No room')); });
    const apply = how.startsWith('Apply');
    if (apply) await me.press('Apply layout'); else await me.choose('p3');
    assert.ok(refuse, 'the app is asked');
    assert.doesNotMatch(me.shown(), /Not applied/, 'it may still go in');
    refuse();
    await pause(20);
    assert.equal(me.area(), theirs);
    assert.notEqual(me.box('row').value, '30');
    assert.match(me.shown(), /Not applied on “Two”: Row 30\. The editor refused the change\./);
    assert.doesNotMatch(me.shown(), /replaced/);
    if (!apply) return;
    me.editor.accept = null;
    await me.write('row', '30');
    await me.press('Apply layout');
    assert.notEqual(me.area(), theirs);
    assert.doesNotMatch(me.shown(), /Not applied/, 'it went in when it was asked for again');
  });
}

test('in an app that answers later, a step that is refused meanwhile leaves the sentence for Row 30', async (t) => {
  const me = await page(t, 'beside');
  await me.write('row', '30');
  me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'p2', area: [11, 5, 13, 15] }, 'Moved');
  await pause(5);
  /** @type {(() => void)[]} */ const answers = [];
  me.editor.accept = () => new Promise((done) => { answers.push(() => done({ rev: '7' })); });
  await me.choose('p3');
  const was = me.area('p3');
  await me.write('row', '20');
  await me.press('Apply layout');
  assert.deepEqual([answers.length, me.area('p3')], [1, was], 'the editor takes no other step yet');
  answers[0]();
  await pause(20);
  assert.notEqual(me.area(), '11,5,13,15');
  assert.match(me.shown(), /You replaced a change\. Undo brings it back\./);
});

test('a drag that leaves the block where it was leaves Row 30 to go in', async (t) => {
  const me = await page(t, 'beside');
  await me.write('row', '30');
  await me.drag(0, 0.2);
  assert.equal(me.box('row').value, '30');
  assert.doesNotMatch(me.shown(), /gone/);
});

test('a number for Compact goes with a move in Wide only when that moves the block in Compact too', async () => {
  const { laterMoves } = await import('../src/chrome/place-later.js');
  const free = /** @type {any} */ (section()), pinned = structuredClone(free);
  pinned.layout.frames.compact = { cols: 8, places: structuredClone(resolvePlaces(free, 'compact')) };
  for (const [from, goes] of [[pinned, false], [free, true]]) {
    /** @type {any} */ let tell;
    /** @type {string[]} */ const said = [];
    let there = true;
    const follow = (/** @type {any} */ run) => { tell = run; };
    laterMoves(/** @type {any} */ ({ [STANDALONE_HISTORY]: () => ({ follow }) }),
      { gone: (/** @type {string} */ words) => said.push(words) }, /** @type {any} */ ({
        pending: () => there ? { block: from.blocks[2], frame: 'compact', numbers: 'Row 30' } : null,
        discard() { there = false; } }));
    const { section: to } = applyOps(from,
      [{ op: 'place', section: 's1', frame: 'wide', id: 'p2', area: [11, 5, 13, 15] }]);
    assert.notDeepEqual(resolvePlaces(to, 'wide').p2, resolvePlaces(from, 'wide').p2);
    assert.equal(String(resolvePlaces(to, 'compact').p2.area) !== String(resolvePlaces(from, 'compact').p2.area), goes);
    tell(from, to, false);
    assert.equal(there, true, 'an app’s step leaves it');
    tell(from, to, true);
    assert.deepEqual([there, said.length], [!goes, Number(goes)]);
  }
});
