import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const asciiRow = (content, cols = 80) => `│ ${content.padEnd(cols - 4)} │`;

test('action, link and button panes show only safe destinations on a row under the label', () => {
  const cases = [
    ['action', '#s1', '#s1'], ['link', '/guide', '/guide'],
    ['button', 'https://example.test/docs', 'https://example.test/docs'],
    ['action', ' JaVaScRiPt:alert(1) ', ''], ['link', '//example.test/docs', ''],
    ['button', '  ', ''], ['action', undefined, ''], ['link', '/bad\u202epath', ''],
    ['link', '/guide\u200bpath', ''], ['action', '/guide\u00adpath', ''],
  ];
  const panes = cases.map(([type, href], i) => ({ id: `link-${i}`, title: 'Open the guide', type, href }));
  const frame = renderTuiFrame(panes);
  const blocks = panes.map(({ id, title: label }, i) => ({ id, label, destination: cases[i][2] }));
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks }), []);
  assert.deepEqual(frame.split('\n').filter((row) => row.startsWith('│ →')).map((row) => row.slice(2, -2).trimEnd()),
    ['→ #s1', '→ /guide', '→ https://example.test/docs']);
  assert.ok(frame.includes(asciiRow('  Open the guide') + '\n' + asciiRow('→ #s1')));
  assert.doesNotMatch(frame, /javascript:/i);
});

test('wraps the entire destination within the pane at every preview width and flags a lost destination', () => {
  const href = '/guide/' + 'wide-path-'.repeat(25) + '?view=all#trail';
  const block = { id: 'guide', type: 'action', label: 'Open the guide', href };
  const spec = { blocks: [{ id: block.id, label: block.label, destination: href }] };
  for (const cols of [80, 100, 120]) {
    const frame = renderTuiFrame([{ id: block.id, block }], { cols });
    assert.ok(frame.split('\n').every((line) => line.length === cols));
    assert.ok(frame.split('\n').some((line) => line.startsWith('│ → /guide/')));
    assert.deepEqual(validateTuiFrame(frame, cols, spec), []);
    const dropped = renderTuiFrame([{ id: block.id, block: { ...block, href: '' } }], { cols });
    assert.deepEqual(validateTuiFrame(dropped, cols, spec),
      [{ code: 'destination', path: 'guide', message: 'Link destination is missing or incomplete.' }]);
  }
});
