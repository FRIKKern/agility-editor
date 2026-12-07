import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSurfaceParity } from './surface-parity.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */

function fixture() {
  /** @type {BindingBlock[]} */
  const intro = [
    { id: 'title', type: 'heading', level: 1, heading: 'Trail guide', binding: { field: 'hero.title' } },
    { id: 'guide', type: 'paragraph', text: 'Follow the ridge', label: 'Guide' },
    { id: 'map', type: 'figure', caption: 'Ridge map', child: { src: '/ridge.png', alt: 'Trail by the creek' },
      binding: { field: 'hero.map', mode: 'media' } },
  ];
  /** @type {BindingBlock[]} */
  const details = [
    { id: 'routes', type: 'heading', level: 2, heading: 'Routes' },
    { id: 'notes', type: 'rich-text', content: { blocks: [{ type: 'text', text: 'Cross at the bridge' }] } },
  ];
  const web = { blocks: [
    { type: 'section', blocks: intro, layout: { frames: { wide: { places: {
      guide: { area: [1, 1, 2, 3] }, title: { area: [2, 1, 3, 3] },
    } } } } },
    { type: 'section', blocks: details },
  ] };
  const target = { blocks: structuredClone([...intro, ...details]) };
  return { web, target };
}

test('Mail and TUI preserve fields, headings and block order', () => {
  const { web, target } = fixture();
  const before = structuredClone({ web, target });
  const mail = auditSurfaceParity(web, 'mail', target);
  assert.deepEqual(mail, {
    ok: true, surface: 'mail', issues: [],
    metrics: { webBlocks: 5, targetBlocks: 5, matchedBlocks: 5, boundFields: 2, preservedFields: 2, headings: 2 },
  });
  assert.deepEqual({ web, target }, before);

  const tui = structuredClone(target);
  tui.blocks[2] = {
    id: 'map', type: 'media-fallback', fallback: 'Ridge map. Trail by the creek.',
    binding: { field: 'hero.map', mode: 'media' },
  };
  tui.blocks[3] = { id: 'routes', type: 'heading', text: 'Routes' }; // The model's default level is 2.
  assert.deepEqual(auditSurfaceParity(web, 'tui', tui), { ...mail, surface: 'tui' });
});

for (const [fault, plant, code] of /** @type {[string, (block: BindingBlock) => void, string][]} */ ([
  ['dropped binding', (block) => { delete block.binding; }, 'binding-missing'],
  ['renamed field', (block) => { block.binding.field = 'hero.Title'; }, 'binding-field'],
  ['changed mode', (block) => { block.binding.mode = 'rich'; }, 'binding-mode'],
])) {
  test(fault, () => {
    const { web, target } = fixture();
    plant(target.blocks[0]);
    const result = auditSurfaceParity(web, 'mail', target);
    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.map((issue) => issue.code), [code]);
    assert.equal(result.metrics.boundFields, 2);
    assert.equal(result.metrics.preservedFields, 1);
    assert.deepEqual(auditSurfaceParity(web, 'mail', target), result);
  });
}

test('an exact field name still needs every original attachment', () => {
  const { web, target } = fixture();
  web.blocks[1].blocks[0].binding = { field: 'hero.title' };
  const result = auditSurfaceParity(web, 'tui', target);
  assert.deepEqual(result.issues.map(({ code }) => code), ['binding-missing']);
  assert.equal(result.metrics.boundFields, 2);
  assert.equal(result.metrics.preservedFields, 1);
});

test('the schema resolves an omitted mode on a block that accepts text and rich content', () => {
  const { web, target } = fixture();
  web.blocks[0].blocks[1].binding = { field: 'guide' };
  target.blocks[1].binding = { field: 'guide', mode: 'text' };
  assert.deepEqual(auditSurfaceParity(web, 'mail', target).issues.map(({ code }) => code), ['binding-mode']);

  /** @type {DocSchema} */
  const schema = { type: 'page', fields: [
    { name: 'hero.title', type: 'string', title: 'Title' },
    { name: 'hero.map', type: 'image', title: 'Map' },
    { name: 'guide', type: 'text', title: 'Guide' },
  ] };
  assert.equal(auditSurfaceParity(web, 'mail', target, { schema }).ok, true);
  schema.fields[2].type = 'portableDoc';
  assert.deepEqual(auditSurfaceParity(web, 'mail', target, { schema }).issues.map(({ code }) => code),
    ['binding-mode']);
});

test('blank projected heading fails even when unused text is present', () => {
  const { web, target } = fixture();
  Object.assign(target.blocks[3], { heading: ' \t', text: 'Unused copy' });
  const result = auditSurfaceParity(web, 'mail', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code }) => code), ['heading-empty', 'text-erased']);
});

test('a heading jump across sections fails', () => {
  const { web, target } = fixture();
  target.blocks[3].level = 3;
  const result = auditSurfaceParity(web, 'tui', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code, path }) => ({ code, path })), [
    { code: 'heading-skip', path: 'target.blocks[3].level' },
  ]);
});

test('plain text cannot replace heading semantics', () => {
  const { web, target } = fixture();
  target.blocks[3] = { id: 'routes', type: 'paragraph', text: 'Routes' };
  assert.deepEqual(auditSurfaceParity(web, 'tui', target).issues.map(({ code }) => code), ['heading-missing']);
});

test('reading order uses the Web block sequence across section boundaries', () => {
  const { web, target } = fixture();
  const [title, guide, map, routes, notes] = target.blocks;
  target.blocks = [title, guide, routes, map, notes];
  const result = auditSurfaceParity(web, 'mail', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code, path }) => ({ code, path })), [
    { code: 'reading-order', path: 'target.blocks[3]' },
  ]);
});

test('missing, orphaned and duplicate block IDs fail', () => {
  const { web, target } = fixture();
  target.blocks[1].id = 'other';
  target.blocks.push(target.blocks[0]);
  const result = auditSurfaceParity(web, 'tui', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code }) => code), ['duplicate-block', 'orphan-block', 'missing-block']);
  assert.equal(result.metrics.matchedBlocks, 4);
});

test('a missing bound block loses its field', () => {
  const { web, target } = fixture();
  target.blocks.splice(2, 1);
  const result = auditSurfaceParity(web, 'mail', target);
  assert.deepEqual(result.issues.map(({ code }) => code), ['missing-block', 'binding-missing']);
  assert.equal(result.metrics.preservedFields, 1);
});

test('an editor label and empty rich content cannot conceal erased Web text', () => {
  const { web, target } = fixture();
  delete target.blocks[1].text;
  target.blocks[4].content = { blocks: [{ type: 'text', text: ' \n ' }] };
  const result = auditSurfaceParity(web, 'tui', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code, path }) => ({ code, path })), [
    { code: 'text-erased', path: 'target.blocks[1]' },
    { code: 'text-erased', path: 'target.blocks[4]' },
  ]);
});

test('a media source and caption cannot conceal a missing alt or fallback', () => {
  const { web, target } = fixture();
  target.blocks[2].child = { src: '/ridge.png', alt: '  ' };
  target.blocks[2].fallback = '';
  const result = auditSurfaceParity(web, 'mail', target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code }) => code), ['media-fallback']);
});

test('a media conversion must emit an explicit descriptor', () => {
  const { web, target } = fixture();
  target.blocks[2] = {
    id: 'map', type: 'media-fallback', text: 'Ridge map', binding: { field: 'hero.map', mode: 'media' },
  };
  assert.deepEqual(auditSurfaceParity(web, 'tui', target).issues.map(({ code }) => code), ['media-fallback']);
});

test('empty or malformed evidence and unsupported surfaces fail closed', () => {
  const { web, target } = fixture();
  assert.equal(auditSurfaceParity({ blocks: [] }, 'mail', { blocks: [] }).ok, false);
  assert.equal(auditSurfaceParity(web, 'mail', {}).ok, false);
  assert.equal(auditSurfaceParity(web, 'paper', target).ok, false);
});
