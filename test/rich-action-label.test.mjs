// Render a validated section through the jsdom canvas and /live, then compare each with literal text,
// names and destinations. Covers saved binding fallbacks and omissions. No live data fetch, browser
// navigation, pixel measurements, assistive speech, mail or terminal rendering.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { blockLabel, canvasLabel } from '../src/model/block-name.js';
import { validateSection } from '../src/model/place.js';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';

function surfaces(t, blocks) {
  const section = { id: 'story', type: 'section', blocks, layout: { mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true } }, relations: [] } };
  assert.deepEqual(validateSection(section), []);
  const before = structuredClone(section);
  const { window } = new JSDOM(renderLive({ section }, 'wide'));
  t.after(() => window.close());
  const canvas = window.document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
  assert.deepEqual(section, before);
  return [canvas, window.document.querySelector('main[data-live]')];
}

const run = value => ({ type: 'text', value });
const action = { id: 'go', type: 'action', href: '/trail', label: { content: [run('Visit')] } };
const links = root => [...root.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);

test('a typed action keeps a nested rich label on the canvas and /live', t => {
  const roots = surfaces(t, [action]);
  for (const root of roots) assert.deepEqual(links(root), [['Visit', '/trail']]);
  assert.equal(roots[0].querySelector('[data-block-id=go]').getAttribute('aria-label'), 'Action: Visit');
  assert.equal(blockLabel(action), 'Visit');
  assert.deepEqual(auditUniversalA11y({ blocks: [action] }).issues, []);
});

test('legacy action text wins over a rich label in all names as well as both links', t => {
  const earlier = { ...action, text: 'Earlier' };
  const [canvas, live] = surfaces(t, [earlier]);
  for (const root of [canvas, live]) assert.deepEqual(links(root), [['Earlier', '/trail']]);
  assert.deepEqual([canvas.querySelector('[data-block-id=go]').getAttribute('aria-label'),
    blockLabel(earlier), live.ownerDocument.title], ['Action: Earlier', 'Earlier', 'Earlier']);
});

test('a hidden rich label cannot name a control whose legacy text is blank', t => {
  const blank = { ...action, text: '' };
  const [canvas, live] = surfaces(t, [blank]);
  assert.doesNotMatch(canvas.textContent, /Visit/);
  assert.deepEqual(links(live), []);
  assert.deepEqual(auditUniversalA11y({ blocks: [blank] }).issues.map(i => i.code), ['unlabelled-control']);
});

test('a typed action can be named solely by a fallback inside a paragraph inside its label', t => {
  const content = [{ ...run(''), binding: { field: 'public', mode: 'text', fallback: 'Fresh' } }];
  const label = { blocks: [{ type: 'paragraph', content }] };
  const roots = surfaces(t, [{ ...action, label }]);
  for (const root of roots) assert.deepEqual(links(root), [['Fresh', '/trail']]);
  assert.equal(roots[0].querySelector('[data-block-id=go]').getAttribute('aria-label'), 'Action: Fresh');
});

const label = { blocks: [{ type: 'paragraph', content: [
  { ...run('Private'), binding: { field: 'secret', mode: 'text' } },
  { ...run(''), binding: { field: 'first', mode: 'text', fallback: 'Visit ' } },
  { ...run('Stale'), binding: { field: 'place', mode: 'rich', fallback: '<Bay> & pier' } },
] }] };

test('nested actions survive reader projection with escaped fallback words and the reader URL', t => {
  const kept = { ...action, label, binding: { field: 'url', mode: 'link', fallback: '/new' } };
  const missing = { ...action, id: 'missing', binding: { field: 'url', mode: 'link' } };
  const unsafe = { ...action, id: 'unsafe', href: 'javascript:bad' };
  const empty = { ...action, id: 'empty', label: [run('  ')] };
  const detail = { type: 'expandable', id: 'more', summary: 'Info', open: true,
    blocks: [kept, missing, unsafe, empty] };
  for (const root of surfaces(t, [detail])) {
    assert.deepEqual(links(root), [['Visit <Bay> & pier', '/new']]);
    assert.equal(root.querySelector('details a').childElementCount, 0);
    assert.doesNotMatch(root.innerHTML, /Private|Stale|javascript:bad|\/trail/);
  }
});

test('an omitted run supplies neither visible nor accessible words', t => {
  const blank = { ...action, label: [label.blocks[0].content[0]] };
  const [canvas, live] = surfaces(t, [blank]);
  assert.deepEqual(links(live), []);
  assert.doesNotMatch(canvas.innerHTML + live.innerHTML, /Private/);
  assert.deepEqual(auditUniversalA11y({ blocks: [blank] }).issues.map(i => i.code), ['unlabelled-control']);
});

test('marked runs keep spacing, and plain labels and legacy text retain their precedence', t => {
  const marked = [{ ...run('Take '), marks: ['em'] }, run('part')];
  const blocks = [
    { ...action, label: marked },
    { ...action, type: 'button', id: 'b', label: { runs: marked } },
    { ...action, type: 'link', id: 'l', label: { inline: marked } },
    { ...action, id: 'plain', label: 'Original' },
    { ...action, id: 'legacy', text: 'Earlier' },
  ];
  for (const root of surfaces(t, blocks)) {
    const expected = ['Take part', 'Take part', 'Take part', 'Original', 'Earlier'];
    assert.deepEqual(links(root).map(([words]) => words), expected);
  }
});

test('only own label data supplies action words and unrelated blocks retain their names', () => {
  const inherited = Object.create({ text: 'Inherited' });
  const hidden = { get text() { assert.fail('read an accessor'); } };
  const block = { ...action, label: [inherited, hidden, run('Public')] };
  assert.equal(canvasLabel(block), 'Public');
  assert.equal(canvasLabel({ ...block, type: 'paragraph' }), 'Paragraph');
});
