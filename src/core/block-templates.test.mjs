import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBlockValue, validateBindings } from '../model/binding.js';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { applyBindingOp } from '../ops/binding.js';
import { instantiateTemplate, listBlockTemplates } from './block-templates.js';

const expected = [
  ['heading', ['heading']],
  ['paragraph', ['paragraph']],
  ['image', ['figure']],
  ['quote', ['quote']],
  ['action', ['action']],
  ['hero', ['heading', 'paragraph', 'action']],
  ['split-feature', ['heading', 'paragraph', 'figure']],
  ['callout-card', ['callout']],
  ['metric-strip', ['callout', 'callout', 'callout']],
  ['list', ['list']],
  ['bound-form-group', ['heading', 'paragraph', 'form']],
];

function emptyState() {
  const section = createM1Page();
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  return { section, doc: {}, schema: { type: 'page', fields: [] } };
}

/** @template {object} T @param {T} source */
function deepFreeze(source) {
  for (const value of Object.values(source)) if (value && typeof value === 'object') deepFreeze(value);
  return Object.freeze(source);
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

test('lists five basics then six layouts with deeply read-only sizes, author hints and field schemas', () => {
  const catalog = listBlockTemplates();
  assert.deepEqual(catalog.map(({ id }) => id), expected.map(([id]) => id));
  assert.deepEqual(catalog.map(({ group }) => group), [...Array(5).fill('basics'), ...Array(6).fill('layouts')]);
  assert.strictEqual(listBlockTemplates(), catalog);
  assert.ok(Object.isFrozen(catalog));
  for (const metadata of catalog) {
    assert.ok(Object.isFrozen(metadata));
    assert.ok(metadata.keepTogether);
    assert.ok(['normal', 'high'].includes(metadata.priority));
    for (const size of Object.values(metadata.defaultSize)) {
      assert.ok(Object.isFrozen(size));
      assert.ok(Number.isInteger(size.rows) && size.rows > 0);
      assert.ok(Number.isInteger(size.cols) && size.cols > 0);
    }
  }
  assert.equal(catalog.filter(({ fields }) => fields).length, 1);
  const { fields } = catalog.at(-1);
  assert.ok(Object.isFrozen(fields));
  assert.ok(Object.isFrozen(fields[0]));
  assert.ok(Object.isFrozen(fields[0].field));
  assert.throws(() => { fields[0].field.name = 'other'; }, TypeError);
});

for (const [index, [id, types]] of expected.entries()) {
  test(`${id} inserts its composition in both frames in reading order`, () => {
    const draft = emptyState();
    const plan = instantiateTemplate(String(id), draft);
    const { section, doc, schema } = plan.state;
    assert.deepEqual(section.blocks.map(({ type }) => type), types);
    assert.deepEqual(section.blocks.map(({ id }) => id), plan.blockIds);
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(validateBindings(section, doc, schema), []);
    for (const [name, frame] of Object.entries(section.layout.frames)) {
      const { rows, cols } = listBlockTemplates()[index].defaultSize[name];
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

test('explicit grid coordinates use the selected viewport and the other frame finds its own slot', () => {
  const draft = emptyState();
  const phone = instantiateTemplate('split-feature', draft, { width: 360, row: 7, col: 1 });
  const desktop = instantiateTemplate('split-feature', draft, { width: 1440, row: 7, col: 3 });
  assert.equal(phone.frame, 'compact');
  assert.equal(desktop.frame, 'wide');
  const placements = (plan, frame) => plan.blockIds.map((id) =>
    plan.state.section.layout.frames[frame].places[id].area);
  assert.deepEqual(placements(phone, 'compact'), [[7, 1, 8, 9], [8, 1, 9, 9], [9, 1, 12, 9]]);
  assert.deepEqual(placements(desktop, 'wide'), [[7, 3, 8, 13], [8, 3, 9, 13], [7, 14, 10, 25]]);
  assert.deepEqual(placements(phone, 'wide')[0], [1, 1, 2, 11]);
  assert.deepEqual(placements(desktop, 'compact')[0], [1, 1, 2, 9]);
  assert.equal(instantiateTemplate('hero', draft, { width: 767 }).frame, 'compact');
  assert.equal(instantiateTemplate('hero', draft, { width: 768 }).frame, 'wide');
  assert.equal(instantiateTemplate('hero', draft, { width: 360, frame: 'wide' }).frame, 'wide');
});

test('repeated presets stack at the next clean row in each frame', () => {
  let draft = emptyState();
  for (let count = 0; count < 3; count++) {
    const plan = instantiateTemplate('hero', draft);
    for (const frame of Object.values(plan.state.section.layout.frames)) {
      assert.equal(frame.places[plan.blockIds[0]].area[0], count * 3 + 1);
      assertClear(frame);
    }
    draft = plan.state;
  }
  assert.equal(new Set(draft.section.blocks.map(({ id }) => id)).size, 9);
});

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

test('a derived frame is pinned on direct placement and keeps its previous suggestions', () => {
  const draft = { ...emptyState(), section: createM1Page() };
  delete draft.section.layout.frames.compact.places;
  const widePlan = instantiateTemplate('hero', draft, { frame: 'wide' });
  assert.equal(widePlan.state.section.layout.frames.compact.places, undefined);
  const plan = instantiateTemplate('hero', draft, { width: 360 });
  const { compact } = plan.state.section.layout.frames;
  assert.deepEqual(compact.places.h1.area, [1, 1, 4, 9]);
  assert.equal(compact.places[plan.blockIds[0]].area[0], 13);
  assertClear(compact);
  assert.equal(draft.section.layout.frames.compact.places, undefined);
});

test('IDs avoid nested blocks, existing values, schema path roots and dangling bindings', () => {
  const draft = emptyState();
  draft.section.blocks.push({
    id: 'last', type: 'figure', child: { id: 'bound-form-group-title-1', type: 'image' },
    binding: { field: 'bound-form-group-title-field-3' },
  });
  draft.doc['bound-form-group-title-field-1'] = 'Existing value';
  draft.schema.fields.push({ name: 'bound-form-group-title-field-2.detail', title: 'Detail', type: 'text' });
  const first = instantiateTemplate('bound-form-group', draft);
  const second = instantiateTemplate('bound-form-group', first.state);
  const members = ['title', 'instructions', 'form'];
  assert.deepEqual(first.blockIds, members.map((key) => `bound-form-group-${key}-2`));
  assert.deepEqual(second.blockIds, members.map((key) => `bound-form-group-${key}-3`));
  assert.equal(first.fieldNames[0], 'bound-form-group-title-field-4');
  assert.equal(second.fieldNames[0], 'bound-form-group-title-field-5');
  const blocks = second.state.section.blocks;
  const names = second.state.schema.fields.map(({ name }) => name);
  assert.equal(new Set(blocks.map(({ id }) => id)).size, blocks.length);
  assert.equal(new Set(names).size, names.length);
  assert.equal(second.state.doc['bound-form-group-title-field-1'], 'Existing value');
  assert.notEqual(blocks.at(-1).questions[0].id, blocks.at(-4).questions[0].id);
});

test('bound-form-group creates typed fields that drive the inserted blocks', () => {
  const { state, blockIds, fieldNames } = instantiateTemplate('bound-form-group', emptyState());
  const { section, doc, schema } = state;
  assert.deepEqual(schema.fields.map(({ name, type }) => [name, type]),
    [[fieldNames[0], 'string'], [fieldNames[1], 'text']]);
  const bound = /** @type {import('../model/binding.js').BindingBlock[]} */ (section.blocks.slice(0, 2));
  assert.deepEqual(bound.map(({ binding }) => binding.field), fieldNames);
  assert.deepEqual(section.blocks.slice(0, 2).map((block) => resolveBlockValue(block, doc)),
    ['Form title', 'Add form instructions.']);
  const { state: edited } = applyBindingOp(state, { op: 'set-bound-value', id: blockIds[0], value: 'Contact us' });
  assert.equal(resolveBlockValue(edited.section.blocks[0], edited.doc), 'Contact us');
  assert.equal(section.blocks[2].questions[0].prompt, 'Your response');
});

test('UNDO-1 provides one complete inverse for layout, blocks, values and schema', () => {
  const before = { ...emptyState(), section: createM1Page() };
  const { state, inverse } = instantiateTemplate('bound-form-group', before);
  assert.notDeepEqual(state.section.layout, before.section.layout);
  assert.notDeepEqual(state.section.blocks, before.section.blocks);
  assert.notDeepEqual(state.schema, before.schema);
  assert.notDeepEqual(state.doc, before.doc);
  assert.deepEqual(inverse, before);
});

test('unknown IDs, invalid bounds and overlapping coordinates fail closed', () => {
  const draft = deepFreeze(emptyState());
  for (const invalid of ['missing', 'constructor', '__proto__', 'toString', '']) {
    assert.throws(() => instantiateTemplate(invalid, draft), { code: 'template' });
  }
  /** @type {Parameters<typeof instantiateTemplate>[2][]} */ const constraints = [
    { width: 359 }, { width: 1441 }, { width: NaN }, { width: Infinity },
    { row: 0, col: 1 }, { row: 1.5, col: 1 }, { row: 2 }, { col: 1 }, { row: 1, col: 2, frame: 'compact' },
    { row: 1, col: 12 }, { row: 2, col: 1, maxRows: 1 }, { maxRows: 0 }, { row: Number.MAX_SAFE_INTEGER, col: 1 },
  ];
  for (const opts of constraints) {
    assert.throws(() => instantiateTemplate('callout-card', draft, opts), { code: 'template-bounds' });
  }
  const withCard = deepFreeze(instantiateTemplate('callout-card', draft).state);
  assert.throws(() => instantiateTemplate('callout-card', withCard, { row: 1, col: 2 }), { code: 'template-overlap' });
  assert.throws(() => instantiateTemplate('callout-card', withCard, { maxRows: 1 }), { code: 'template-bounds' });
  assert.deepEqual(draft, emptyState());
});

test('planning is deterministic on frozen input and the result owns its mutable data', () => {
  const draft = { ...emptyState(), section: createM1Page(), doc: { note: { text: 'Existing' } } };
  const before = structuredClone(draft);
  deepFreeze(draft);
  const opts = Object.freeze({ width: 1440, row: 15, col: 1 });
  const plan = instantiateTemplate('bound-form-group', draft, opts);
  assert.deepEqual(plan, instantiateTemplate('bound-form-group', draft, opts));
  const note = /** @type {{ text: string }} */ (plan.state.doc.note);
  note.text = 'Changed';
  plan.state.section.layout.frames.wide.places.img.area[0] = 1;
  assert.deepEqual(draft, before);
  assert.deepEqual(plan.inverse, before);
  assert.deepEqual(opts, { width: 1440, row: 15, col: 1 });
});
