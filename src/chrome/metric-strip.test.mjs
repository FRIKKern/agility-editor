// The Metric strip reads as three metrics, a large figure over a short label, on every surface: Email (side by side
// on a desktop) and Terminal (columns from 100, a stack at 80) here, the Web canvas and live page in live-prose.test.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { FIGURE } from '../ops/mail-metric.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

const FIGURES = ['00%', '0 min', '00'];

const strip = () => instantiateTemplate('metric-strip', {
  section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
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
