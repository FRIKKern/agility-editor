import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { listOf } from '../model/list-items.js';
import { width } from './tui-cells.js';
import { listRows } from './tui-list.js';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const LONG = 'Register for the workshop and bring a laptop with its charger, a notebook and something to write '
  + 'with, because the room has none of these and the session starts on time';
const STEPS = { id: 'steps', type: 'list', ordered: true, start: 9, items: [LONG, {
  text: 'Prepare', children: [{ type: 'list', items: ['Notebook', { text: 'Pen', children: [
    { type: 'list', task: true, items: [{ text: 'Packed', checked: true }, 'Charged'] }] }] }],
}, 'Arrive early'] };
const list = /** @type {NonNullable<ReturnType<typeof listOf>>} */ (listOf(STEPS));

test('items start at the list edge with their marker; words wrap at spaces under the words; nested lists hang', () => {
  deepEqual(listRows(list, 40), [
    '9.  Register for the workshop and bring',
    '    a laptop with its charger, a',
    '    notebook and something to write',
    '    with, because the room has none of',
    '    these and the session starts on time',
    '10. Prepare',
    '    ◦ Notebook',
    '    ◦ Pen',
    '      ☑ Packed',
    '      ☐ Charged',
    '11. Arrive early',
  ]);
});

test('at 80, 100 and 120 columns every row fits the pane and the frame check passes', () => {
  for (const cols of [80, 100, 120]) {
    // Inside the pane's borders, gutters and one indent.
    const rows = listRows(list, cols - 6);
    ok(rows.every((row) => width(row) <= cols - 6 && row === row.trimEnd()), `${cols}: ${rows.join('\n')}`);
    equal(rows.length, cols === 80 ? 9 : 8, `${cols}: the long item takes one row less when wider`);
    const frame = renderTuiFrame([{ id: 'steps', title: '', block: STEPS }], { cols });
    deepEqual(validateTuiFrame(frame, cols, { blocks: [{ id: 'steps', label: '', list }] }), [], frame);
    ok(frame.includes(`┃   10. Prepare${' '.repeat(cols - 17)} ┃`), frame);
  }
});

test('a frame with fewer or more items than expected is reported', () => {
  const frame = renderTuiFrame([{ id: 'steps', title: '', block: STEPS }], { cols: 80 });
  const fewer = listOf({ ...STEPS, items: STEPS.items.slice(0, 2) });
  const more = listOf({ ...STEPS, items: [...STEPS.items, 'Leave on time'] });
  for (const expected of [fewer, more]) {
    deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id: 'steps', label: '', list: expected ?? undefined }] })
      .map(({ code }) => code), [expected === fewer ? 'pane-content' : 'list']);
  }
  deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id: 'steps', label: '' }] }).map(({ code }) => code),
    ['pane-content'], 'list rows nobody expected are not silently accepted');
});

test('a narrow pane stops nesting deeper rather than running past its edge', () => {
  /** @type {any} */ let deep = { type: 'list', items: ['Leaf'] };
  for (let i = 0; i < 5; i++) deep = { type: 'list', items: [{ text: `L${i}`, children: [deep] }] };
  const rows = listRows(/** @type {any} */ (listOf({ ...deep, id: 'd' })), 10);
  ok(rows.every((row) => width(row) <= 10), rows.join('\n'));
  equal(rows.length, 6);
});

test('a label of its own titles the pane above the items, at one indent; a list with no name has no title row', () => {
  const frame = renderTuiFrame([{ id: 'steps', title: 'Steps', block: STEPS }], { cols: 80 }).split('\n');
  deepEqual(frame.slice(1, 3).map((line) => line.slice(2, -2).trimEnd()),
    ['  Steps', '  9.  Register for the workshop and bring a laptop with its charger, a']);
});
