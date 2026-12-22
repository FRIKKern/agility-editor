// A part of an article is several blocks chosen together. A key takes the whole part past one block, both frames
// keep one reading order, and no block ever lies on another.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { frameCss } from '../../scripts/lib/dev-live-page.mjs';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { validateSection } from '../model/place.js';
import { createController } from './controller.js';

const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'A year at the bathhouse', rows: 3 },
  { id: 'intro', type: 'paragraph', text: 'It opened in spring.', rows: 2 },
  { id: 'head', type: 'heading', level: 2, heading: 'Warm water', rows: 1 },
  { id: 'p1', type: 'paragraph', text: 'It comes from the harbour.', rows: 2 },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'The pool', rows: 6 },
  { id: 'list', type: 'list', items: ['Towel', 'Soap'], rows: 3 },
  { id: 'form', type: 'form', kind: 'questionnaire', title: 'Join us', intro: 'Tell us.', rows: 4 },
  { id: 'p2', type: 'paragraph', text: 'Bring a friend.', rows: 1 },
  { id: 'end', type: 'action', label: 'Read more', href: '#', rows: 1 },
];
const ALL = BLOCKS.map(b => b.id), FRAMES = ['wide', 'compact'];

function article() {
  const page = startPage();
  page.blocks = BLOCKS.map(({ rows, ...block }) => structuredClone(block));
  for (const [name, left, right, extra] of /** @type {const} */ ([['wide', 5, 21, 0], ['compact', 1, 9, 1]])) {
    let row = 1;
    page.layout.frames[name].places = /** @type {any} */ (Object.fromEntries(BLOCKS.map(({ id, rows }) => {
      const area = [row, left, row += rows + extra, right];
      return [id, { area }];
    })));
  }
  return page;
}

/** @param {string[]} ids @param {{ frame?: string, contract?: string, page?: any }} [options] */
function open(ids, { frame = 'wide', contract = '0.1', page = article() } = {}) {
  const said = [], errors = [], ops = [];
  const ctrl = createController({
    getContract: () => contract, getFrame: () => frame, isReadOnly: () => false,
    onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {}, onPreview() {},
    onSay: text => { said.push(text); },
    onEmit(type, detail) {
      if (type === 'error') errors.push(detail);
      if (type === 'ops') ops.push(detail);
    },
  });
  ctrl.setSection(page);
  ctrl.select(ids);
  const press = (/** @type {string} */ key, /** @type {object} */ props = { altKey: true }) =>
    ctrl.handleKey({ key, ...props });
  const release = () => ctrl.releaseKey({ key: 'Alt', altKey: false });
  return { ctrl, page, said, errors, ops, press, release };
}

const order = section => section.blocks.map(b => b.id);

/** The pairs of blocks that share a cell on the reader's page. */
function overlaps(section, frame) {
  const areas = [...frameCss(section, frame).matchAll(/grid-area:([\d/]+);/g)].map(m => m[1].split('/').map(Number));
  assert.equal(areas.length, section.blocks.length);
  return areas.flatMap((a, i) => areas.slice(i + 1).flatMap((b, j) =>
    a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
      ? [section.blocks[i].id + '/' + section.blocks[i + 1 + j].id] : []));
}

/** The reader's order in a frame, read from the drawn rows. */
function drawn(section, frame) {
  const areas = [...frameCss(section, frame).matchAll(/grid-area:([\d/]+);/g)].map(m => m[1].split('/').map(Number));
  return order(section).map((id, i) => ({ id, row: areas[i][0] })).sort((a, b) => a.row - b.row).map(b => b.id);
}

/** Every chosen block goes the same number of places, and the others keep their order around them. */
function expected(ids, step, presses) {
  const at = ids.map(id => ALL.indexOf(id));
  const room = step < 0 ? Math.min(...at) : ALL.length - 1 - Math.max(...at);
  const by = step * Math.min(presses, room), out = Array(ALL.length);
  for (const [i, id] of ids.entries()) out[at[i] + by] = id;
  const others = ALL.filter(id => !ids.includes(id));
  return { order: Array.from(out, id => id ?? others.shift()), moved: Math.abs(by) };
}

const PARTS = {
  'two blocks': ['head', 'p1'],
  'four blocks, with a picture and a list': ['head', 'p1', 'photo', 'list'],
  'all but the last': ALL.slice(0, -1),
  'all but the first': ALL.slice(1),
  'apart, with the form': ['intro', 'p1', 'form'],
  'every block': ALL,
};

const CASES = FRAMES.flatMap(frame => Object.entries(PARTS).flatMap(([name, ids]) =>
  ['ArrowUp', 'ArrowDown'].map(key => ({ frame, name, ids, key }))));
for (const { frame, name, ids, key } of CASES) {
  test(`${frame}, ${key}, ${name}: the part passes one block a press, and nothing is covered`, t => {
    for (const presses of [1, 2, 7]) {
      const { ctrl, page, said, errors, ops, press, release } = open(ids, { frame });
      const step = key === 'ArrowUp' ? -1 : 1, want = expected(ids, step, presses);
      for (let i = 0; i < presses; i++) assert.ok(press(key));
      release();
      const moved = ctrl.section;
      const covered = Object.fromEntries(FRAMES.map(f => [f, overlaps(moved, f)]));
      t.diagnostic(`${presses} x ${key} | ${FRAMES.map(f => `${f}: ${drawn(moved, f)} covered: ${
        covered[f].join(' ') || 'none'}`).join(' | ')}`);
      assert.deepEqual(covered, { wide: [], compact: [] });
      assert.deepEqual(order(moved), want.order);
      for (const f of FRAMES) {
        assert.deepEqual(drawn(moved, f), want.order, f);
        // Each block keeps its height, and no empty row opens between them.
        let row = 1;
        for (const id of want.order) {
          const { area } = moved.layout.frames[f].places[id], was = page.layout.frames[f].places[id].area;
          assert.deepEqual(area, [row, was[1], row += was[2] - was[0], was[3]], f + ' ' + id);
        }
      }
      assert.deepEqual(validateSection(moved), []);
      assert.deepEqual(errors, []);
      assert.deepEqual(ctrl.selected, order(moved).filter(id => ids.includes(id)));
      assert.equal(ops.length, want.moved);
      if (want.moved < presses) assert.match(said.at(-1), /is already the (first|last) block, so the selected blocks/);
      else assert.match(said.at(-1), new RegExp(`^Moved .+ and ${ids.length - 1} more blocks?\\. Blocks .+ of 9\\.$`));
      if (!want.moved) { assert.equal(ctrl.undo(), false); continue; }
      assert.ok(ctrl.undo());
      assert.deepEqual(ctrl.section, page, 'one Undo brings the whole move back');
      assert.equal(ctrl.undo(), false);
      assert.ok(ctrl.redo());
      assert.deepEqual(ctrl.section, moved);
    }
  });
}

test('the words say what moved and where it stands now', () => {
  for (const [ids, key, words] of /** @type {const} */ ([
    [['head', 'p1', 'photo', 'list'], 'ArrowUp', 'Moved Heading “Warm water” and 3 more blocks. Blocks 2 to 5 of 9.'],
    [['head', 'p1'], 'ArrowDown', 'Moved Heading “Warm water” and 1 more block. Blocks 4 and 5 of 9.'],
    [['intro', 'p1', 'p2'], 'ArrowUp',
      'Moved Paragraph “It opened in spring” and 2 more blocks. Blocks 1, 3 and 7 of 9.'],
    [['title', 'intro'], 'ArrowUp',
      'Heading “A year at the bathhouse” is already the first block, so the selected blocks stay where they are.'],
    [['head'], 'ArrowUp', 'Moved Heading “Warm water”. Block 2 of 9.'],
  ])) {
    const { press, said } = open([...ids]);
    press(key);
    assert.equal(said.at(-1), words);
  }
});

test('up and down again puts everything back, block for block', () => {
  for (const ids of Object.values(PARTS)) {
    for (const [there, back] of [['ArrowUp', 'ArrowDown'], ['ArrowDown', 'ArrowUp']]) {
      const { ctrl, page, press, ops } = open(ids);
      press(there);
      if (!ops.length) continue;
      press(back);
      assert.deepEqual(ctrl.section, page);
    }
  }
});

test('a phone that follows the text without saved places still does, and saves none', () => {
  const page = article();
  page.layout.frames.compact = { cols: 8 };
  const { ctrl, press } = open(['head', 'p1'], { page });
  press('ArrowUp');
  assert.deepEqual(ctrl.section.layout.frames.compact, { cols: 8 });
  for (const f of FRAMES) {
    assert.deepEqual(overlaps(ctrl.section, f), []);
    assert.deepEqual(drawn(ctrl.section, f), order(ctrl.section));
  }
});

test('a part nudged sideways still goes past whole blocks', () => {
  const { ctrl, press, release, errors } = open(['head', 'p1']);
  press('ArrowRight');
  press('ArrowUp');
  release();
  assert.deepEqual(errors, []);
  assert.deepEqual(order(ctrl.section), ['title', 'head', 'p1', 'intro', ...ALL.slice(4)]);
  assert.deepEqual(ctrl.section.layout.frames.wide.places.head.area, [4, 6, 5, 22]);
  assert.deepEqual(overlaps(ctrl.section, 'wide'), []);
});

test('Space does not lift several article blocks onto the words between them, but says which keys to use', () => {
  const { ctrl, page, press, said, ops } = open(['head', 'p1']);
  assert.ok(press(' ', {}));
  assert.equal(ctrl.lifted(), null);
  assert.equal(said.at(-1), 'Alt+Up or Alt+Down moves the selected blocks together.');
  press('ArrowDown', {});
  press(' ', {});
  assert.deepEqual(ctrl.section, page);
  assert.deepEqual(ops, []);
});

test('Barkpark gets the move in the steps it knows, as one write that it can refuse', async () => {
  const { ctrl, page, press, errors } = open(['head', 'p1', 'photo', 'list'], { contract: '0.2' });
  const calls = [];
  ctrl.accept = async ops => { calls.push(ops); throw new Error('Declined'); };
  press('ArrowUp');
  await setImmediate();
  assert.equal(calls.length, 1);
  assert.deepEqual([...new Set(calls[0].map(op => op.op))].sort(), ['move-block', 'place']);
  // The one block they pass goes below them.
  assert.deepEqual(calls[0].filter(op => op.op === 'move-block'),
    [{ op: 'move-block', section: page.id, id: 'intro', after: 'list', ifRev: '0' }]);
  assert.deepEqual(ctrl.section, page);
  assert.equal(errors.length, 1);
});

test('held keys during a save move the part once for each press, and one Undo takes them all back', async () => {
  const { ctrl, page, press, release } = open(['p1', 'photo'], { contract: '0.2' });
  let rev = 1;
  ctrl.accept = async () => ({ rev: String(++rev), field_revs: {} });
  press('ArrowUp');
  press('ArrowUp');
  press('ArrowUp');
  release();
  for (let i = 0; i < 12; i++) await setImmediate();
  assert.deepEqual(order(ctrl.section).slice(0, 4), ['p1', 'photo', 'title', 'intro']);
  assert.deepEqual(overlaps(ctrl.section, 'wide'), []);
  assert.ok(ctrl.undo());
  for (let i = 0; i < 4; i++) await setImmediate();
  assert.deepEqual(ctrl.section, page);
});

test('a host that cannot take a new order gets nothing, and the author is told', () => {
  const { ctrl, page, press, said } = open(['head', 'p1']);
  const calls = [];
  ctrl.accept = ops => { calls.push(ops); return 'r1'; };
  assert.ok(press('ArrowDown'));
  ctrl.finishKeyRun();
  assert.deepEqual(calls, []);
  assert.deepEqual(ctrl.section, page);
  assert.equal(said.at(-1), "The selected blocks can't be moved up or down together here.");
});

test('a free grid still moves several blocks one row at a time', () => {
  const page = article();
  delete page.layout.article;
  const { ctrl, press } = open(['head', 'p1'], { page });
  press('ArrowDown');
  ctrl.finishKeyRun();
  assert.deepEqual(order(ctrl.section), ALL);
  assert.notDeepEqual(ctrl.section, page);
});
