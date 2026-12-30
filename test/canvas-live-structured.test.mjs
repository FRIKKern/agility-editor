// Mount the real element in jsdom and parse /live separately. Each must match literal author content,
// including semantic order, header scopes, hrefs and image names. Mutate both copies to check the oracle.
// No browser layout, image loading, assistive speech or arbitrary combinations of nested kinds here.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { colour, ratio, SKINS } from './bark-colour.mjs';
import { validateSection } from '../src/model/place.js';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';

const media = { src: '/coast.png', alt: 'Coast at dawn', caption: 'First tide' };
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const blocks = [
  { type: 'card', slots: { title: 'Tides', body: 'Meet at dawn', media, action: { label: 'Read', href: '/read' } } },
  { type: 'columns', columns: [{ blocks: [paragraph('Early')] }, [paragraph('Late'), paragraph('Later')]] },
  { type: 'media', ...media },
  { type: 'table', head: ['Route', 'Hours'], headCol: true,
    rows: [[[{ type: 'text', value: 'Coast' }], 0], { cells: [{ text: 'Hill' }, { value: '4' }] }] },
  { type: 'card', body: 'Other', media },
  { type: 'card', slots: { title: [{ type: 'heading', text: 'Plan' }], body: [paragraph('Walk'), paragraph('Rest')],
    action: [{ type: 'action', label: 'Open', href: '/plan' }] } },
  { type: 'table', header: true, content: { rows: [['A', 'B'], ['', 'After blank']] } },
  { type: 'table', rows: [] },
].map((block, i) => ({ id: 'b' + i, ...block }));
const section = { id: 's', type: 'section', blocks, layout: { mode: 'place',
  grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true } }, relations: [] } };
assert.deepEqual(validateSection(section), []);

const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
for (const key of ['HTMLElement', 'customElements', 'document', 'window', 'CustomEvent', 'Node', 'Element', 'Event']) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, key);
  globalThis[key] = window[key];
  after(() => saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]);
}
await import('../src/element/bp-agility.js');
const host = document.createElement('bp-agility');
document.body.append(host);
host.section = section;
const live = new JSDOM(renderLive({ section }, 'wide')).window;
after(() => { host.remove(); live.close(); window.close(); });

const group = i => host.querySelector('[data-block-id=b' + i + ']');
const roots = i => [group(i).firstElementChild, live.document.querySelector('[data-block=b' + i + ']')];
const photo = ['figure', ['img', '/coast.png', 'Coast at dawn'], ['figcaption', 'First tide']];
const expected = [
  ['article', ['p', ['strong', 'Tides']], ['p', 'Meet at dawn'], photo, ['a', '/read', 'Read']],
  ['div', ['div', ['p', 'Early']], ['div', ['p', 'Late'], ['p', 'Later']]],
  ['div', photo],
  ['table', ['thead', ['tr', ['th', 'col', 'Route'], ['th', 'col', 'Hours']]],
    ['tbody', ['tr', ['th', 'row', 'Coast'], ['td', '0']], ['tr', ['th', 'row', 'Hill'], ['td', '4']]]],
  ['article', ['p', 'Other'], photo],
  ['article', ['p', ['strong', 'Plan']], ['p', 'Walk'], ['p', 'Rest'], ['a', '/plan', 'Open']],
  ['table', ['thead', ['tr', ['th', 'col', 'A'], ['th', 'col', 'B']]],
    ['tbody', ['tr', ['td'], ['td', 'After blank']]]],
];

function tree(node) {
  if (!node || node.nodeType === 3) return node?.textContent;
  const tag = node.localName;
  const attrs = { img: ['src', 'alt'], a: ['href'], th: ['scope'] }[tag] ?? [];
  return [tag, ...attrs.map(key => node.getAttribute(key)), ...Array.from(node.childNodes, tree)];
}

function check(i, nodes) {
  assert.deepEqual(nodes.map(tree), [expected[i], expected[i]]);
}

for (const i of expected.keys()) {
  test(blocks[i].type + ' b' + i + ' draws the structured fields on both surfaces', () => {
    check(i, roots(i));
  });
}

// Resolve the actual inline token pair in each tree. All fixture text inherits that pair, including anchors.
function checkInk(root) {
  const token = property => {
    const value = root.style.getPropertyValue(property);
    assert.match(value, /^var\(--[\w-]+\)$/);
    return value.slice(4, -1);
  };
  const ink = token('color'), paper = token('background-color');
  for (const child of root.querySelectorAll('*')) {
    assert.equal(child.style.background, '');
    assert.equal(child.style.backgroundColor, '');
    if (child.localName === 'a' || child.style.color) assert.equal(child.style.color, 'inherit');
  }
  assert.ok(SKINS.length);
  for (const scheme of ['light', 'dark']) {
    for (const skin of SKINS) {
      const r = ratio(colour(ink, skin, scheme), colour(paper, skin, scheme));
      assert.ok(r >= 7, skin + ' ' + scheme + ' ' + r);
    }
  }
}

test('both surfaces keep at least 7:1 in every skin and scheme', () => {
  for (const i of expected.keys()) {
    for (const node of roots(i)) checkInk(node);
  }
  const faint = roots(0)[0].cloneNode(true);
  faint.style.color = 'var(--ui-background)';
  assert.throws(() => checkInk(faint), assert.AssertionError);
});

function draw(t, inputs) {
  const extra = { ...section, blocks: inputs };
  assert.deepEqual(validateSection(extra), []);
  const editor = document.createElement('bp-agility');
  document.body.append(editor);
  editor.section = extra;
  const page = new JSDOM(renderLive({ section: extra }, 'wide')).window;
  t.after(() => { editor.remove(); page.close(); });
  return { editor, page };
}

test('a nested link stays a preview, a card keeps quoted text and omits a refused destination', t => {
  const inputs = [
    { id: 'link', type: 'columns', columns: [[{ type: 'link', label: 'Map', href: '/map' }]] },
    { id: 'quote', type: 'card', slots: { title: 'A "B" & <C>', action: { label: 'More', href: 'invalid' } } },
  ];
  const { editor, page } = draw(t, inputs);
  const preview = editor.querySelector('[data-block-id=link] a');
  assert.equal(preview.tabIndex, -1);
  assert.equal(preview.getAttribute('aria-disabled'), 'true');
  for (const type of ['mousedown', 'click', 'auxclick']) {
    assert.equal(preview.dispatchEvent(new window.MouseEvent(type, { cancelable: true })), false);
  }
  const target = page.document.querySelector('[data-block=link] a');
  assert.equal(target.tabIndex, 0);
  assert.deepEqual(tree(target), ['a', '/map', 'Map']);
  for (const root of [editor, page.document]) {
    const article = root.querySelector('[data-slot=agility-card]');
    assert.equal(article.getAttribute('aria-label'), 'A "B" & <C>');
    assert.deepEqual(tree(article), ['article', ['p', ['strong', 'A "B" & <C>']], ['p', 'More']]);
  }
});

function both(t, data) {
  const { editor, page } = draw(t, [{ id: 'sample', ...data }]);
  const group = editor.querySelector('[data-block-id=sample]');
  const note = document.getElementById(group.getAttribute('aria-describedby'))?.textContent;
  return { nodes: [group.firstElementChild, page.document.querySelector('[data-block=sample]')], note };
}

const run = value => ({ type: 'text', value });
const bound = value => ({ ...run(value), binding: { field: 'heading', mode: 'text', fallback: 'Fresh' } });

for (const [name, column, expected] of [
  ['empty header', { header: '', label: 'Route' }, 'Route'],
  ['stored words', { header: bound('Stale'), label: 'Route' }, 'Fresh'],
]) {
  test('table column with ' + name + ' uses the same visible and accessible words', t => {
    const { nodes, note } = both(t, { type: 'table', columns: [column], rows: [['Trip']] });
    for (const table of nodes) {
      assert.equal(table.querySelector('th[scope=col]').textContent, expected);
      assert.equal(table.getAttribute('aria-label'), expected);
      assert.doesNotMatch(table.outerHTML, /Stale/);
    }
    assert.equal(note, '1 of 1. ' + expected);
  });
}

test('table cells keep plain scalars while bound text nodes use their projected words', t => {
  const rows = [[{ value: 0, text: '' }, { value: false, content: [] }, { value: 'A', text: 'B' }, bound('Stale')]];
  const { nodes } = both(t, { type: 'table', rows });
  for (const table of nodes) {
    assert.deepEqual([...table.querySelectorAll('td')].map(td => td.textContent), ['0', 'false', 'A', 'Fresh']);
    assert.equal(table.getAttribute('aria-label'), '0');
  }
});

{
  const block = bound('Stale'), expected = 'Fresh';
  test('a column shows its text node as ' + expected, t => {
    const { nodes, note } = both(t, { type: 'columns', columns: [{ blocks: [block] }] });
    for (const column of nodes) {
      assert.equal(column.textContent, expected);
      assert.equal(column.getAttribute('aria-label'), expected);
    }
    assert.equal(note, '1 of 1. ' + expected);
  });
}
