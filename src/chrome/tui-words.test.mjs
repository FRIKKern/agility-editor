import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { width } from '../ops/tui-cells.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { surfaceParity } from './surface-parity-checks.js';
import { project } from './tui-project.js';

const lead = 'From the old lighthouse walk across the dunes past the café and the stone steps. '
  + 'Turn at the second windmill and follow the river until you reach the';
const content = portableParagraph([{ text: lead + ' ', italic: true }, { text: 'inlet', href: '/map' }]);
const prose = lead + ' inlet /map';
const action = { label: 'Find shelter', href: '/hut' };
const media = { child: { alt: 'Carved door' }, caption: 'Winter cabin' };
const slots = { title: 'North', body: { blocks: [{ type: 'paragraph', text: 'Windy ridge' }] }, media, action };
const card = 'North Windy ridge Carved door Winter cabin [ Find shelter ] → /hut';
const blocks = [{ type: 'rich-text', content }, { type: 'button', ...action }];
const nested = prose + ' [ Find shelter ] → /hut';

/** @type {[string, object, string][]} */
const cases = [
  ['rich-text', { content }, prose],
  ['text', { text: content }, prose],
  ['eyebrow', { content: [{ text: 'Near ' }, { text: 'home', marks: [
    { type: 'bold' }, { type: 'link', attrs: { href: '/bay' } },
  ] }] }, 'Near home /bay'],
  ['pullquote', { text: content }, prose],
  ['hero', { heading: 'Headland', text: 'Follow the path', slots: { action } },
    'Headland Follow the path [ Find shelter ] → /hut'],
  ['table', { columns: [{ header: 'Bay' }, 'Low', 'High'], rows: [{ cells: ['West', '', { value: 9 }] }] },
    'Table | Bay | Low | High | | West | | 9 |'],
  ['code', { code: 'let mist = true;\nreturn mist;' }, 'Code let mist = true; return mist;'],
  ['card', { slots }, card],
  ['cards', { items: [{ slots }, { title: 'South', body: 'Sunny coast' }] }, card + ' South Sunny coast'],
  ['columns', { columns: [{ blocks }, [{ type: 'list', items: ['Pebbles'] }]] }, 'Columns ' + nested + ' • Pebbles'],
  ['expandable', { summary: 'Map key', children: blocks }, 'Expandable Map key ' + nested],
  ['steps', { steps: [{ title: 'Climb', text: 'Go slowly', blocks }] }, 'Steps 1. Climb Go slowly ' + nested],
  ['tabs', { tabs: [{ label: 'Route', blocks }] }, 'Tabs Route ' + nested],
  ['toc', { items: [{ text: 'Cove', anchor: 'cove' }, { title: 'Port' }] }, 'Toc Cove → #cove Port'],
  ['gallery', { items: [media, { alt: 'Cliffs' }], caption: 'Walks' }, 'Gallery Carved door Winter cabin Cliffs Walks'],
];

for (const [type, data, expected] of cases) test(`Terminal keeps ${type} words in reading order`, () => {
  const page = { type: /** @type {const} */ ('section'), id: 'coast', blocks: [{ id: 'walk', type, ...data }] };
  for (const cols of [48, 80, 100, 120]) {
    const { panes, blocks } = project(page, { cols }, undefined);
    const frame = renderTuiFrame(panes, { cols });
    const lines = frame.split('\n');
    ok(lines.every(line => width(line) <= cols));
    equal(lines.slice(1, -1).map(line => line.slice(1, -1).trim()).filter(Boolean).join(' '), expected);
    equal(surfaceParity(page, cols).tui.state, 'matches');
    const lost = frame.replace(expected.split(' ').findLast(word => /[a-z0-9]/i.test(word)), '???');
    ok(validateTuiFrame(lost, cols, { blocks, focusId: 'walk' }).length);
  }
  const placed = createM1Page();
  placed.blocks = page.blocks;
  for (const frame of Object.values(placed.layout.frames)) frame.places = { walk: frame.places.h1 };
  const { tui } = buildSurfaceExport(placed, { tui: { cols: 80 } });
  equal(tui.frame, renderTuiFrame(project(placed, { cols: 80 }, undefined).panes));
});

test('Terminal keeps a card with only a picture before the next card’s title', () => {
  const page = { type: /** @type {const} */ ('section'), id: 'coast', blocks: [
    { id: 'hut', type: 'cards', items: [{ media }] },
    { id: 'two', type: 'cards', items: [{ media }, { title: 'Sunset' }] },
  ] };
  const frame = renderTuiFrame(project(page, { cols: 48 }, undefined).panes);
  match(frame, /Carved door.*Carved door.*Sunset/s);
  equal(frame.match(/Sunset/g)?.length, 1);
});

test('Terminal reports omitted nested words even when the frame agrees with its panes', () => {
  const page = { type: 'section', id: 'coast', blocks: [
    { id: 'extra', type: 'tabs', tabs: [{ label: 'Travel', blocks: [{ type: 'form', questions: [
      { prompt: 'Which crossing?' },
    ] }] }] },
  ] };
  const { tui } = surfaceParity(page, 48);
  equal(tui.state, 'differs');
  ok(tui.differences.some(d => d.blockId === 'extra' && /left out/i.test(d.message)));
});
