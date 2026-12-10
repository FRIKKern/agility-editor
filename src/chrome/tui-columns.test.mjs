import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { readBands, tuiBands, WIDE_COLS } from '../ops/tui-bands.js';
import { width } from '../ops/tui-cells.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

/** @param {any} section @param {number} cols @param {string} [focus] */
function draw(section, cols, focus) {
  const { plan, panes, blocks } = project(section, { cols, readOnly: true }, undefined);
  const focusId = focus ?? plan.focusOrder[0];
  const frame = renderTuiFrame(panes, { cols, focusId, sectionId: section.id });
  return { frame, lines: frame.split('\n'), panes, findings: validateTuiFrame(frame, cols, { blocks, focusId }) };
}

const metrics = () => instantiateTemplate('metric-strip', {
  section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
}).state.section;

test('at 80 columns and below every pane keeps the full width, one under another', () => {
  for (const cols of [40, 80, WIDE_COLS - 1]) {
    const { lines, panes, findings } = draw(metrics(), cols);
    deepEqual(findings, []);
    deepEqual(tuiBands(panes, cols), []);
    ok(lines.every((line) => !line.includes('┐  ┌') && !line.includes('┓  ┌') && !line.includes('┐  ┏')), `${cols}`);
  }
});

test('at 100 and 120 columns the text and its figure stand side by side, top-aligned and level', () => {
  for (const cols of [100, 120]) {
    const { frame, lines, panes, findings } = draw(createM1Page(), cols);
    deepEqual(findings, [], `${cols} reads back clean`);
    const [band] = tuiBands(panes, cols);
    deepEqual(band.columns, [['p1'], ['img']]);
    equal(band.widths[0] + 2 + band.widths[1], cols, 'the columns and their two-cell gutter fill the width');
    ok(band.widths[0] > band.widths[1], 'the text keeps the wider share, as on Web');
    const top = lines.findIndex((line) => line.startsWith('┌') && line.includes('┐  ┌'));
    const bottom = lines.findIndex((line, index) => index > top && line.startsWith('└'));
    ok(top > 0 && lines[bottom].includes('┘  └'), 'both columns close on one line');
    match(lines[top + 1], /^│ {3}Start with a shape\..*│ {2}│ {3}\[figure: /);
    ok(lines.every((line) => width(line) === cols));
    const [, , figure] = readBands(frame, cols, () => {});
    deepEqual(figure.rows.slice(0, 2), cols === 100
      ? ['  [figure: A triangle centered on a', '    plain background.]']
      : ['  [figure: A triangle centered on a plain', '    background.]']);
  }
});

test('a Metric strip draws three columns at 100 and 120; the heavy focus border follows the focused column', () => {
  const section = metrics();
  const ids = section.blocks.slice(-3).map(({ id }) => id);
  for (const cols of [100, 120]) {
    const { lines, findings } = draw(section, cols, ids[1]);
    deepEqual(findings, []);
    const row = lines.findIndex((line) => line.includes('48%'));
    match(lines[row], /^│ {3}▌ 48% +│ {2}┃ {3}▌ 3 min +┃ {2}│ {3}▌ 12 +│$/);
    match(lines[row + 2], /^│ {3}▌ Readers who finish the\b.*┃ {3}▌ Time spent reading +┃ {2}│ {3}▌ Pages in/);
    match(lines[row - 1], /^┌─+┐ {2}┏━+┓ {2}┌─+┐$/);
  }
});

test('a column of two panes beside one tall pane pads the shorter column to end level', () => {
  const panes = [
    { id: 'one', type: 'paragraph', text: 'One', area: [1, 1, 3, 60] },
    { id: 'two', type: 'paragraph', text: 'Two', area: [3, 1, 5, 60] },
    { id: 'tall', type: 'paragraph', title: 'A long note that wraps over several rows in its narrower column here.',
      area: [1, 62, 5, 121] },
  ];
  const frame = renderTuiFrame(panes, { cols: 120, focusId: 'tall' });
  const lines = frame.split('\n');
  equal(new Set(lines.map(width)).size, 1);
  match(lines[0], /^┌─+┐ {2}┏━+┓$/);
  match(lines.at(-1), /^└─+┘ {2}┗━+┛$/);
  const read = readBands(frame, 120, () => {});
  deepEqual(read?.map(({ rows }) => rows.map((row) => row.slice(2))),
    [['One'], ['Two'], ['A long note that wraps over several rows in its', 'narrower column here.']],
    'down the first column, then the next');
  deepEqual(validateTuiFrame(frame, 120, { focusId: 'tall', blocks: [{ id: 'one', label: 'One' },
    { id: 'two', label: 'Two' }, { id: 'tall', label: panes[2].title }] }), []);
});

test('the frame check refuses a band drawn out of line', () => {
  const { frame } = draw(createM1Page(), 120);
  const lines = frame.split('\n');
  const band = lines.findIndex((line) => line.includes('┐  ┌'));
  const findings = (/** @type {string[]} */ edited) => {
    const out = [];
    readBands(edited.join('\n'), 120, (code, path) => out.push([code, path]));
    return out;
  };
  const gutter = lines.with(band + 1, lines[band + 1].replace('│  │', '│ x│'));
  deepEqual(findings(gutter), [['pane-border', `lines[${band + 1}]`]]);
  const early = lines.with(band + 2, lines[band + 2].replace(/^│.*?│/, (pane) => `└${'─'.repeat(pane.length - 2)}┘`));
  deepEqual(findings(early).map(([code]) => code), ['pane-border'], 'a column opens nothing after it closes early');
  const wide = lines.with(band, `${lines[band]}─`);
  deepEqual(findings(wide).map(([code]) => code), ['line-width']);
  throws(() => renderTuiFrame([{ id: 'a', title: 'x'.repeat(10), area: [1, 1, 2, 9] }], { cols: 6 }), RangeError);
});
