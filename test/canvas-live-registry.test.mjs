// One synthetic section, one example per registered kind. In jsdom compare the wide proof canvas and /live
// with each other and with literal reading-order runs, including alt text. Pin the six catalog trees as well.
// This checks DOM content, not pixel layout, visibility, keyboard interaction or every possible field combination.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { validateSection } from '../src/model/place.js';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';

const child = id => ({ type: 'paragraph', id, text: 'Body of ' + id });
const image = { src: '/shore.png', alt: 'Shore' };
const examples = {
  action: { label: 'Open', href: '/open' },
  button: { label: 'Start', href: '/start' },
  callout: { title: 'Remember', text: 'Bring water' },
  // These generic prose examples carry the same words in their plain fallback and structured field.
  card: { text: 'North', slots: { body: 'North' } },
  cards: { items: [{ title: 'Day one', body: 'Arrival' }, { title: 'Day two', body: 'Hike' }] },
  code: { text: 'a < b' },
  columns: { text: 'Body of column', columns: [{ blocks: [child('column')] }] },
  divider: {},
  embed: { title: 'Route', target: '/map' },
  expandable: { summary: 'Shipping', open: true, blocks: [child('parcel')] },
  eyebrow: { text: 'News' },
  figure: { ...image, caption: 'Low tide' },
  form: { title: 'Join', questions: [{ id: 'q', type: 'text', prompt: 'Which trail?' }] },
  gallery: { items: [image], caption: 'Coast' },
  heading: { heading: 'Trails & paths', level: 1 },
  hero: { heading: 'The hills', level: 2 },
  image,
  link: { label: 'Details', href: '/more' },
  list: { ordered: true, items: ['Boots', 'Map'] },
  media: { ...image, text: 'Beach', caption: 'Beach' },
  paragraph: { content: [{ text: 'Peak ', marks: ['strong'] }, { text: 'to sea' }] },
  pullquote: { content: [{ type: 'text', value: 'Keep going' }] },
  quote: { text: 'Turn left', attribution: 'Guide' },
  'rich-text': { text: 'A short walk' },
  steps: { steps: [{ title: 'First', blocks: [child('step')] }] },
  table: { text: 'Noon', rows: [['Noon']] },
  tabs: { tabs: [{ label: 'Arrival', blocks: [child('tab'), { id: 'empty', type: 'steps', steps: [] }] }] },
  text: { text: 'By the river' },
  toc: { items: [{ text: 'Overview', level: 1, anchor: 'heading' }] },
  video: { src: '/trail.mp4' },
};

// Independent of both renderers, so the same lost or repeated words on both surfaces still fail.
const expected = {
  action: ['Open'], button: ['Start'], callout: ['Remember', 'Bring water'], card: ['North'],
  cards: ['Day one', 'Arrival', 'Day two', 'Hike'], code: ['a < b'], columns: ['Body of column'],
  divider: [], embed: ['Route'], expandable: ['Shipping', 'Body of parcel'], eyebrow: ['News'],
  figure: ['Shore', 'Low tide'],
  form: ['Join', 'Which trail?', '—', 'Submit',
    'This form is a preview and can’t be sent yet: nothing collects its answers.'],
  gallery: ['Shore', 'Coast'], heading: ['Trails & paths'], hero: ['The hills'], image: ['Shore'],
  link: ['Details'], list: ['Boots', 'Map'], media: ['Beach'], paragraph: ['Peak to sea'],
  pullquote: ['Keep going'], quote: ['Turn left', '— Guide'], 'rich-text': ['A short walk'],
  steps: ['First', 'Body of step'], table: ['Noon'], tabs: ['Arrival', 'Body of tab'], text: ['By the river'],
  toc: ['Overview'], video: [],
};

const catalog = {
  expandable: ['details', ['summary', 'Shipping'], ['p', 'Body of parcel']],
  gallery: ['figure', ['ul', ['li', ['figure', ['img', 'Shore']]]], ['figcaption', 'Coast']],
  pullquote: ['blockquote', ['p', 'Keep going']],
  steps: ['ol', ['li', ['p', ['strong', 'First']], ['p', 'Body of step']]],
  tabs: ['div', ['details', ['summary', 'Arrival'], ['p', 'Body of tab']]],
  toc: ['nav', ['ul', ['li', ['a', 'Overview']]]],
};

function runs(tree) {
  return typeof tree === 'string' ? [tree] : tree.slice(1).flatMap(runs);
}

// Compare the ordered reader content, ignoring styles, editor controls and the preview submit's button vs span.
function content(node) {
  if (node.nodeType === 3) return node.textContent;
  const tag = node.dataset.slot === 'agility-form-submit' ? 'submit' : node.localName;
  if (tag === 'img') return ['img', node.getAttribute('alt')];
  return [tag, ...Array.from(node.childNodes, content)];
}

test('canvas and /live keep the same block order, structure and reader words across the registry', t => {
  const types = Object.keys(TYPE_CONTRACTS);
  assert.ok(types.length);
  assert.deepEqual(types.toSorted(), Object.keys(examples).sort());
  assert.deepEqual(types.toSorted(), Object.keys(expected).sort());
  const section = {
    id: 'story', type: 'section', blocks: types.map(type => ({ id: type, type, ...examples[type] })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true } }, relations: [] },
  };
  assert.deepEqual(validateSection(section), []);
  const { window } = new JSDOM(renderLive({ section }, 'wide'));
  t.after(() => window.close());
  const { document } = window;
  const canvas = document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
  for (const handle of canvas.querySelectorAll('[data-resize]')) handle.remove();
  const live = [...document.querySelectorAll('main[data-live] [data-slot="agility-block"]')];
  assert.deepEqual([...canvas.children].map(tile => tile.dataset.blockId), types);
  // The live reader intentionally leaves video cells empty (reader-words.js).
  assert.deepEqual(live.map(tile => tile.querySelector('[data-block]')?.dataset.block),
    types.map(type => type === 'video' ? undefined : type));
  const mismatches = [];
  for (const [i, type] of types.entries()) {
    const tile = canvas.children[i];
    if (type === 'video') {
      assert.equal(live[i].childNodes.length, 0);
      assert.deepEqual(runs(content(tile.firstElementChild)), expected.video);
      continue;
    }
    assert.equal(tile.childNodes.length, 1, type);
    assert.equal(live[i].childNodes.length, 1, type);
    const drawn = content(tile.firstElementChild), published = content(live[i].firstElementChild);
    if (!isDeepStrictEqual(drawn, published) || !isDeepStrictEqual(runs(published), expected[type])
      || (Object.hasOwn(catalog, type) && !isDeepStrictEqual(published, catalog[type]))) {
      mismatches.push({ type, drawn, published, expected: catalog[type] ?? expected[type] });
    }
  }
  assert.deepEqual(mismatches, []);
});
