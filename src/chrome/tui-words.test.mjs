import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { width } from '../ops/tui-cells.js';
import { paneDetail, renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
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
const body = { blocks: [{ type: 'paragraph', text: 'Pine' }, { type: 'paragraph', text: 'Oak' }] };
const list = { type: 'list', items: [{ text: [{ text: 'South', href: '/hill' }] }] };

/** @type {[string, object, string, string?][]} */
const cases = [
  ['toc', { items: [{ href: '/hill' }] }, 'Toc → /hill', 'Terminal keeps a bare contents destination once'],
  ['gallery', { slots: { title: 'Ice' } }, 'Ice', 'Terminal keeps a stored gallery slot title'],
  ['code', { slots: { title: 'Flake' } }, 'Flake', 'Terminal keeps a stored code slot title'],
  ['cards', { items: [{ title: 'Hill', body: { blocks: [{ type: 'text', value: 'Mint' }] } }] },
    'Hill Mint', 'Terminal keeps a card body with a text value'],
  ['gallery', { label: 'Field', items: [{ alt: 'Sky' }] }, 'Field Sky', 'Terminal keeps a gallery label'],
  ['cards', { title: 'Hill', slots: { body } }, 'Hill Pine Oak', 'Terminal keeps a collection title once'],
  ['cards', { items: [{ body: { blocks: [{ type: 'paragraph', text: '' }, ...body.blocks] } }, { title: 'Fir' }] },
    'Pine Oak Fir', 'Terminal keeps card order after a blank paragraph'],
  ['cards', { items: [{ slots: { body } }] }, 'Pine Oak', 'Terminal keeps an untitled card body once'],
  ['code', { text: 'rose\nlily' }, 'Code rose lily', 'Terminal keeps code from text once'],
  ['code', { code: 'Iris', text: 'Old' }, 'Code Iris', 'Terminal keeps the active code field'],
  ['text', { text: 'Hill', content: 'Old' }, 'Hill', 'Terminal keeps the active text field'],
  ['text', { title: 'North', text: 'North' }, 'North', 'Terminal keeps text with an unused title'],
  ['gallery', { title: 'Frost', text: 'Unused', items: [{ alt: 'Ice' }] }, 'Frost Ice',
    'Terminal keeps a gallery title in export'],
  ['text', { text: 'North', href: '/unused' }, 'North', 'Terminal keeps text with an inert href'],
  ['table', { columns: [{ label: 'Town', value: 'town_id' }] }, 'Table | Town |',
    'Terminal keeps the visible column label'],
  ['hero', { heading: 'Wind', title: 'Unused', text: 'East', slots: { body: 'Fallback' } },
    'Wind East', 'Terminal keeps the visible hero heading and introduction'],
  ['tabs', { tabs: [{ label: 'Go', blocks: [{ type: 'text', text: 'Path', href: '/unused' },
    { type: 'link', label: 'Up', title: 'Old', href: '/top' }] }] },
    'Tabs Go Path Up → /top', 'Terminal keeps active nested fields'],
  ['tabs', { tabs: [{ label: 'Find', blocks: [{ type: 'link', title: 'North', href: '/go' }] }] },
    'Tabs Find North → /go', 'Terminal keeps a nested link title'],
  ['columns', { columns: [{ blocks: [list] }] }, 'Columns • South /hill', 'Terminal keeps a nested list destination'],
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

for (const [type, data, expected, name] of cases) test(name ?? `Terminal keeps ${type} words in reading order`, () => {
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

test('Terminal skips a shared empty card tree in under a second', t => {
  /** @type {any} */ let child = { type: 'paragraph', text: '' };
  for (let i = 0; i < 20; i++) child = { type: 'expandable', text: '', children: [child, child] };
  const block = { id: 'hut', type: 'cards', slots: { body: { blocks: [child] } } };
  const start = performance.now();
  const { panes } = project({ type: 'section', id: 'coast', blocks: [block] }, { cols: 80 }, undefined);
  const ms = performance.now() - start;
  t.diagnostic(`20 levels took ${ms.toFixed(2)} ms`);
  equal(panes.length, 0);
  ok(ms < 1000, `expected under 1000 ms, took ${ms.toFixed(2)} ms`);
});

test('Terminal keeps a shared paragraph in both columns', () => {
  const shared = { type: 'paragraph', text: [{ text: 'Mint', href: '/hill' }] };
  const block = { type: 'columns', columns: [[shared], [shared]] };
  equal(paneDetail({ block, title: '' }).join(' '), 'Mint /hill Mint /hill');
});

for (const type of ['card', 'cards']) test(`Terminal skips shared marks in ${type} in under a second`, t => {
  /** @type {any[]} */ let marks = [];
  for (let i = 0; i < 29; i++) marks = [marks, marks];
  const body = { blocks: [{ type: 'paragraph', text: '', marks }] };
  const block = { id: 'hut', type, ...(type === 'card' ? { body } : { items: [{ body }] }) };
  const start = performance.now();
  const { panes } = project({ type: 'section', id: 'coast', blocks: [block] }, { cols: 80 }, undefined);
  const ms = performance.now() - start;
  t.diagnostic(`29 levels took ${ms.toFixed(2)} ms`);
  equal(panes.length, type === 'card' ? 1 : 0);
  if (type === 'card') equal(panes[0].title, 'Card');
  ok(ms < 1000, `expected under 1000 ms, took ${ms.toFixed(2)} ms`);
});

test('Terminal exports a form introduction once', () => {
  const page = createM1Page();
  page.blocks = [{ id: 'walk', type: 'form', text: 'Hill' }];
  for (const frame of Object.values(page.layout.frames)) frame.places = { walk: frame.places.h1 };
  const { tui } = buildSurfaceExport(page, { tui: { cols: 80 } });
  equal(tui.frame.match(/Hill/g)?.length, 1);
});

for (const prompt of ['1.', 'Step', 'Steps', 'Start', '→', '•', '|', 'Which crossing?']) {
  test(`Terminal reports the missing question “${prompt}”`, () => {
    const blocks = [
      { type: 'form', questions: [{ prompt }] }, { type: 'link', title: 'North', href: '/go' },
      { type: 'list', items: ['Path'] }, { type: 'table', rows: [['Trail']] },
    ];
    const block = { id: 'walk', type: 'steps', steps: [{ title: 'Start', blocks }] };
    const { tui } = surfaceParity({ type: 'section', id: 'coast', blocks: [block] }, 48);
    equal(tui.state, 'differs');
    ok(tui.differences.some(d => d.blockId === 'walk' && /left out/i.test(d.message)));
  });
}

test('Terminal ignores a card body superseded by text', () => {
  const block = { id: 'walk', type: 'cards', items: [{ text: 'Sky', body: 'Old' }] };
  equal(surfaceParity({ type: 'section', id: 'coast', blocks: [block] }, 80).tui.state, 'matches');
});

for (const prompt of ['Which crossing?', 'Tab', 'Tabs']) test(`Terminal reports missing “${prompt}”`, () => {
  const page = { type: 'section', id: 'coast', blocks: [
    { id: 'extra', type: 'tabs', tabs: [{ label: 'Ask', blocks: [{ type: 'form', questions: [{ prompt }] }] }] },
  ] };
  const { tui } = surfaceParity(page, 48);
  equal(tui.state, 'differs');
  ok(tui.differences.some(d => d.blockId === 'extra' && /left out/i.test(d.message)));
});
