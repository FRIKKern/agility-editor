import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createFindReplacePanel } from '../src/chrome/find-replace.js';
import { createController } from '../src/element/controller.js';
import { createM1Page } from '../src/model/m1-page.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';

function open(t, state) {
  const { window } = new JSDOM();
  t.after(() => window.close());
  Object.assign(globalThis, { DOMParser: window.DOMParser });
  const selected = [], writes = [];
  const { panel, sync } = createFindReplacePanel(window.document, {
    onSelectBlock: id => selected.push(id), onOps: ops => writes.push(ops),
  });
  sync(state);
  const edit = (name, value) => {
    const input = panel.querySelector('input[name=' + name + ']');
    input.value = value;
    input.dispatchEvent(new window.Event('input'));
  };
  return { panel, writes, edit, sync, find(word) {
    selected.length = 0;
    edit('find', word);
    for (const button of panel.querySelectorAll('li [data-slot=button]')) button.click();
    const status = panel.querySelector('[aria-live]').textContent;
    return [status.split('.')[0], ...selected];
  } };
}

const run = value => [{ type: 'text', value }];
const child = text => ({ type: 'paragraph', text });
const link = { href: '/secret', label: 'Passage' };
const photo = { src: '/secret.jpg', caption: 'Harbour' };
const samples = {
  action: link, button: link, link,
  callout: { text: '', content: 'Kiln', title: 'Heat' },
  card: { slots: { title: 'Showroom', action: link } },
  cards: { items: [{ title: 'Stoneware' }] },
  code: { code: 'Indigo' },
  columns: { columns: [{ blocks: [child('Potter')] }] },
  divider: {}, embed: { title: 'Workshop' },
  expandable: { summary: 'Hours', blocks: [{ ...child('Sundays'), id: 'secret' }] },
  eyebrow: { text: 'Studio' }, figure: photo,
  form: { questions: [{ type: 'select', prompt: 'Glaze', options: ['Cobalt', 'Amber'] }] },
  gallery: { items: [photo], caption: 'Coast' },
  heading: { heading: 'Market' }, hero: { heading: 'Welcome' }, image: photo,
  list: { items: ['Chalk', 'Sand'] }, media: photo,
  paragraph: { content: [...run('Two clay tiles'), { type: 'code', value: ' cooled' }] },
  pullquote: { content: run('Patience') }, quote: { text: '', content: 'Shaping' },
  'rich-text': { content: run('Porcelain') },
  steps: { steps: [{ title: 'Prepare', blocks: [child('Knead')] }] },
  table: { head: ['Price'], rows: [['Coins'], [425], ['Coins']] },
  tabs: { tabs: [{ label: 'Morning' }, { label: 'Evening', blocks: [child('Lantern')] }] },
  text: { value: 'Brush' }, toc: { items: [{ text: 'Overview', anchor: 'secret' }] },
  video: { src: '/secret.mp4', caption: 'secret' },
};

test('Find reaches the words in every catalog block in page order, including the closed tabs', t => {
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(TYPE_CONTRACTS).sort());
  const blocks = Object.entries(samples).map(([type, data], i) => ({ type, id: 'box' + i, ...data }));
  const section = { ...createM1Page(), blocks };
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  const page = renderPageShape({ id: 'pots', rev: 'a', draft: false, updatedAt: null, fields: [],
    sections: [section], readingOrder: blocks.map(b => b.id) });
  assert.equal(page.status, 200, JSON.stringify(page.findings));
  const view = JSDOM.fragment(page.html);
  const lines = [];
  const cells = view.querySelectorAll('[data-slot=agility-block]');
  assert.equal(cells.length, blocks.length);
  for (const [i, block] of cells.entries()) {
    const nodes = view.ownerDocument.createTreeWalker(block, 4);
    while (nodes.nextNode()) lines.push({ id: blocks[i].id, text: nodes.currentNode.data.toLowerCase() });
  }
  const words = new Set(lines.flatMap(({ text }) => text.match(/[a-z0-9]+/g) ?? []));
  for (const word of ['tiles', 'cooled', 'lantern', 'knead', 'potter', 'glaze', 'amber', 'coins', '425']) {
    assert.ok(words.has(word), word);
  }
  const before = structuredClone(section);
  const ui = open(t, { section });
  const errors = [];
  for (const word of words) {
    const hits = lines.flatMap(({ id, text }) => text.split(word).slice(1).map(() => id));
    const actual = ui.find(word);
    const wanted = [hits.length === 1 ? '1 match' : hits.length + ' matches', ...new Set(hits)];
    if (actual.join('|') !== wanted.join('|')) errors.push({ word, actual, wanted });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(ui.writes, []);
  assert.deepEqual(section, before);
});

test('Find skips addresses, stale words, field names and ids, even in the result label', t => {
  const section = { blocks: [
    { id: 'secret-id', type: 'tabs', tabs: [{ label: 'Evening', blocks: [child('Supper')] }] },
    { id: 'route', type: 'action', content: '/secret', binding: { field: 'secretPath', fallback: '/secret' } },
    { id: 'fare', type: 'link', label: 'Reserve', binding: { field: 'secretPath', mode: 'link' } },
    { id: 'time', type: 'heading', heading: 'secret', binding: { field: 'secretTime' } },
    { id: 'toc', type: 'toc', depth: 1, items: [{ text: 'secret', level: 2 }] },
  ] };
  const ui = open(t, { doc: { section, doc: { secretPath: '/secret', secretTime: 'Supper' },
    schema: { fields: [{ name: 'secretPath', type: 'url' }, { name: 'secretTime', type: 'text' }] } } });
  assert.deepEqual(ui.find('secret'), ['No matches']);
  assert.deepEqual(ui.find('Reserve'), ['1 match', 'fare']);
  assert.deepEqual(ui.find('Supper'), ['2 matches', 'secret-id', 'time']);
  assert.doesNotMatch(ui.panel.querySelector('ul').textContent, /secret/);
});

test('a word across inline runs belongs to one paragraph, with no match across table cells', t => {
  const ui = open(t, { section: { blocks: [
    { id: 'p', type: 'paragraph', content: [...run('Stone'), { type: 'code', value: 'ware & <clay>' }] },
    { id: 't', type: 'table', rows: [['Stone', 'ware']] },
  ] } });
  assert.deepEqual(ui.find('stoneware & <clay>'), ['1 match', 'p']);
  assert.deepEqual(ui.find('Stoneware'), ['1 match', 'p']);
});

test('Replace all leaves new matches and unshown stored words alone', t => {
  const ui = open(t, { section: { blocks: [
    { id: 't', type: 'table', rows: [['Clay']] },
    { id: 'p', type: 'paragraph', content: run('Clay') },
    { id: 'h', type: 'heading', heading: 'Hall', label: 'Clay' },
    { id: 'a', ...child('Clay') },
  ] } });
  ui.edit('replace', 'Slate');
  assert.deepEqual(ui.find('Clay'), ['3 matches', 't', 'p', 'a']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, [[{ op: 'patch-block', id: 'a', patch: { text: 'Slate' } }]]);
});

test('a hidden stored match cannot stand in for a visible cell with the same word', t => {
  const ui = open(t, { section: { blocks: [
    { id: 'rates', type: 'table', caption: 'Slate', rows: [['Slate']] },
  ] } });
  ui.edit('replace', 'Quartz');
  assert.deepEqual(ui.find('Slate'), ['1 match', 'rates']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, []);
  assert.match(ui.panel.querySelector('[aria-live]').textContent, /cannot be replaced/);
});

test('Find selects picture descriptions and one Undo restores both', t => {
  const blocks = ['image', 'figure'].map(type => ({ id: type, type, src: '/a.jpg', alt: 'Rose' }));
  const section = { ...createM1Page(), blocks };
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  const idle = () => {};
  const editor = createController({ getFrame: () => 'wide', isReadOnly: () => false, onRender: idle,
    onSyncChrome: idle, onSyncSelection: idle, onFocusSelected: idle, onEmit: idle });
  editor.setSection(section);
  const ui = open(t, { section });
  assert.deepEqual(ui.find('Rose'), ['2 matches', 'image', 'figure']);
  ui.edit('replace', 'Fern');
  ui.panel.querySelector('[data-slot=button]').click();
  assert.equal(editor.apply(ui.writes[0], 'Replace all'), true);
  assert.deepEqual(editor.section.blocks, blocks.map(b => ({ ...b, alt: 'Fern' })));
  editor.undo();
  assert.deepEqual(editor.section.blocks, blocks);
});

test('nested descriptions count once, including a refused picture, without exposing the source', t => {
  const alt = 'Rose & "<bud>"';
  const blocks = ['columns', 'steps', 'tabs'].map(type => ({ id: type, type, [type]: [{ title: 'Day',
    label: 'Day', blocks: [{ type: 'figure', src: '/secret.jpg', alt },
      { type: 'image', src: 'javascript:secret', alt }] }] }));
  const ui = open(t, { section: { blocks } });
  assert.deepEqual(ui.find(alt), ['6 matches', 'columns', 'steps', 'tabs']);
  assert.deepEqual(ui.find('secret'), ['No matches']);
});

test('Find includes the name read before an address without counting the address twice', t => {
  const href = 'https://garden.example';
  const ui = open(t, { section: { blocks: [{ id: 'go', type: 'action', text: href, href, label: 'Rose' }] } });
  assert.deepEqual(ui.find('Rose'), ['1 match', 'go']);
  assert.deepEqual(ui.find('garden'), ['1 match', 'go']);
});

test('Find includes a table name read aloud, but leaves out a missing picture on a page', t => {
  const tail = ' Summer'.repeat(10) + ' Fares';
  const ui = open(t, { section: { ...createM1Page(), blocks: [
    { id: 't', type: 'table', caption: 'Fares' + tail, rows: [['Coins']] },
    { id: 'p', type: 'image', alt: 'Fares' },
  ] } });
  assert.deepEqual(ui.find('Fares'), ['1 match', 't']);
  ui.edit('replace', 'Tolls');
  ui.panel.querySelector('[data-slot=button]').click();
  assert.equal(ui.writes[0][0].patch.caption, 'Tolls' + tail);
});

for (const readonly of [true, false]) test('a matching bound address leaves its label editable, readonly=' + readonly, t => {
  const action = { id: 'go', type: 'action', label: 'Rose', binding: { field: 'url', mode: 'link' } };
  const ui = open(t, { doc: { section: { blocks: [action] }, doc: { url: '/rose' },
    schema: { fields: [{ name: 'url', type: 'url', readonly }] } } });
  ui.edit('replace', 'Fern');
  assert.deepEqual(ui.find('Rose'), ['1 match', 'go']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, [[{ op: 'patch-block', id: 'go', patch: { label: 'Fern' } }]]);
  assert.equal(ui.panel.querySelector('[aria-live]').textContent, '1 match.');
});

test('Replace all writes the visible words and leaves matching labels alone, even inside an item', t => {
  const ui = open(t, { section: { blocks: [
    { id: 'p', type: 'paragraph', text: 'Rose garden', label: 'Rose' },
    { id: 'l', type: 'list', items: [{ text: 'Rose', label: 'Rose' }] },
  ] } });
  ui.edit('replace', 'Fern');
  assert.deepEqual(ui.find('Rose'), ['2 matches', 'p', 'l']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, [[
    { op: 'patch-block', id: 'p', patch: { text: 'Fern garden' } },
    { op: 'patch-block', id: 'l', patch: { items: [{ text: 'Fern', label: 'Rose' }] } },
  ]]);
});

test('a card title can still change when the same words in its action cannot', t => {
  const action = { href: '/garden', label: 'Rose' };
  const ui = open(t, { section: { blocks: [
    { id: 'c', type: 'card', slots: { title: 'ROSE', action } },
  ] } });
  ui.edit('replace', 'Fern');
  assert.deepEqual(ui.find('Rose'), ['2 matches', 'c']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, [[{ op: 'patch-block', id: 'c', patch: { slots: { title: 'Fern', action } } }]]);
  assert.equal(ui.panel.querySelector('[aria-live]').textContent, '2 matches. Some matches cannot be replaced.');
});

test('removing a word still works when the list trims the space after it', t => {
  const ui = open(t, { section: { blocks: [
    { id: 'l', type: 'list', items: ['Rose bed', 'Rose bush'] },
  ] } });
  assert.deepEqual(ui.find('Rose'), ['2 matches', 'l']);
  ui.panel.querySelector('[data-slot=button]').click();
  assert.deepEqual(ui.writes, [[{ op: 'patch-block', id: 'l', patch: { items: [' bed', ' bush'] } }]]);
});
