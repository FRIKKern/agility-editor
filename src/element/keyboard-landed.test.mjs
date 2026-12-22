// Polish window 74. Slice 1: a block moved down off its top row was said to be in row 2, then the rows it left closed
// and put it back in row 1, so the words named a place it never took. Slice 2: a move or resize key with nowhere to go
// was taken and said nothing; it now says why. Polish window 78: closing that row put the heading back in row 1 with
// the paragraph slid up under it, so Alt+Down never moved it. The row now stays while the moved block sits on another,
// a drop says the overlap it makes, and Alt+Down on the bottom block says it is already at the bottom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOp } from '../ops/place.js';
import { createM1Page } from '../model/m1-page.js';
import { BESIDE, createBesidePage } from '../../test-support/beside-page.mjs';
import { closeGestureRows } from './commit.js';
import { createController } from './controller.js';

const P = 'Paragraph “Start with a shape. See how it fits on a wide…”';
const H = 'Heading “Hero”';
const A = 'Action “Return to the top”';
const altDown = { key: 'ArrowDown', altKey: true };

/** `page` (the M1 page) in `frame` with `id` selected; `said` is what the editor says, `shown` each chord preview. */
function mount(frame, id, page = createM1Page()) {
  /** @type {string[]} */ const said = [];
  /** @type {any[]} */ const shown = [];
  const ctrl = createController({
    getFrame: () => frame, isReadOnly: () => false,
    onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {}, onEmit() {},
    onSay: (text) => said.push(text), onPreview: (section) => shown.push(section),
  });
  ctrl.setSection(page);
  ctrl.select([id]);
  const places = (/** @type {any} */ section = ctrl.section) =>
    Object.fromEntries(Object.entries(section.layout.frames[frame].places).map(([k, v]) => [k, v.area]));
  const press = (/** @type {any[]} */ keys) => { for (const ev of keys) ctrl.handleKey(ev); return said; };
  return { ctrl, said, shown, places, press };
}

/** The row and column the last words name. @param {string[]} said */
const named = (said) => (said.at(-1)?.match(/Row (\d+), column (\d+)\./) ?? []).slice(1).map(Number);

test('Alt+Down on the top heading lands it a row down, over the paragraph, as a drag lands it, and says so', () => {
  const { ctrl, said, shown, places } = mount('wide', 'h1');
  ctrl.handleKey(altDown);
  assert.deepEqual(said, [`Row 2, column 2. Lies under ${P}. Undo takes it back.`]);
  const preview = places(shown.at(-1));
  ctrl.finishKeyRun();
  const after = places();
  assert.deepEqual(after.h1.slice(0, 2), named(said), 'the heading is where the words say');
  assert.deepEqual(after.p1, [4, 2, 7, 12], 'the paragraph stays where it was');
  assert.deepEqual(after, preview, 'the preview already showed it there, so nothing jumps when the run ends');
  const base = createM1Page(), drag = { op: 'place', frame: 'wide', id: 'h1', area: [2, 2, 5, 12] };
  const dragged = closeGestureRows(base, [/** @type {any} */ (drag)]).reduce((s, op) => applyOp(s, op).section, base);
  assert.deepEqual(after, places(dragged), 'the same rule as a mouse drag one row down');
});

test('Alt+Down twice moves the top heading two rows; held on, it passes the blocks below and the rows close', () => {
  const { ctrl, said, places } = mount('wide', 'h1');
  ctrl.handleKey(altDown);
  ctrl.handleKey(altDown);
  assert.equal(said.at(-1), 'Row 3, column 2.', 'the overlap was said once, on the first press');
  assert.deepEqual(places(ctrl.section).h1, [1, 2, 4, 12], 'the run is still a preview');
  while (said.length < 20 && !/No longer/.test(said.at(-1) ?? '')) ctrl.handleKey(altDown);
  ctrl.finishKeyRun();
  assert.equal(said.at(-1), `Row 7, column 2. The 3 empty rows above it close. No longer overlaps ${A}.`);
  assert.deepEqual(places(), { h1: [7, 2, 10, 12], p1: [1, 2, 4, 12], img: [1, 14, 5, 22], a1: [5, 2, 7, 8] });
});

test('a Space lift dropped two rows down lands there and says the overlap it makes', () => {
  const { said, places, press } = mount('wide', 'h1');
  press([{ key: ' ' }, { key: 'ArrowDown' }, { key: 'ArrowDown' }, { key: ' ' }]);
  assert.equal(said.at(-1), `Dropped ${H}. Row 3, column 2. Lies under Paragraph. Undo takes it back.`);
  assert.deepEqual(places().h1.slice(0, 2), named(said));
  assert.deepEqual(places().p1, [4, 2, 7, 12]);
});

test('on a phone, Alt+Down on a block alone in its rows moves it onto the image, which stays', () => {
  const { ctrl, said, places } = mount('compact', 'p1');
  ctrl.handleKey(altDown);
  ctrl.finishKeyRun();
  assert.match(said[0], /^Row 4, column 1\. Lies under Image/);
  assert.deepEqual(places().p1.slice(0, 2), named(said));
  assert.deepEqual(places().img, createM1Page().layout.frames.compact.places.img.area);
});

test('Alt+Down on the bottom block says it is already at the bottom, and moves nothing', () => {
  for (const frame of ['wide', 'compact']) {
    const { ctrl, said, places, press } = mount(frame, 'a1');
    assert.deepEqual(press([altDown, altDown]), [`${A} is already at the bottom.`, `${A} is already at the bottom.`]);
    ctrl.finishKeyRun();
    assert.deepEqual(places(), places(createM1Page()), `${frame}: nothing moved`);
  }
});

test('a key with nowhere to go says why, and moves nothing', () => {
  const said = (/** @type {string} */ frame, /** @type {any[]} */ keys) => mount(frame, 'h1').press(keys);
  assert.deepEqual(said('wide', [{ key: 'ArrowUp', altKey: true }]), [`${H} is already in row 1.`]);
  assert.deepEqual(said('wide', [{ key: 'ArrowLeft', altKey: true }, { key: 'ArrowLeft', altKey: true }]),
    ['Row 1, column 1.', `${H} is already at the left edge.`]);
  assert.deepEqual(said('compact', [{ key: 'ArrowRight', altKey: true }, { key: 'ArrowRight', shiftKey: true },
    { key: 'ArrowUp', shiftKey: true }, { key: 'ArrowUp', shiftKey: true }]), [`${H} is already at the right edge.`,
    `${H} is already as wide as it can go.`, '8 columns wide, 1 row tall.', `${H} is already 1 row tall.`]);
  assert.deepEqual(said('compact', [{ key: ' ' }, { key: 'ArrowRight' }]).slice(1),
    [`${H} is already at the right edge.`]);
  const { ctrl, places } = mount('wide', 'h1');
  ctrl.handleKey({ key: 'ArrowUp', altKey: true });
  ctrl.finishKeyRun();
  assert.deepEqual(places().h1, createM1Page().layout.frames.wide.places.h1.area, 'nothing moved');
});

test('Alt+Down on a block with another below it in other columns moves that block, and only that block', () => {
  for (const frame of ['wide', 'compact']) {
    const { ctrl, said, places, press } = mount(frame, 'h1', createBesidePage());
    // On main row 1 closed under the heading: it stayed, and the paragraph, image and action moved up a row.
    assert.deepEqual(press([altDown]), ['Row 2, column 1.'], `${frame}: the words name where the heading is`);
    ctrl.finishKeyRun();
    assert.deepEqual(places(), { ...BESIDE, h1: [2, 1, 3, 3] }, `${frame}: only the heading moved`);
    press([{ key: 'ArrowUp', altKey: true }]);
    ctrl.finishKeyRun();
    assert.deepEqual(places(), BESIDE, `${frame}: Alt+Up puts it back`);
    // A Space lift dropped one row down lands the same way.
    press([{ key: ' ' }, { key: 'ArrowDown' }, { key: ' ' }]);
    assert.deepEqual(places(), { ...BESIDE, h1: [2, 1, 3, 3] }, `${frame}: the drop moved only the heading`);
  }
});

test('a key that has nowhere to go says so in few words too, for a phone', () => {
  /** @type {[string, any][]} */ const said = [];
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false, onRender() {}, onSyncChrome() {}, onSyncSelection() {},
    onFocusSelected() {}, onEmit() {}, onSay: (text, how) => said.push([text, how?.short]), onPreview() {},
  });
  const page = createM1Page();
  page.layout.frames.wide.places.h1.area = [1, 1, 2, 25];
  ctrl.setSection(page);
  ctrl.select(['h1']);
  for (const [key, shiftKey] of /** @type {[string, boolean][]} */ ([['ArrowRight', true], ['ArrowUp', true],
    ['ArrowUp', false], ['ArrowLeft', false]])) ctrl.handleKey({ key, shiftKey, altKey: true });
  assert.deepEqual(said, [[`${H} is already as wide as it can go.`, 'Already as wide as it can go.'],
    [`${H} is already 1 row tall.`, 'Already 1 row tall.'], [`${H} is already in row 1.`, 'Already in row 1.'],
    [`${H} is already at the left edge.`, 'Already at the left edge.']]);
});

test('rows that close are left out where there is little room: by a key and by a drop with Space', () => {
  for (const lift of [false, true]) {
    /** @type {[string, any][]} */ const said = [];
    const ctrl = createController({
      getFrame: () => 'compact', isReadOnly: () => false, onRender() {}, onSyncChrome() {}, onSyncSelection() {},
      onFocusSelected() {}, onEmit() {}, onSay: (text, how) => said.push([text, how?.short]), onPreview() {},
    });
    ctrl.setSection(createM1Page());
    ctrl.select(['h1']);
    if (lift) ctrl.handleKey({ key: ' ' });
    for (let i = 0; i < 13; i++) ctrl.handleKey({ key: 'ArrowDown', altKey: !lift });
    if (lift) ctrl.handleKey({ key: ' ' });
    const [text, short] = said.at(-1) ?? [];
    assert.match(text ?? '', /Row 12, column 1\. The 2 empty rows above it close\./);
    // The key says the overlap it ended, the drop with Space has none to end.
    assert.equal(short, lift ? 'Row 12, column 1.' : 'No longer overlaps Action.');
  }
});
