import assert from 'node:assert/strict';
import test from 'node:test';
import { actionDestination, PAGE_TOP } from './tui-destination.js';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

/** A pane row at the pane's one indent; the focused pane's sides are heavy. */
const asciiRow = (content, cols = 80, side = '│') => `${side} ${('  ' + content).padEnd(cols - 4)} ${side}`;
const focusRow = (content) => asciiRow(content, 80, '┃');

test('action, link and button panes show only safe destinations on a row under the label', () => {
  const cases = [
    ['action', '#s2', '#s2'], ['link', '/guide', '/guide'],
    ['button', 'https://example.test/docs', 'https://example.test/docs'],
    ['action', ' JaVaScRiPt:alert(1) ', ''], ['link', '//example.test/docs', ''],
    ['button', '  ', ''], ['action', undefined, ''], ['link', '/bad\u202epath', ''],
    ['link', '/guide\u200bpath', ''], ['action', '/guide\u00adpath', ''],
  ];
  const panes = cases.map(([type, href], i) => ({ id: `link-${i}`, title: 'Open the guide', type, href }));
  const frame = renderTuiFrame(panes);
  const blocks = panes.map(({ id, type, title: label }, i) => ({ id, type, label, destination: cases[i][2] }));
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks }), []);
  assert.deepEqual(frame.split('\n').filter((row) => /^[│┃] {3}→/u.test(row)).map((row) => row.slice(4, -2).trimEnd()),
    ['→ #s2', '→ /guide', '→ https://example.test/docs']);
  assert.ok(frame.includes(focusRow('[ Open the guide ]') + '\n' + focusRow('→ #s2')), 'an action is a button');
  assert.ok(frame.includes(asciiRow('Open the guide') + '\n' + asciiRow('→ /guide')), 'a link is not');
  assert.doesNotMatch(frame, /javascript:/i);
});

test('wraps the entire destination within the pane at every preview width and flags a lost destination', () => {
  const href = '/guide/' + 'wide-path-'.repeat(25) + '?view=all#trail';
  const block = { id: 'guide', type: 'action', label: 'Open the guide', href };
  const spec = { blocks: [{ id: block.id, type: block.type, label: block.label, destination: href }] };
  for (const cols of [80, 100, 120]) {
    const frame = renderTuiFrame([{ id: block.id, block }], { cols });
    assert.ok(frame.split('\n').every((line) => line.length === cols));
    assert.ok(frame.split('\n').some((line) => line.startsWith('┃   → /guide/')));
    assert.deepEqual(validateTuiFrame(frame, cols, spec), []);
    const dropped = renderTuiFrame([{ id: block.id, block: { ...block, href: '' } }], { cols });
    assert.deepEqual(validateTuiFrame(dropped, cols, spec),
      [{ code: 'destination', path: 'guide', message: 'Link destination is missing or incomplete.' }]);
  }
});

test('an action is framed like a submit, and a link to the section root reads "top of page", never its id', () => {
  const panes = [{ id: 'top', type: 'action', title: 'Return to the top', href: '#s1' },
    { id: 'more', type: 'button', title: 'Learn more', href: 'https://example.com/start' },
    { id: 'draft', type: 'action', title: 'Learn more', href: '#' }];
  const destinations = [PAGE_TOP, 'https://example.com/start', PAGE_TOP];
  const blocks = panes.map(({ id, type, title: label }, i) => ({ id, type, label, destination: destinations[i] }));
  for (const cols of [80, 100, 120]) {
    const frame = renderTuiFrame(panes, { cols, sectionId: 's1' });
    assert.doesNotMatch(frame, /#s1/);
    const rows = frame.split('\n').map((row) => row.slice(4, -2).trimEnd()).filter((row) => /^[[→]/u.test(row));
    assert.deepEqual(rows, ['[ Return to the top ]', '→ top of page', '[ Learn more ]',
      '→ https://example.com/start', '[ Learn more ]', '→ top of page']);
    assert.deepEqual(validateTuiFrame(frame, cols, { blocks }), [], `${cols}`);
    const bare = renderTuiFrame(panes, { cols });
    assert.deepEqual(validateTuiFrame(bare, cols, { blocks }).map(({ path }) => path), ['top'],
      'without the section, the root link is not drawn as the page top');
  }
  assert.equal(actionDestination({ type: 'action', href: '#s1' }, 's1'), PAGE_TOP);
  assert.equal(actionDestination({ type: 'action', href: '#s1' }, ''), '#s1');
});
