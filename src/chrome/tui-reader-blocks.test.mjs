// What a Terminal reader gets for a divider and for an image with no alt: a rule, never the word "Divider", and an
// image that is there but unnamed, never "Media unavailable".
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { renderTuiFrame } from '../ops/tui-render.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { paneFocusName } from './tui-project.js';

const RULE = /^─{20}$/u;
const blocks = [
  { id: 'intro', type: 'paragraph', text: 'Before the break.' },
  { id: 'rule', type: 'divider' },
  { id: 'photo', type: 'image', src: 'https://example.test/photos/IMG_2041.jpg' },
  { id: 'swirl', type: 'image', src: 'https://example.test/swirl.png', decorative: true },
  { id: 'outro', type: 'paragraph', text: 'After the break.' },
];
const page = () => ({ ...createM1Page(), blocks: structuredClone(blocks) });

/** Each pane's rows without its border and indent, in order. @param {string} frame */
const panes = (frame) => frame.split('\n').filter((row) => /^[│┃]/u.test(row))
  .map((row) => row.slice(1, -1).trim());

test('a divider draws a rule in Terminal at 80, 100 and 120 columns, never the word "Divider"', () => {
  for (const cols of [80, 100, 120]) {
    const { nodes } = transformWebToTui(page(), { cols });
    const rows = panes(renderTuiFrame(nodes, { cols }));
    ok(rows.some((row) => RULE.test(row)), `${cols}: ${rows.join(' | ')}`);
    ok(!rows.includes('Divider'), `${cols}: ${rows.join(' | ')}`);
  }
});

test('Terminal still names the divider in its focus line, as the canvas does', () => {
  const { nodes } = transformWebToTui(page(), { cols: 80 });
  const rule = nodes.find(({ id }) => id === 'rule');
  equal(paneFocusName(/** @type {any} */ (rule)), 'Divider');
});

test('an image with an address but no alt is "no description", a decorative one "decorative"', () => {
  const { nodes } = transformWebToTui(page(), { cols: 80 });
  const rows = panes(renderTuiFrame(nodes, { cols: 80 }));
  deepEqual(rows.filter((row) => row.startsWith('[image:')), ['[image: no description]', '[image: decorative]']);
  ok(!rows.some((row) => row.includes('Media unavailable')));
});

test('the Terminal export frame passes its own check with a divider and draws the rule', () => {
  const section = { ...createM1Page(), blocks: [...createM1Page().blocks, { id: 'rule', type: 'divider' }] };
  const { tui } = buildSurfaceExport(section, { doc: {}, schema: { type: 'page', fields: [] } });
  deepEqual(tui.findings, []);
  ok(tui.frame && panes(tui.frame).some((row) => RULE.test(row)), tui.frame ?? 'no frame');
});
