import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBlockValue } from '../model/binding.js';
import { createM1Page } from '../model/m1-page.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @typedef {Record<string, unknown>} Rec */
/** A record's slot, read as a record. @param {unknown} value @param {string} key @returns {Rec} */
const at = (value, key) => /** @type {Rec} */ (/** @type {Rec} */ (value)[key]);
/** A record's slot, read as a list of records. @param {unknown} value @param {string} key */
const items = (value, key) => /** @type {Rec[]} */ (/** @type {Rec} */ (value)[key]);

function fixture() {
  return {
    title: 'Trail guide',
    sections: [{
      id: 'start', role: 'banner',
      layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: {
        map: { area: [1, 1, 4, 8], focal: [0.3, 0.6] }, title: { area: [4, 1, 6, 8] },
      } } } },
      blocks: [
        { id: 'title', type: 'heading', level: 1, heading: 'Trail guide', text: 'Older copy',
          binding: { field: 'story.title', mode: 'text', fallback: 'Trail notes' } },
        { id: 'map', type: 'figure', src: '/trail.png', alt: 'A trail beside the creek',
          caption: 'Route sketch', width: 640, height: 480, binding: { field: 'story.map', mode: 'media' } },
        { id: 'guide', type: 'button', text: 'Trail details', url: './details?view=compact#route',
          binding: { field: 'story.link', mode: 'link', fallback: '#route-details' } },
      ],
    }, {
      id: 'details', type: 'section', blocks: [
        { id: 'route', type: 'rich-text', binding: { field: 'story.body', mode: 'rich' }, content: {
          title: 'Route details', blocks: [
            { id: 'steps', type: 'text', text: 'Follow the ridge.' },
            { id: 'turn', type: 'paragraph', content: [{ type: 'link', href: '../turn', text: 'Turn here' }] },
          ],
        } },
      ],
    }],
    schema: { type: 'page', fields: [
      { name: 'story.title', type: 'string', title: 'Title', key: 'title', required: true, default: 'Trail notes' },
      { name: 'story.map', type: 'image', title: 'Map' },
      { name: 'story.link', type: 'url', title: 'Link', default: '/details' },
      { name: 'story.body', type: 'portableDoc', title: 'Body' },
      { name: 'published', type: 'boolean', title: 'Published' },
      { name: 'distance', type: 'number', title: 'Distance', constraints: { min: 0, max: 30 } },
      { name: 'note', type: 'text', title: 'Note' },
      { name: 'summary', type: 'text', title: 'Summary' },
    ] },
    doc: { story: {
      title: 'Creek trail', map: { src: '/creek.png', alt: 'Trail bend', caption: 'Map of the bend' },
      link: '/guide?view=compact#route', body: { blocks: [{ id: 'copy', type: 'paragraph', text: 'Creek trail' }] },
    }, published: false, distance: 0, note: '', summary: null },
    surfaces: { web: { frame: 'wide' }, email: { preheader: 'Walk the ridge' }, tui: { columns: 80 } },
  };
}

test('exports PortableDoc reader slots in authored order across section and rich content boundaries', () => {
  const source = fixture();
  const portable = toPortableDoc(source);
  assert.deepEqual(items(portable, 'blocks').map(({ type, id }) => [type, id]),
    [['section', 'start'], ['section', 'details']]);
  assert.deepEqual(portable.blocks[0].blocks.map(({ id }) => id), ['title', 'map', 'guide']);
  const [title, map, action] = portable.blocks[0].blocks;
  assert.equal(title.text, 'Trail guide');
  assert.equal(title.level, 1);
  assert.deepEqual(map.child, { type: 'image', src: '/trail.png', alt: 'A trail beside the creek',
    width: 640, height: 480 });
  assert.equal(map.caption, 'Route sketch');
  assert.deepEqual([action.type, action.label, action.href], [
    'action', 'Trail details', './details?view=compact#route',
  ]);
  const [rich] = portable.blocks[1].blocks;
  assert.equal(rich.type, 'section');
  assert.deepEqual(rich.blocks.map(({ id, type }) => [id, type]), [['steps', 'paragraph'], ['turn', 'paragraph']]);
  assert.deepEqual(rich.blocks[1].content, [{ type: 'link', href: '../turn', text: 'Turn here' }]);
  assert.deepEqual(portable.blocks[0].layout, source.sections[0].layout);
  assert.equal(Object.hasOwn(portable, 'sections'), false);
});

test('round-trips nested field values, schema constraints, bindings, and Tier-1 metadata through JSON', () => {
  const source = fixture();
  const canonical = toPortableDoc(source);
  assert.deepEqual(canonical.fields, source.doc);
  assert.deepEqual(canonical.schema, source.schema);
  assert.deepEqual(canonical.surfaces, source.surfaces);
  const restored = fromPortableDoc(JSON.parse(JSON.stringify(canonical)));
  assert.equal(resolveBlockValue(restored.sections[0].blocks[0], at(restored, 'doc')), 'Creek trail');
  assert.deepEqual(restored, source);
  delete restored.doc.story.title;
  const title = /** @type {import('../model/binding.js').BindingBlock} */ (restored.sections[0].blocks[0]);
  assert.equal(resolveBlockValue(title, restored.doc), 'Trail notes');
});

test('round-trips the existing starting section and local binding state', () => {
  const section = createM1Page();
  const canonical = toPortableDoc(section);
  assert.equal(canonical.blocks[0].blocks[2].child.src, section.blocks[2].src);
  assert.deepEqual(fromPortableDoc(canonical), section);
  const state = { section, schema: { type: 'page', fields: [] }, doc: {}, readOnly: true };
  assert.deepEqual(fromPortableDoc(toPortableDoc(state)), state);
});

test('imports a native PortableDoc payload and emits the same document', () => {
  const portable = {
    title: 'Notes', meta: { edition: 2 }, fields: { title: 'Route notes' },
    blocks: [
      { type: 'heading', id: 'heading', level: 2, text: 'Route notes' },
      { type: 'section', id: 'photos', blocks: [{ type: 'figure', caption: 'Creek',
        child: { type: 'image', src: '/creek.png', alt: '' } }] },
      { type: 'action', href: '#photos', label: 'Photos' },
      { type: 'paragraph', content: [{ type: 'text', text: 'Go to the creek.' }] },
    ],
  };
  const agility = fromPortableDoc(portable);
  assert.deepEqual(agility.doc, portable.fields);
  assert.deepEqual(toPortableDoc(agility), portable);
});

test('projects media from content and preserves authored blank alt text', () => {
  const source = { blocks: [
    { type: 'image', id: 'route', alt: '', content: { src: '/route.png', alt: 'Other copy', caption: 'Route' } },
    { type: 'figure', id: 'creek', src: '/creek.png', caption: 'Creek', child: { alt: 'Water on stone' } },
  ] };
  const payload = toPortableDoc(source);
  assert.deepEqual(items(payload, 'blocks').map(({ src, alt, caption }) => ({ src, alt, caption })), [
    { src: '/route.png', alt: '', caption: 'Route' }, { src: '/creek.png', alt: undefined, caption: 'Creek' },
  ]);
  const { agilityBridge: _restore, ...child } = payload.blocks[1].child;
  assert.deepEqual(child, { type: 'image', src: '/creek.png', alt: 'Water on stone' });
  assert.deepEqual(fromPortableDoc(payload), source);
});

test('keeps safe targets byte for byte, including block links and marked inline links', () => {
  for (const href of ['https://example.invalid/A%20B', 'tel:+10000000000', '#route', '?view=1', './route', '/route']) {
    const source = { blocks: [{ type: 'link', id: 'jump', href, text: 'Jump' }, {
      type: 'paragraph', content: [{ type: 'text', text: 'Jump', marks: [{ type: 'link', attrs: { href } }] }],
    }] };
    const payload = toPortableDoc(source);
    assert.equal(payload.blocks[0].href, href);
    assert.equal(payload.blocks[1].content[0].marks[0].attrs.href, href);
    assert.deepEqual(fromPortableDoc(payload), source);
  }
});

test('refuses unsafe links during export and import, even inside marks', () => {
  for (const href of ['javascript:alert(1)', 'data:text/html,unsafe', '//other.invalid/path', '/\\bad', 'x\t:y']) {
    for (const convert of [toPortableDoc, fromPortableDoc]) {
      assert.throws(() => convert({ blocks: [{ type: 'action', href }] }), { path: 'blocks[0].href' });
      const content = [{ type: 'text', text: 'Jump', marks: [{ type: 'link', attrs: { href } }] }];
      assert.throws(() => convert({ blocks: [{ type: 'paragraph', content }] }),
        { path: 'blocks[0].content[0].marks[0].attrs.href' });
    }
  }
});

test('applies the link rules to field values, defaults, and binding fallbacks', () => {
  const canonical = toPortableDoc(fixture());
  at(at(canonical, 'fields'), 'story').link = '//elsewhere.invalid/details';
  assert.throws(() => fromPortableDoc(canonical), { path: 'fields.story.link' });
  const source = fixture();
  source.schema.fields[2].default = '//elsewhere.invalid/details';
  assert.throws(() => toPortableDoc(source), { path: 'schema.story.link.default' });
  source.schema.fields[2].default = '/details';
  source.sections[0].blocks[2].binding.fallback = 'javascript:alert(1)';
  assert.throws(() => toPortableDoc(source), { path: 'blocks[0].blocks[2].binding.fallback' });
});

test('refuses bad field paths, incompatible bindings, and mismatched values', () => {
  const source = fixture();
  const block = source.sections[0].blocks[0];
  block.binding.field = 'story.missing';
  assert.throws(() => toPortableDoc(source), { path: 'blocks[0].blocks[0].binding.field' });
  block.binding.field = 'story.__proto__';
  assert.throws(() => toPortableDoc(source), { path: 'blocks[0].blocks[0].binding' });
  block.binding.field = 'story.map';
  assert.throws(() => toPortableDoc(source), { path: 'blocks[0].blocks[0].binding' });
  block.binding.field = 'story.title';
  const payload = toPortableDoc(source);
  at(payload, 'fields').distance = '0';
  assert.throws(() => fromPortableDoc(payload), { path: 'fields.distance' });
});

test('rejects malformed roots and invalid restoration metadata', () => {
  assert.throws(() => toPortableDoc({ sections: [], blocks: [] }), { path: 'agility' });
  assert.throws(() => fromPortableDoc({ fields: {} }), { path: 'blocks' });
  assert.throws(() => fromPortableDoc({ blocks: [null] }), { path: 'blocks[0]' });
  assert.throws(() => fromPortableDoc({ blocks: [], agilityBridge: 'section' }), { path: 'blocks' });
  assert.throws(() => fromPortableDoc({ blocks: [{ type: 'section' }] }), { path: 'blocks[0].blocks' });
  const unsafe = JSON.parse('{"blocks":[{"type":"paragraph","agilityBridge":{"__proto__":[{}]}}]}');
  assert.throws(() => fromPortableDoc(unsafe), { path: 'blocks[0].agilityBridge.__proto__' });
});

test('copies both ways and refuses non-JSON data without invoking getters', () => {
  const source = fixture();
  const pristine = structuredClone(source);
  const canonical = toPortableDoc(source);
  const decoded = fromPortableDoc(canonical);
  decoded.sections[0].blocks[0].heading = 'New heading';
  at(at(decoded, 'surfaces'), 'email').preheader = 'New preheader';
  at(at(canonical, 'fields'), 'story').title = 'New title';
  assert.deepEqual(source, pristine);
  assert.equal(at(at(canonical, 'surfaces'), 'email').preheader, pristine.surfaces.email.preheader);
  let reads = 0;
  Object.defineProperty(source, 'danger', { enumerable: true, get() { reads++; return 'value'; } });
  assert.throws(() => toPortableDoc(source), { path: 'agility' });
  assert.equal(reads, 0);
  canonical.self = canonical;
  assert.throws(() => fromPortableDoc(canonical), { path: 'portable.self' });
});
