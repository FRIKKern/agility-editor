import assert from 'node:assert/strict';
import test from 'node:test';
import { validateBindings } from '../model/binding.js';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { instantiateTemplate, listBlockTemplates, outlineLevel } from './block-templates.js';

function emptyState() {
  const section = createM1Page();
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  return { section, doc: {}, schema: { type: 'page', fields: [] } };
}

/** @param {import('../model/types.js').Frame} frame */
function assertClear(frame) {
  const areas = Object.values(frame.places).map(({ area }) => area);
  for (const [index, [top, left, bottom, right]] of areas.entries()) {
    for (const [r0, c0, r1, c1] of areas.slice(index + 1)) {
      assert.ok(bottom <= r0 || r1 <= top || right <= c0 || c1 <= left, 'placed blocks are disjoint');
    }
  }
}

// The narrowest and the widest.
for (const [id, types] of /** @type {[string, string[]][]} */ ([['heading', ['heading']],
  ['three-columns', Array(3).fill(['figure', 'heading', 'paragraph']).flat()]])) {
  test(`${id} inserts its composition in both frames in reading order`, () => {
    const draft = emptyState();
    const plan = instantiateTemplate(id, draft);
    const { section, doc, schema } = plan.state;
    assert.deepEqual(section.blocks.map(({ type }) => type), types);
    assert.deepEqual(section.blocks.map(({ id }) => id), plan.blockIds);
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(validateBindings(section, doc, schema), []);
    for (const [name, frame] of Object.entries(section.layout.frames)) {
      const { rows, cols } = listBlockTemplates().find((each) => each.id === id).defaultSize[name];
      const areas = plan.blockIds.map((id) => frame.places[id].area);
      assert.equal(Math.max(...areas.map((area) => area[2])), rows + 1);
      assert.equal(Math.max(...areas.map((area) => area[3])), cols + 1);
      assertClear(frame);
      if (name === 'compact') {
        areas.forEach(([top, left, , right], i) => {
          assert.deepEqual([top, left, right], [i === 0 ? 1 : areas[i - 1][2], 1, frame.cols + 1]);
        });
      }
    }
  });
}

test('automatic placement can fill a clean gap and preserves effective fallback rows', () => {
  const draft = emptyState();
  draft.section.blocks.push({ id: 'edge', type: 'paragraph' }, { id: 'fallback', type: 'paragraph' });
  draft.section.layout.frames.wide.places.edge = { area: [1, 1, 6, 11], z: 7 };
  const side = instantiateTemplate('callout-card', draft);
  const second = instantiateTemplate('callout-card', side.state);
  const plan = instantiateTemplate('hero', second.state);
  const wide = plan.state.section.layout.frames.wide;
  assert.deepEqual(wide.places[side.blockIds[0]].area, [1, 11, 2, 25]);
  assert.deepEqual(wide.places[second.blockIds[0]].area, [2, 11, 3, 25], 'a second card stacks in the gap');
  assert.deepEqual(wide.places.fallback.area, [6, 1, 7, 25]);
  assert.deepEqual(wide.places[plan.blockIds[0]].area, [7, 1, 8, 21]);
  assert.deepEqual(wide.places.edge, draft.section.layout.frames.wide.places.edge);
  assertClear(wide);
});

test('IDs avoid nested blocks, existing values, schema path roots and dangling bindings', () => {
  const draft = emptyState();
  draft.section.blocks.push({
    id: 'last', type: 'figure', child: { id: 'form-group-form-1', type: 'image' },
    binding: { field: 'form-group-form-3' },
  });
  draft.doc['form-group-form-4'] = 'Existing value';
  draft.schema.fields.push({ name: 'form-group-form-2.detail', title: 'Detail', type: 'text' });
  const first = instantiateTemplate('form-group', draft);
  const second = instantiateTemplate('form-group', first.state);
  assert.deepEqual(first.blockIds, ['form-group-form-5']);
  assert.deepEqual(second.blockIds, ['form-group-form-6']);
  const blocks = second.state.section.blocks;
  assert.equal(new Set(blocks.map(({ id }) => id)).size, blocks.length);
  assert.deepEqual(second.state.schema, draft.schema, 'no template adds a document field');
  assert.equal(second.state.doc['form-group-form-4'], 'Existing value');
  assert.notEqual(blocks.at(-1).questions[0].id, blocks.at(-2).questions[0].id);
});

test('UNDO-1 provides one complete inverse for layout and blocks', () => {
  const before = { ...emptyState(), section: createM1Page() };
  const { state, inverse } = instantiateTemplate('form-group', before);
  assert.notDeepEqual(state.section.layout, before.section.layout);
  assert.notDeepEqual(state.section.blocks, before.section.blocks);
  assert.deepEqual(inverse, before);
});

test('outlineLevel: 1 with no level-1 heading above, else a sibling of the nearest heading, never a second 1', () => {
  const h = (id, level) => ({ id, type: 'heading', heading: id, level });
  const p = { id: 'p', type: 'paragraph', text: 'Words' };
  assert.equal(outlineLevel([], -1), 1);
  assert.equal(outlineLevel([p], 0), 1);
  assert.equal(outlineLevel([h('a', 2), p], 1), 1);
  assert.equal(outlineLevel([h('a', 1), p], 1), 2);
  assert.equal(outlineLevel([h('a', 1), h('b', 2), p], 2), 2);
  assert.equal(outlineLevel([h('a', 1), h('b', 3), p], 2), 3);
  assert.equal(outlineLevel([h('a', 1), h('b', 3), p], 0), 2);
  assert.equal(outlineLevel([h('a', 1), h('b', 6)], 1), 6);
  assert.equal(outlineLevel([h('a', 1), { id: 'b', type: 'heading', heading: 'No level' }], 1), 2);
});
