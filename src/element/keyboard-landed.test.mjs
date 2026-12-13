// Polish window 74. Slice 1: a block moved down off its top row was said to be in row 2, then the rows it left closed
// and put it back in row 1, so the words named a place it never took. A move closes those rows as a drag does (PR 433);
// the words, the shown preview and the saved draft now all say where it lands. Slice 2: a move or resize key with
// nowhere to go was taken and said nothing; it now says why.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOp } from '../ops/place.js';
import { createM1Page } from '../model/m1-page.js';
import { closeGestureRows } from './commit.js';
import { createController } from './controller.js';

const P = 'Paragraph “Start with a shape. See how it fits on a wide…”';
const H = 'Heading “Hero”';
const altDown = { key: 'ArrowDown', altKey: true };

/** The M1 page in `frame` with `id` selected; `said` is what the editor says, `shown` each chord preview. */
function mount(frame, id) {
  /** @type {string[]} */ const said = [];
  /** @type {any[]} */ const shown = [];
  const ctrl = createController({
    getFrame: () => frame, isReadOnly: () => false,
    onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {}, onEmit() {},
    onSay: (text) => said.push(text), onPreview: (section) => shown.push(section),
  });
  ctrl.setSection(createM1Page());
  ctrl.select([id]);
  const places = (/** @type {any} */ section = ctrl.section) =>
    Object.fromEntries(Object.entries(section.layout.frames[frame].places).map(([k, v]) => [k, v.area]));
  const press = (/** @type {any[]} */ keys) => { for (const ev of keys) ctrl.handleKey(ev); return said; };
  return { ctrl, said, shown, places, press };
}

/** The row and column the last words name. @param {string[]} said */
const named = (said) => (said.at(-1)?.match(/Row (\d+), column (\d+)\./) ?? []).slice(1).map(Number);

test('Alt+Down on the top heading says the row it lands in, once the row it left closes, as a drag lands it', () => {
  const { ctrl, said, shown, places } = mount('wide', 'h1');
  ctrl.handleKey(altDown);
  const words = `Row 1, column 2. The empty row above it closes. Overlaps ${P}: one hides part of the other.`;
  assert.deepEqual(said, [words]);
  const preview = places(shown.at(-1));
  ctrl.finishKeyRun();
  const after = places();
  assert.deepEqual(after.h1.slice(0, 2), named(said), 'the heading is where the words say');
  assert.deepEqual(after, preview, 'the preview already showed it there, so nothing jumps when the run ends');
  const base = createM1Page(), drag = { op: 'place', frame: 'wide', id: 'h1', area: [2, 2, 5, 12] };
  const dragged = closeGestureRows(base, [/** @type {any} */ (drag)]).reduce((s, op) => applyOp(s, op).section, base);
  assert.deepEqual(after, places(dragged), 'the same rule as a mouse drag one row down');
});

test('a Space lift dropped two rows down says where it lands after the rows close', () => {
  const { ctrl, said, places, press } = mount('wide', 'h1');
  press([{ key: ' ' }, { key: 'ArrowDown' }, { key: 'ArrowDown' }, { key: ' ' }]);
  assert.equal(said.at(-1), `Dropped ${H}. Row 1, column 2. The 2 empty rows above it close.`);
  assert.deepEqual(places().h1.slice(0, 2), named(said));
  assert.deepEqual(places().p1, [2, 2, 5, 12]);
});

test('on a phone, Alt+Down on a block alone in its rows says it stays in its row while the image moves up', () => {
  const { ctrl, said, places } = mount('compact', 'p1');
  ctrl.handleKey(altDown);
  ctrl.finishKeyRun();
  assert.match(said[0], /^Row 3, column 1\. The empty row above it closes\. Overlaps Image/);
  assert.deepEqual(places().p1.slice(0, 2), named(said));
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
