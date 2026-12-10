// The Metric strip reads as three metrics, a large figure over a short label, on every surface: Email (side by side
// on a desktop) and Terminal (columns from 100, a stack at 80) here, the Web canvas and live page in live-prose.test.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { blockName, canvasLabel } from '../model/block-name.js';
import { createM1Page } from '../model/m1-page.js';
import { FIGURE } from '../ops/mail-metric.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-project.js';

const NAMES = ['48%, Readers who finish the page', '3 min, Time spent reading', '12, Pages in the guide'];

const strip = () => instantiateTemplate('metric-strip', {
  section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
});

test('a Metric strip inserts three metrics: honest placeholder figures over labels, each named by both', () => {
  const { state, blockIds } = strip();
  const metrics = blockIds.map((id) => state.section.blocks.find((block) => block.id === id));
  deepEqual(metrics.map(({ type, tone, title, text }) => [type, tone, title, text]), [
    ['callout', 'metric', '48%', 'Readers who finish the page'],
    ['callout', 'metric', '3 min', 'Time spent reading'],
    ['callout', 'metric', '12', 'Pages in the guide'],
  ]);
  deepEqual(metrics.map((block) => canvasLabel(block)), NAMES);
  deepEqual(metrics.map((block) => blockName(block)), NAMES);
  equal(canvasLabel({ id: 'm', type: 'callout', tone: 'metric', title: '48%', text: ' ' }), '48%', 'a lone figure');
  const note = { id: 'n', type: 'callout', title: 'Take note', text: 'Read this.' };
  equal(canvasLabel(note), 'Take note', 'other callouts keep their title as their name');
});

test('Email keeps the three metrics as columns, each figure large over its label, and reads them back', () => {
  const ir = transformWebToMail(strip().state.section);
  const nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  equal(ir.columns, 3);
  for (const [figure, label] of [['48%', 'Readers who finish the page'], ['3 min', 'Time spent reading']]) {
    ok(html.includes(`<p${FIGURE}><strong>${figure}</strong></p><p>${label}</p>`), figure);
  }
  equal(validateMailHtml(html, ir.ledger).ok, true);
  const plain = html.replace(`<p${FIGURE}><strong>48%`, '<p><strong>48%');
  equal(validateMailHtml(plain, ir.ledger).ok, true, 'a plain callout title still reads back');
  const odd = html.replace(`<p${FIGURE}><strong>48%`, '<p style="font-size: 9px;"><strong>48%');
  deepEqual(validateMailHtml(odd, ir.ledger).findings.map(({ code }) => code), ['mail-markup']);
  ok(!renderMailHtml([{ id: 'n', type: 'callout', content: { title: 'Note', text: 'Words.' } }]).includes(FIGURE));
});

test('Terminal draws the metrics as three columns at 100 and 120 and one stack at 80', () => {
  const { section } = strip().state;
  for (const cols of [80, 100, 120]) {
    const { panes, blocks } = project(section, { cols, readOnly: true }, undefined);
    const focusId = section.blocks[0].id;
    const frame = renderTuiFrame(panes, { cols, focusId, sectionId: section.id });
    deepEqual(validateTuiFrame(frame, cols, { blocks, focusId }), [], `${cols}`);
    const lines = frame.split('\n');
    const figures = lines.filter((line) => /▌ (48%|3 min|12) /.test(line));
    equal(figures.length, cols === 80 ? 3 : 1, `${cols}: one row of figures, or a stack`);
    ok(lines.findIndex((line) => line.includes('Readers who finish')) > lines.indexOf(figures[0]), 'label below');
  }
});
