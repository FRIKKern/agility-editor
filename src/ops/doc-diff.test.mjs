import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts as compare, diffDocs } from './doc-diff.js';

const field = (name) => ({ name, type: /** @type {const} */ ('string'), title: name });
const block = (id, text = id) => ({ id, type: 'heading', text });
/** @param {import('../model/types.js').Area} area */
const box = (area) => ({ area });

function draft() {
  return {
    doc: { copy: { title: 'Original' } },
    schema: { type: 'page', fields: ['copy.title', 'primary', 'secondary'].map(field) },
    section: {
      id: 'hero', type: 'section',
      blocks: [block('a'), block('b'), block('c')],
      layout: {
        mode: /** @type {const} */ ('place'), grid: { row: 'token:row.m', gap: 'token:gap.m' },
        relations: [],
        frames: {
          wide: { cols: 24, ref: true, places: { a: box([1, 1, 3, 4]), b: box([1, 8, 3, 11]) } },
          compact: { cols: 8, places: { a: box([1, 1, 3, 9]), b: box([3, 1, 5, 9]) } },
        },
      },
    },
  };
}

function branches() {
  const base = draft();
  return [base, structuredClone(base), structuredClone(base)];
}

/** @param {ReturnType<typeof draft>} state @param {string} id @param {string} name */
function bind(state, id, name) {
  state.section.blocks = state.section.blocks.map((entry) =>
    entry.id === id ? { ...entry, binding: { field: name } } : entry);
}

test('sorts semantic changes by kind and target', () => {
  const base = draft();
  const next = structuredClone(base);
  next.section.blocks = [block('b', 'Revised'), block('a'), block('d')];
  bind(next, 'a', 'copy.title');
  next.section.layout.frames.wide.places.b = box([1, 9, 3, 12]);
  next.section.layout.relations.push({ rel: 'lead', block: 'b' });
  next.schema.fields.push(field('eyebrow'));
  next.doc.copy.title = 'Revised value';

  const ledger = diffDocs(base, next);
  assert.deepEqual(ledger.map(({ kind, blockId, frame, field, property }) => [
    kind, blockId ?? frame ?? field ?? property,
  ]), [
    ['author-intent', 'hero'], ['author-intent', 'hero'], ['block-added', 'd'], ['block-content', 'b'],
    ['block-removed', 'c'], ['field-binding', 'a'], ['field-schema', 'eyebrow'], ['field-value', 'copy.title'],
    ['placement', 'b'],
  ]);
  const move = ledger.find(({ kind }) => kind === 'placement');
  assert.deepEqual(move, {
    kind: 'placement', blockId: 'b', sectionId: 'hero', frame: 'wide',
    before: box([1, 8, 3, 11]), after: box([1, 9, 3, 12]),
  });
  assert.deepEqual(ledger.filter(({ kind }) => kind === 'author-intent').map(({ property }) => property),
    ['reading-order', 'relations']);
});

test('tracks nested frame settings, pin reasons and intent', () => {
  const base = { blocks: [draft().section], authorIntent: { pacing: 'steady' } };
  const section = structuredClone(base.blocks[0]);
  section.layout.frames.compact = {
    ...section.layout.frames.compact, cols: 10, pin: { by: 'owner', reason: 'Keep the heading in view' },
  };
  const next = { blocks: [section], authorIntent: { pacing: 'quick' } };

  assert.deepEqual(diffDocs(base, next).map(({ kind, sectionId, frame, property }) =>
    [kind, sectionId, frame, property]), [
    ['author-intent', undefined, undefined, 'authorIntent'],
    ['author-intent', 'hero', 'compact', 'pin'],
    ['frame-settings', 'hero', 'compact', undefined],
  ]);
});

test('disjoint content, binding and placement edits can merge', () => {
  const [base, left, right] = branches();
  left.section.blocks[0].text = 'Chosen title';
  left.section.layout.frames.wide.places.a = box([1, 2, 3, 5]);
  bind(right, 'a', 'primary');
  right.section.blocks[1].text = 'Chosen subtitle';
  right.section.layout.frames.wide.places.b = box([1, 5, 3, 9]);
  assert.deepEqual(compare(base, left, right), { mergeable: true, conflicts: [] });
});

test('divergent edits report both proposals', () => {
  const [base, left, right] = branches();
  left.section.blocks[0].text = 'First title';
  right.section.blocks[0].text = 'Second title';
  bind(left, 'a', 'primary');
  bind(right, 'a', 'secondary');

  const { mergeable, conflicts } = compare(base, left, right);
  assert.equal(mergeable, false);
  assert.deepEqual(conflicts.map(({ kind, left, right }) => [kind, left.blockId, right.blockId]), [
    ['same-block-content', 'a', 'a'], ['same-field-binding-divergence', 'a', 'a'],
  ]);
  assert.deepEqual([conflicts[1].left.after, conflicts[1].right.after],
    [{ field: 'primary' }, { field: 'secondary' }]);
});

test('block deletion conflicts with a binding or placement edit on either side', () => {
  const [base, deleted, edited] = branches();
  deleted.section.blocks.shift();
  for (const { places } of Object.values(deleted.section.layout.frames)) delete places.a;
  bind(edited, 'a', 'primary');
  edited.section.layout.frames.wide.places.a = box([1, 2, 3, 5]);

  const { conflicts } = compare(base, deleted, edited);
  assert.deepEqual(conflicts.map(({ kind, left, right }) => [kind, left.kind, left.blockId, right.blockId]), [
    ['edit-vs-delete', 'block-removed', 'a', 'a'], ['edit-vs-delete', 'block-removed', 'a', 'a'],
  ]);
  assert.deepEqual(compare(base, edited, deleted).conflicts,
    conflicts.map(({ kind, left, right }) => ({ kind, left: right, right: left })));
});

test('deletion conflicts with a newly added lead or align targeting that block', () => {
  const [base, edited, deleted] = branches();
  deleted.section.blocks.splice(1, 1);
  for (const { places } of Object.values(deleted.section.layout.frames)) delete places.b;

  for (const relation of [{ rel: 'lead', block: 'b' }, { rel: 'align', edge: 'left', blocks: ['a', 'b'] }]) {
    edited.section.layout.relations = [relation];
    const { mergeable, conflicts } = compare(base, edited, deleted);
    assert.equal(mergeable, false);
    assert.deepEqual(conflicts.map(({ kind, left, right }) => [kind, left.property, right.kind, right.blockId]),
      [['edit-vs-delete', 'relations', 'block-removed', 'b']]);
  }
});

test('a binding conflicts with field deletion', () => {
  const [base, left, right] = branches();
  bind(left, 'a', 'primary');
  bind(right, 'b', 'primary');
  assert.equal(compare(base, left, right).mergeable, true);

  const deleted = structuredClone(base);
  deleted.schema.fields = deleted.schema.fields.filter(({ name }) => name !== 'primary');
  const result = compare(base, left, deleted);
  assert.equal(result.mergeable, false);
  assert.deepEqual(result.conflicts.map(({ kind, left, right }) => [kind, left.blockId, right.field]),
    [['edit-vs-delete', 'a', 'primary']]);
});

test('field schemas and bound values compare by exact field path', () => {
  const [base, left, right] = branches();
  left.schema.fields[1].title = 'Primary title';
  right.schema.fields[2].title = 'Secondary title';
  assert.equal(compare(base, left, right).mergeable, true);
  right.schema.fields[1].title = 'Also primary';
  left.doc.copy.title = 'First value';
  right.doc.copy.title = 'Second value';
  assert.deepEqual(compare(base, left, right).conflicts.map(({ kind, left }) => [
    kind, left.kind, left.field,
  ]), [
    ['same-field-binding-divergence', 'field-schema', 'primary'],
    ['same-field-binding-divergence', 'field-value', 'copy.title'],
  ]);
});

test('envelope keys supply field values only from explicit document data', () => {
  const { section, schema } = draft();
  schema.fields = ['type', 'blocks', 'layout.mode', 'section.id', 'schema.type', 'copy.title'].map(field);
  const values = (snapshot) => diffDocs({}, snapshot).filter(({ kind }) => kind === 'field-value');
  assert.deepEqual(values({ ...section, schema }), []);
  assert.deepEqual(values({ section, schema }), []);
  assert.equal(values({ section, schema, copy: { title: 'Inline' } })[0]?.field, 'copy.title');
  assert.deepEqual(values({ ...section, schema, doc: { type: 'Stored' } }).map(({ after }) => after), ['Stored']);
});

test('insertions conflict with parent deletion or divergence', () => {
  const base = { blocks: [draft().section, { ...draft().section, id: 'footer', blocks: [] }] };
  const left = structuredClone(base);
  const right = structuredClone(base);
  left.blocks[1].blocks.push(block('new'));
  right.blocks.pop();
  const [deleted] = compare(base, left, right).conflicts;
  assert.deepEqual([deleted.kind, deleted.left.blockId, deleted.left.sectionId, deleted.right.blockId],
    ['edit-vs-delete', 'new', 'footer', 'footer']);

  right.blocks = structuredClone(base.blocks);
  right.blocks[0].blocks.push(block('new'));
  const [diverged] = compare(base, left, right).conflicts;
  assert.deepEqual([diverged.kind, diverged.left.sectionId, diverged.right.sectionId],
    ['same-block-content', 'footer', 'hero']);
});

test('equal additions conflict when their order relative to shared siblings differs', () => {
  const [a, b, added, other] = ['a', 'b', 'new', 'other'].map((id) => block(id));
  const base = { blocks: [a, b] }, left = { blocks: [a, added, b] };
  const result = compare(base, left, { blocks: [a, b, added] });
  assert.equal(result.mergeable, false);
  assert.deepEqual(result.conflicts.map(({ left, right }) => [left.blockId, right.blockId]), [['new', 'new']]);
  assert.equal(compare(base, left, { blocks: [other, a, added, b] }).mergeable, true);
});

test('reports overlaps introduced in the same section and frame', () => {
  const [base, left, right] = branches();
  left.section.layout.frames.wide.places.a = box([1, 3, 3, 7]);
  right.section.layout.frames.wide.places.b = box([1, 6, 3, 10]);
  const { conflicts } = compare(base, left, right);
  assert.deepEqual(conflicts.map(({ kind, left, right }) => [
    kind, left.sectionId, left.frame, left.blockId, right.sectionId, right.frame, right.blockId,
  ]), [['same-frame-placement-overlap', 'hero', 'wide', 'a', 'hero', 'wide', 'b']]);

  const otherFrame = structuredClone(base);
  otherFrame.section.layout.frames.compact.places.b = box([1, 6, 3, 9]);
  assert.equal(compare(base, left, otherFrame).mergeable, true);
});

test('placement divergence conflicts and existing overlaps can converge', () => {
  const [base, left, right] = branches();
  left.section.layout.frames.wide.places.a = box([1, 2, 3, 5]);
  right.section.layout.frames.wide.places.a = box([5, 1, 7, 4]);
  assert.equal(compare(base, left, right).conflicts[0]?.kind, 'same-frame-placement-overlap');

  left.section.layout.frames.wide.places.a = box([1, 6, 3, 10]);
  right.section.layout.frames.wide.places.a = left.section.layout.frames.wide.places.a;
  right.section.layout.frames.wide.places.b = box([1, 7, 3, 11]);
  assert.equal(compare(base, left, right).mergeable, true);
});

test('identical additions, deletions and bindings converge', () => {
  const [base, left, right] = branches();
  left.section.blocks = [left.section.blocks[0], { id: 'd', type: 'heading', text: 'Added' }];
  right.section.blocks = [right.section.blocks[0], { text: 'Added', type: 'heading', id: 'd' }];
  bind(left, 'a', 'primary');
  bind(right, 'a', 'primary');
  for (const { section } of [left, right]) {
    for (const { places } of Object.values(section.layout.frames)) delete places.b;
  }
  assert.deepEqual(diffDocs(left, right), []);
  assert.deepEqual(compare(base, left, right), { mergeable: true, conflicts: [] });
});

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('accepts frozen inputs and returns detached ledger and conflict values', () => {
  const base = freeze(draft());
  const left = structuredClone(base);
  const right = structuredClone(base);
  left.section.layout.frames.wide.places.a = box([1, 3, 3, 7]);
  right.section.layout.frames.wide.places.a = box([1, 2, 3, 6]);
  freeze(left);
  freeze(right);

  const [entry] = diffDocs(base, left);
  const [conflict] = compare(base, left, right).conflicts;
  assert.notEqual(entry.after, left.section.layout.frames.wide.places.a);
  assert.notEqual(conflict.left.before, base.section.layout.frames.wide.places.a);
  assert.notEqual(conflict.right.after, right.section.layout.frames.wide.places.a);
  assert.deepEqual(diffDocs(base, left), [entry]);
});
