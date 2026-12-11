// Terminal's own hierarchy (decision 0008, Stage 2): a heading underlined by its level, focus as the pane's heavy
// border, and every row at one indent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const nodes = Object.freeze([
  Object.freeze({ id: 'intro', type: 'heading', title: 'Explore the valley', fieldKey: 'hero.title' }),
  Object.freeze({ id: 'route', type: 'figure', title: 'Trail map', fieldKey: 'hero.map',
    fallback: Object.freeze({ kind: 'media', alt: 'A footpath beside the river' }) }),
]);
const expected = {
  focusId: 'route',
  blocks: [
    { id: 'intro', type: 'heading', fieldKey: 'hero.title', label: 'Explore the valley' },
    { id: 'route', fieldKey: 'hero.map', figure: true, alt: 'A footpath beside the river' },
  ],
};

test('a heading is underlined by its level, as wide as its words', () => {
  const heading = (id, level, words) => ({ id, type: 'heading', title: words, block: { id, type: 'heading', level } });
  const input = [heading('a', 1, 'Welcome'), heading('b', 2, 'Plans'), heading('c', 3, 'Small print'),
    heading('d', 6, 'Notes'), heading('e', 9, 'Odd'), heading('f', undefined, 'Plain')];
  const frame = renderTuiFrame(input, { cols: 40 });
  const rows = frame.split('\n').filter((line) => /^[│┃] {3}[═─┄·~^]/u.test(line))
    .map((line) => line.slice(4, -2).trim());
  assert.deepEqual(rows, ['═══════', '─────', '┄┄┄┄┄┄┄┄┄┄┄', '^^^^^', '───', '─────']);
  const blocks = input.map(({ id, title: label, block }) => ({ id, type: 'heading', level: block.level, label }));
  assert.deepEqual(validateTuiFrame(frame, 40, { blocks }), []);
  const wrong = blocks.map((block, i) => (i === 0 ? { ...block, level: 2 } : block));
  assert.deepEqual(validateTuiFrame(frame, 40, { blocks: wrong }).map(({ code, path }) => `${code}:${path}`),
    ['heading:a']);
  const long = renderTuiFrame([heading('g', 1, 'A heading long enough to wrap in this pane')], { cols: 30 });
  assert.deepEqual(long.split('\n').slice(1, -1).map((line) => line.slice(4, -2).trimEnd()),
    ['A heading long enough to', 'wrap in this pane', '═'.repeat(24)], 'the rule spans the widest row');
  assert.deepEqual(validateTuiFrame(long, 30, {
    blocks: [{ id: 'g', type: 'heading', level: 1, label: 'A heading long enough to wrap in this pane' }],
  }), []);
});

test('focus is the pane\'s heavy border, never a row of its own', () => {
  const frame = renderTuiFrame(nodes, { focusId: 'route' });
  const [first, second] = frame.split(/(?<=[┘┛])\n/u);
  assert.ok(first.startsWith('┌') && first.endsWith('┘') && !first.includes('┃'));
  assert.ok(second.startsWith('┏') && second.endsWith('┛'));
  assert.ok(second.split('\n').slice(1, -1).every((line) => line.startsWith('┃ ') && line.endsWith(' ┃')));
  assert.ok(!frame.includes('[focus]'));
  assert.deepEqual(validateTuiFrame(frame, 80, expected), []);
  assert.deepEqual(validateTuiFrame(frame, 80, { ...expected, focusId: 'intro' })
    .map(({ code, path }) => `${code}:${path}`), ['focus:intro', 'focus:route']);
});

test('every row starts at one indent: text, figure, link, list, form and callout rows', () => {
  const input = [
    { id: 'p', type: 'paragraph', title: 'Words' },
    { id: 'f', type: 'figure', title: 'Caption', fallback: { kind: 'media', alt: 'A picture' } },
    { id: 'l', type: 'link', title: 'Read more', href: '/more' },
    { id: 'n', type: 'list', title: '', block: { id: 'n', type: 'list', items: ['First', 'Second'] } },
    { id: 'c', type: 'callout', title: 'Note', block: { id: 'c', type: 'callout', title: 'Note', text: 'Body' } },
  ];
  const rows = renderTuiFrame(input).split('\n').filter((line) => /^[│┃]/u.test(line))
    .map((line) => line.slice(2, -2).trimEnd()).filter(Boolean);
  assert.deepEqual(rows, ['  Words', '  [image: A picture]', '  Caption', '  Read more', '  → /more',
    '  • First', '  • Second', '  ▌ Note', '  ▌', '  ▌ Body']);
});
