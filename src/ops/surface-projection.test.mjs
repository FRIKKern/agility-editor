import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { projectTier1Surfaces } from './surface-projection.js';

const surfaces = ['web', 'email', 'tui'];
const page = (...blocks) => ({ id: 'story', blocks });
const block = (id, type = 'paragraph', properties = {}) => ({ id, type, ...properties });
const binding = (field, options = {}) => ({ field, ...options });

test('projects every authored block in the same order at both stages', () => {
  const section = createM1Page();
  const doc = { id: 'story', sections: [section, { id: 'closing', blocks: [
    block('details', 'section', { blocks: [block('extra', 'paragraph', { text: 'More details' })] }),
  ] }] };
  const expectedIds = [...section.blocks.map(({ id }) => id), 'details', 'extra'];
  const projection = projectTier1Surfaces(doc);
  for (const [stage, number] of [[projection.stage1, 1], [projection.stage2, 2]]) {
    assert.deepEqual(Object.keys(stage), surfaces);
    for (const surface of surfaces) {
      assert.equal(stage[surface].stage, number);
      assert.equal(stage[surface].surface, surface);
      assert.deepEqual(stage[surface].readingOrder, expectedIds);
      assert.deepEqual(stage[surface].blocks.map(({ id }) => id), expectedIds);
    }
  }
  assert.deepEqual(projection.doc, doc);
  assert.equal(projection.stage1.web.blocks[0].block.level, 1);
  assert.deepEqual(surfaces.map((surface) => projection.stage1[surface].layoutMode),
    ['freeform-grid', 'linear-flow', 'cell-grid']);
  assert.notEqual(projection.stage1.web, projection.stage2.web);
  assert.equal(projection.stage1.web.blocks, projection.stage2.web.blocks);
});

test('resolves live fields, binding fallbacks and authored values once for all surfaces', () => {
  const doc = page(
    block('lead', 'heading', { heading: 'Draft heading', binding: binding('story.headline') }),
    block('body', 'paragraph', { content: 'Draft content', binding: binding('story.body', { mode: 'rich' }) }),
    block('image', 'figure', { src: '/draft.png', binding: binding('story.cover') }),
    block('link', 'action', { href: '/draft', label: 'Visit', binding: binding('story.destination') }),
    block('cards', 'cards', { slots: {
      title: { binding: binding('story.title', { fallback: 'Fallback title' }) },
      body: { text: 'Local body', binding: binding('story.description') },
      media: { src: '/local.png', alt: 'Local view', binding: binding('story.local', { mode: 'media' }) },
      caption: { binding: binding('story.caption') },
      action: { label: 'Action label', href: '/local', binding: binding('story.action') },
      badge: { binding: binding('story.count', { mode: 'value' }) },
      items: [{ body: { binding: binding('story.available', { mode: 'value' }) } }],
    } }),
  );
  const body = { blocks: [{ type: 'paragraph', content: ['A ', { text: 'trail' }] }] };
  const cover = { src: '/trail.png', alt: 'A trail' };
  const values = { story: { headline: '', body, cover, count: 0, available: false, title: null } };
  const { stage1, stage2 } = projectTier1Surfaces(doc, values);
  const slots = (entry) => entry.bindings.map(({ slot, field, value }) => [slot, field, value]);
  const summary = stage1.web.blocks.map(slots);
  assert.deepEqual(summary, [
    [['title', 'story.headline', '']], [['body', 'story.body', body]], [['media', 'story.cover', cover]],
    [['action', 'story.destination', '/draft']], [
      ['title', 'story.title', 'Fallback title'], ['body', 'story.description', 'Local body'],
      ['media', 'story.local', { src: '/local.png', alt: 'Local view' }], ['caption', 'story.caption', null],
      ['action', 'story.action', '/local'], ['badge', 'story.count', 0], ['items[0].body', 'story.available', false],
    ],
  ]);
  for (const stage of [stage1, stage2]) for (const surface of surfaces) {
    assert.deepEqual(stage[surface].blocks.map(slots), summary);
    assert.equal(stage[surface].blocks[4].bindings[0].fallback, 'Fallback title');
    assert.equal(stage[surface].blocks[4].bindings[5].mode, 'value');
  }
  assert.equal(stage1.web.blocks[0].semantics.ariaRole, 'heading');
  assert.equal(stage1.email.blocks[3].semantics.semanticRole, 'link');
  assert.equal(stage1.tui.blocks[3].semantics.focusRole, 'link');
});

test('records concrete embed and table fallbacks while keeping canonical data available', () => {
  const doc = page(
    block('overview', 'interactive-embed', { src: '/draft', title: 'Route overview',
      binding: binding('story.embed', { mode: 'link' }) }),
    block('details', 'embed', { src: 'javascript:run()', caption: 'Route details' }),
    block('stops', 'layout-table', { rows: [['Draft row']], binding: binding('story.stops') }),
  );
  const values = { story: { embed: '/trail', stops: { headers: ['Stop', 'Distance'],
    rows: [['Höhe', 2], { cells: [{ text: 'A|B' }, '3\nkm'] }] } } };
  const first = projectTier1Surfaces(doc, values);
  assert.deepEqual(projectTier1Surfaces(doc, values), first);
  for (const stage of [first.stage1, first.stage2]) {
    const { web, email, tui } = stage;
    assert.deepEqual(web.adaptations, []);
    assert.deepEqual(web.blocks.map(({ presentation }) => presentation.kind), ['interactive-embed', 'embed',
      'layout-table']);
    for (const view of [email, tui]) {
      assert.deepEqual(view.blocks[0].presentation, { kind: 'link', href: '/trail', title: 'Route overview' });
      assert.deepEqual(view.blocks[1].presentation, { kind: 'card', title: 'Route details' });
      assert.deepEqual(view.blocks.map(({ block }) => block), doc.blocks);
      assert.ok(view.adaptations.every(({ reason }) => reason.length > 0));
      assert.deepEqual(view.adaptations.slice(0, 2).map(({ blockId, from, to }) => [blockId, from, to]),
        [['overview', 'interactive-embed', 'link'], ['details', 'embed', 'card']]);
    }
    assert.equal(email.adaptations.length, 2);
    assert.deepEqual(tui.adaptations.map(({ blockId, to }) => [blockId, to]),
      [['overview', 'link'], ['details', 'card'], ['stops', 'ascii-summary']]);
    assert.deepEqual(tui.blocks[2].presentation.lines,
      ['| Stop | Distance |', '| H\\u{f6}he | 2 |', '| A\\|B | 3\\u{a}km |']);
    assert.deepEqual(tui.blocks[2].bindings[0].value, values.story.stops);
  }
});

test('normalizes the mail alias and deduplicates requests in Tier-1 order', () => {
  const doc = page(block('intro'));
  const selected = projectTier1Surfaces(doc, {}, ['tui', 'mail', 'email', 'web']);
  assert.deepEqual(selected, projectTier1Surfaces(doc));
  assert.deepEqual(projectTier1Surfaces(doc, {}, 'mail'), projectTier1Surfaces(doc, {}, 'email'));
  assert.deepEqual(Object.keys(projectTier1Surfaces(doc, {}, 'mail').stage2), ['email']);
  assert.throws(() => projectTier1Surfaces(doc, {}, 'print'), RangeError);
  assert.throws(() => projectTier1Surfaces(doc, {}, []), /Request at least one Tier-1 surface/);
});

test('freezes every returned record and array and detaches them from caller data', () => {
  const doc = page(block('grid', 'table', { rows: [[{ text: 'First stop' }]],
    binding: binding('detail') }));
  const values = { detail: { blocks: [{ text: 'Second stop' }] } };
  const projection = projectTier1Surfaces(doc, values);
  function checkFrozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.equal(Object.isFrozen(value), true);
    for (const child of Object.values(value)) checkFrozen(child);
  }
  checkFrozen(projection);
  doc.blocks[0].rows[0][0].text = 'Changed row';
  values.detail.blocks[0].text = 'Changed field';
  assert.equal(projection.stage1.tui.blocks[0].presentation.lines[0], '| First stop |');
  assert.deepEqual(projection.stage2.web.blocks[0].bindings[0].value, { blocks: [{ text: 'Second stop' }] });
});

test('rejects getters at document, block, binding, array and field paths without invoking them', () => {
  let calls = 0;
  const getter = (object, key) => Object.defineProperty(object, key, { enumerable: true, get() { calls++; } });
  const valid = page(block('intro', 'heading', { binding: binding('story.heading') }));
  for (const [doc, values, requested, path] of [
    [getter({}, 'blocks'), {}, surfaces, /doc\.blocks/],
    [page(getter({}, 'id')), {}, surfaces, /doc\.blocks\[0\]\.id/],
    [page(block('intro', 'heading', { binding: getter({}, 'field') })), {}, surfaces, /binding\.field/],
    [{ blocks: getter([block('intro')], '0') }, {}, surfaces, /doc\.blocks\[0\]/],
    [valid, { story: getter({}, 'heading') }, surfaces, /values\.story\.heading/],
    [valid, {}, getter(['web'], '0'), /surfaces\[0\]/],
    [valid, { story: { heading: { blocks: getter([null], '0') } } }, surfaces, /heading\.blocks\[0\]/],
  ]) {
    assert.throws(() => projectTier1Surfaces(doc, values, requested), path);
  }
  assert.equal(calls, 0);
});

test('accepts null-prototype data and rejects custom prototypes at any nesting level', () => {
  const plain = (properties) => Object.assign(Object.create(null), properties);
  const lead = { type: 'heading', id: 'intro', binding: plain({ field: 'story.heading' }) };
  const doc = plain({ blocks: [plain(lead)] });
  const values = plain({ story: plain({ heading: 'Live heading' }) });
  assert.equal(projectTier1Surfaces(doc, values).stage1.email.blocks[0].bindings[0].value, 'Live heading');
  const inherited = Object.create({ heading: 'Inherited heading' });
  class BlockList extends Array {}
  assert.throws(() => projectTier1Surfaces(Object.create(doc), values), /Expected acyclic plain data/);
  assert.throws(() => projectTier1Surfaces(doc, { story: inherited }), /values\.story/);
  assert.throws(() => projectTier1Surfaces(page(Object.create(lead)), values), /doc\.blocks\[0\]/);
  assert.throws(() => projectTier1Surfaces({ blocks: new BlockList(lead) }, values), /doc\.blocks/);
});

test('ignores inherited fields and block properties even on an ordinary object prototype', () => {
  const doc = page(block('intro', 'hero', { heading: 'Local heading', binding: binding('story.heading') }));
  Object.defineProperty(Object.prototype, 'heading', {
    configurable: true, get() { assert.fail('Inherited heading getter was invoked'); },
  });
  try {
    assert.equal(projectTier1Surfaces(doc, { story: {} }).stage1.web.blocks[0].bindings[0].value, 'Local heading');
  } finally {
    Reflect.deleteProperty(Object.prototype, 'heading');
  }
});

test('rejects sparse and disguised sparse arrays anywhere in the input', () => {
  const doc = page(block('intro', 'heading', { binding: binding('story.heading') }));
  const sparse = Array(2);
  sparse[1] = block('intro');
  const disguised = Object.assign(Array(1), { extra: block('intro') });
  assert.throws(() => projectTier1Surfaces({ blocks: sparse }), /Expected a dense array/);
  assert.throws(() => projectTier1Surfaces({ blocks: disguised }), /doc\.blocks\[0\]/);
  assert.throws(() => projectTier1Surfaces(doc, { story: { heading: Array(1) } }), /values\.story\.heading/);
  assert.throws(() => projectTier1Surfaces(doc, {}, Array(1)), /surfaces/);
});

test('rejects ambiguous identities, unsafe field paths and competing slot bindings', () => {
  const lead = block('intro', 'heading', { binding: binding('story.heading') });
  assert.throws(() => projectTier1Surfaces(page(lead, lead)), /unique block ID/);
  assert.throws(() => projectTier1Surfaces(page({ ...lead, binding: binding('story.__proto__.heading') })),
    /safe field path/);
  assert.throws(() => projectTier1Surfaces(page({ ...lead, binding: binding('story.heading', { mode: 'media' }) })),
    /Binding mode does not fit/);
  assert.throws(() => projectTier1Surfaces(page({ ...lead, slots: { title: { binding: binding('another') } } })),
    /Slot has two bindings/);
  const cyclic = page(lead);
  cyclic.meta = cyclic;
  assert.throws(() => projectTier1Surfaces(cyclic), /Expected acyclic plain data/);
});
