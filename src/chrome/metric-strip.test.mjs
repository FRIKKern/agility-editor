// The Metric strip reads as three metrics, a large figure over a short label, on every surface: Email (side by side
// on a desktop) and Terminal (columns from 100, a stack at 80) here, the Web canvas and live page in live-prose.test.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { blockName, canvasLabel } from '../model/block-name.js';
import { createM1Page } from '../model/m1-page.js';
import { CALLOUT_GAP } from '../ops/mail-callout-gap.js';
import { CALLOUT_CELL } from '../ops/mail-cells.js';
import { FIGURE, METRIC_CELL } from '../ops/mail-metric.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

const FIGURES = ['00%', '0 min', '00'];
const LABEL = 'Say what this figure counts';

const strip = () => instantiateTemplate('metric-strip', {
  section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
});

test('a Metric strip inserts three metrics: honest placeholder figures over labels, each named by both', () => {
  const { state, blockIds } = strip();
  const metrics = blockIds.map((id) => state.section.blocks.find((block) => block.id === id));
  deepEqual(metrics.map(({ type, tone, title, text }) => [type, tone, title, text]),
    FIGURES.map((figure) => ['callout', 'metric', figure, LABEL]));
  const names = FIGURES.map((figure) => `${figure}, ${LABEL}`);
  deepEqual(metrics.map((block) => canvasLabel(block)), names);
  deepEqual(metrics.map((block) => blockName(block)), names);
  equal(canvasLabel({ id: 'm', type: 'callout', tone: 'metric', title: '48%', text: ' ' }), '48%', 'a lone figure');
  const note = { id: 'n', type: 'callout', title: 'Take note', text: 'Read this.' };
  equal(canvasLabel(note), 'Take note', 'other callouts keep their title as their name');
});

test('the metric strip starts at the page edge and each metric spans one row', () => {
  const plan = strip();
  const { wide, compact } = plan.state.section.layout.frames;
  deepEqual(plan.blockIds.map((id) => wide.places[id].area),
    [[10, 2, 11, 9], [10, 9, 11, 16], [10, 16, 11, 23]]);
  deepEqual(plan.blockIds.map((id) => compact.places[id].area),
    [[14, 1, 15, 9], [15, 1, 16, 9], [16, 1, 17, 9]]);
});

test('Email keeps three metric columns, each figure large over its label on a tile, and reads them back', () => {
  const ir = transformWebToMail(strip().state.section);
  const nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  // 163 px each: too narrow to read in, and enough for a number (geometry/column-limit.js). No column's space there.
  equal(ir.columns, 3);
  deepEqual(ir.bands.at(-1)?.widths, [163, 162, 163]);
  equal(html.split('margin-top: 20px;').length - 1, 3);
  ok(html.includes(`${CALLOUT_GAP}<tr><td data-columns="3">`), '12 px and their own 20 over them all');
  for (const figure of FIGURES) {
    ok(html.includes(`<p${FIGURE} dir="auto"><strong>${figure}</strong></p><p dir="auto">${LABEL}</p>`), figure);
  }
  equal(validateMailHtml(html, ir.ledger).ok, true);
  const odd = html.replace(`<p${FIGURE} dir="auto"><strong>00%`, '<p style="font-size: 9px;"><strong>00%');
  deepEqual(validateMailHtml(odd, ir.ledger).findings.map(({ code }) => code), ['mail-markup']);
  const note = renderMailHtml([{ id: 'n', type: 'callout', content: { title: 'Note', text: 'Words.' } }]);
  ok(!note.includes(FIGURE));
  // As on Web, a metric is a tile with no accent rule: a plain border stands in for the tint mail cannot draw.
  equal(html.split(METRIC_CELL).length - 1, 3, 'each metric sits in a bordered cell');
  ok(!html.includes('border-left'), 'no metric carries the callout accent rule');
  ok(note.includes(CALLOUT_CELL) && !note.includes(METRIC_CELL), 'other callouts keep their accent rule');
});

test('Terminal draws the metrics as three columns at 100 and 120 and one stack at 80', () => {
  const { section } = strip().state;
  for (const cols of [80, 100, 120]) {
    const { panes, blocks } = project(section, { cols, readOnly: true }, undefined);
    const focusId = section.blocks[0].id;
    const frame = renderTuiFrame(panes, { cols, focusId, sectionId: section.id });
    deepEqual(validateTuiFrame(frame, cols, { blocks, focusId }), [], `${cols}`);
    const lines = frame.split('\n');
    const figures = lines.filter((line) => FIGURES.some((figure) => line.includes(`▌ ${figure} `)));
    equal(figures.length, cols === 80 ? 3 : 1, `${cols}: one row of figures, or a stack`);
    ok(lines.findIndex((line) => line.includes('Say what this figure')) > lines.indexOf(figures[0]), 'label below');
  }
});

test('Email reads a figure back only in a metric\'s cell, and a metric\'s title only as a figure', () => {
  const ir = transformWebToMail(strip().state.section);
  const nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  const codes = (/** @type {string} */ mail, /** @type {any} */ ledger) =>
    validateMailHtml(mail, ledger).findings.map(({ code }) => code);
  const plain = html.replace(`<p${FIGURE} dir="auto"><strong>00%`, '<p dir="auto"><strong>00%');
  equal(plain.length, html.length - FIGURE.length, 'one metric title lost its figure');
  deepEqual(codes(plain, ir.ledger), ['mail-markup'], 'a metric never loses its figure');
  // An ordinary callout: its plain title reads back, and the figure's size on it is refused.
  const note = renderMailHtml([{ id: 'n', type: 'callout', content: { title: 'Note', text: 'Words.' } }]);
  equal(validateMailHtml(note).ok, true);
  const figured = note.replace('<p dir="auto"><strong>Note', `<p${FIGURE} dir="auto"><strong>Note`);
  equal(figured.length, note.length + FIGURE.length, 'the callout title took the figure');
  deepEqual(codes(figured), ['mail-markup'], 'a plain callout never takes the figure\'s size');
  // Neither rule touches a callout or a metric drawn without a title.
  const bare = renderMailHtml([{ id: 'b', type: 'callout', content: { text: 'Words.' } },
    { id: 'm', type: 'callout', content: { tone: 'metric', text: 'Label.' } }]);
  ok(!bare.includes('<strong>'));
  equal(validateMailHtml(bare).ok, true);
});
