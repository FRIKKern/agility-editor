import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectSpineConflicts, diffSpineSnapshots, summarizeSpineDelta } from './spine-snapshot-diff.js';

const field = (name, value = null) => ({ name, title: name, type: /** @type {const} */ ('string'), value });
const hero = { elementId: 'hero', slot: 'title', field: 'story.title' };
const backup = { ...hero, fallback: 'More' };
const place = (offset) => ({ offset, size: [2, 3] });

function fixture() {
  return {
    version: /** @type {const} */ (1),
    doc: { id: 'guide', rev: 3, fields: [field('story.title', 'Draft'), field('story.note', 'Details')] },
    bindings: [{ ...hero }, { elementId: 'aside', field: 'story.note' }],
    surfaces: {
      web: { placements: { hero: place(1), aside: place(2) } },
      mail: { placements: { hero: place(2) } },
      tui: { placements: { hero: place(3) } },
    },
  };
}

const paths = (result) => result.map(({ path }) => path);
const title = '/doc/fields/story.title';
const binding = '/bindings/hero/title';
const placement = (surface, element = 'hero') => `/surfaces/${surface}/placements/${element}`;

test('diffs definitions, values, bindings, revision and placements in canonical path order', () => {
  const base = fixture();
  const next = fixture();
  next.doc.rev++;
  next.doc.fields[0].title = 'Heading';
  next.doc.fields[0].value = 'Published';
  next.doc.fields.splice(1, 1, field('story.summary', null));
  next.bindings[0].field = 'story.summary';
  next.bindings.pop();
  next.surfaces.web.placements.aside.offset++;
  next.surfaces.mail.placements.hero.offset++;
  delete next.surfaces.tui.placements.hero;
  const diff = diffSpineSnapshots(base, next);
  assert.equal(diff.equal, false);
  assert.deepEqual(paths(diff.changes), [
    '/bindings/aside', binding, '/doc/fields/story.note/definition', '/doc/fields/story.note/value',
    '/doc/fields/story.summary/definition', '/doc/fields/story.summary/value', title + '/definition', title + '/value',
    '/doc/rev', placement('email'), placement('tui'), placement('web', 'aside'),
  ]);
  const byPath = new Map(diff.changes.map((edit) => [edit.path, edit]));
  assert.deepEqual(byPath.get(title + '/value'), {
    path: title + '/value', kind: 'field-value', before: 'Draft', after: 'Published',
  });
  assert.deepEqual(byPath.get('/doc/fields/story.summary/value'), {
    path: '/doc/fields/story.summary/value', kind: 'field-value', after: null,
  });
  assert.deepEqual(byPath.get('/doc/rev'), { path: '/doc/rev', kind: 'revision', before: 3, after: 4 });
  assert.equal(Object.hasOwn(byPath.get(placement('tui')), 'after'), false);
});

test('treats record order as immaterial and array order as significant', () => {
  const base = fixture(), next = fixture();
  next.doc.fields.reverse();
  next.bindings.reverse();
  next.surfaces.web.placements = { aside: place(2), hero: { size: [2, 3], offset: 1 } };
  next.surfaces.mail.placements = Object.assign(Object.create(null), next.surfaces.mail.placements);
  assert.deepEqual(diffSpineSnapshots(base, next), { equal: true, changes: [] });
  next.surfaces.web.placements.hero.size.reverse();
  assert.deepEqual(paths(diffSpineSnapshots(base, next).changes), [placement('web')]);
});

test('reports divergent edits to the same definition, value, binding slot and surface element', () => {
  const base = fixture(), left = fixture(), right = fixture();
  left.doc.fields[0].title = 'Heading';
  right.doc.fields[0].title = 'Section title';
  left.doc.fields[0].value = 'First';
  right.doc.fields[0].value = 'Second';
  left.bindings[0].field = 'story.note';
  right.bindings[0] = backup;
  left.surfaces.mail.placements.hero.offset = 5;
  right.surfaces.mail.placements.hero.offset = 7;
  left.surfaces.tui.placements.hero.offset++;
  const result = detectSpineConflicts(base, left, right);
  assert.equal(result.mergeable, false);
  assert.deepEqual(paths(result.conflicts), [binding, title + '/definition', title + '/value', placement('email')]);
  assert.deepEqual(paths(result.mergeChanges), [placement('tui')]);
  assert.deepEqual(result.conflicts[0].right.after, backup);
  assert.deepEqual(detectSpineConflicts(base, right, left).conflicts,
    result.conflicts.map(({ path, left, right }) => ({ path, left: right, right: left })));
});

test('combines independent and identical edits, including identical removals', () => {
  const base = fixture(), left = fixture(), right = fixture();
  left.doc.rev = 4;
  right.doc.rev = 8;
  left.doc.fields[0].title = 'Heading';
  right.doc.fields[0].value = 'Completed';
  left.surfaces.web.placements.hero.offset++;
  right.surfaces.web.placements.aside.offset++;
  left.bindings.push({ elementId: 'hero', slot: 'body', field: 'story.note' });
  right.bindings[0] = backup;
  delete left.surfaces.mail.placements.hero;
  delete right.surfaces.mail.placements.hero;
  const { mergeable, conflicts, mergeChanges } = detectSpineConflicts(base, left, right);
  assert.equal(mergeable, true);
  assert.deepEqual(conflicts, []);
  assert.deepEqual(paths(mergeChanges), [
    '/bindings/hero/body', binding, title + '/definition', title + '/value',
    placement('email'), placement('web', 'aside'), placement('web'),
  ]);
});

test('detects edit versus removal and combinations that invalidate a value or binding', () => {
  const base = fixture(), left = fixture(), right = fixture();
  left.surfaces.web.placements.hero.offset = 5;
  delete right.surfaces.web.placements.hero;
  left.doc.fields.shift();
  left.bindings.shift();
  right.doc.fields[0].value = 'Completed';
  right.bindings.push({ ...hero, elementId: 'review/title~v2' });
  const conflicts = detectSpineConflicts(base, left, right);
  assert.deepEqual(paths(conflicts.conflicts),
    ['/bindings/review~1title~0v2/title', title + '/value', placement('web')]);
  assert.equal(conflicts.conflicts[0].left.path, title + '/definition');
  assert.deepEqual(paths(conflicts.mergeChanges), [binding]);

  const numeric = { ...base, doc: { ...base.doc, fields: [
    { name: 'story.title', title: 'story.title', type: /** @type {const} */ ('number') }, base.doc.fields[1],
  ] } };
  const retype = detectSpineConflicts(base, numeric, right);
  assert.deepEqual(paths(retype.conflicts), [title + '/value']);
  assert.ok(!paths(retype.mergeChanges).includes(title + '/definition'));
});

test('normalizes email aliases, validates both keys and filters placements by surface', () => {
  const base = fixture();
  const { mail, ...surfaces } = fixture().surfaces;
  const next = { ...fixture(), surfaces: { ...surfaces, email: mail } };
  assert.equal(diffSpineSnapshots(base, next).equal, true);
  next.doc.rev++;
  next.surfaces.email.placements.hero.offset++;
  next.surfaces.web.placements.hero.offset++;
  assert.deepEqual(paths(diffSpineSnapshots(base, next, { surfaces: ['email', 'mail'] }).changes),
    ['/doc/rev', placement('email')]);
  const duplicate = { ...next, surfaces: { ...next.surfaces, mail } };
  assert.throws(() => diffSpineSnapshots(base, duplicate, { surfaces: [] }), /\/surfaces\/email: duplicate surface/);
});

test('summarizes ordered paths and counts with the same result for reordered input', () => {
  const base = fixture(), next = fixture();
  next.doc.rev++;
  next.doc.fields.push(field('story.byline', 'Author'));
  next.bindings.pop();
  const diff = diffSpineSnapshots(base, next);
  const summary = summarizeSpineDelta({ ...diff, changes: [...diff.changes].reverse() });
  assert.deepEqual(summary, {
    total: 4, added: 2, removed: 1, updated: 1,
    byKind: { binding: 1, 'field-definition': 1, 'field-value': 1, revision: 1 },
    paths: ['/bindings/aside', '/doc/fields/story.byline/definition', '/doc/fields/story.byline/value', '/doc/rev'],
  });
});

test('rejects own accessors without invoking them at any level', () => {
  let reads = 0;
  const getter = () => { reads++; throw new Error('accessor executed'); };
  const putGetter = (object, key) => Object.defineProperty(object, key, { enumerable: true, get: getter });
  const base = fixture(), nested = fixture(), array = fixture();
  putGetter(nested.surfaces.web.placements.hero, 'offset');
  putGetter(array.doc.fields, '0');
  const malformed = [putGetter(fixture(), 'doc'), nested, array];
  for (const input of malformed) assert.throws(() => diffSpineSnapshots(base, input), /expected enumerable data/);
  assert.throws(() => diffSpineSnapshots(base, base, putGetter({}, 'surfaces')), TypeError);
  assert.equal(reads, 0);
});

test('accepts null prototypes and reads no inherited values', () => {
  const base = fixture(), next = fixture();
  let reads = 0;
  const custom = Object.create({ get fields() { reads++; return []; } });
  assert.throws(() => diffSpineSnapshots(base, { ...base, doc: custom }), TypeError);
  next.doc = Object.assign(Object.create(null), next.doc);
  assert.equal(diffSpineSnapshots(base, next).equal, true);
  const inherited = Object.getOwnPropertyDescriptor(Object.prototype, 'placements');
  let equal;
  Object.defineProperty(Object.prototype, 'placements', { get() { reads++; }, configurable: true });
  try {
    const blank = { ...next, surfaces: { web: {} } };
    equal = diffSpineSnapshots(blank, blank).equal;
  } finally {
    if (inherited) Object.defineProperty(Object.prototype, 'placements', inherited);
    else Reflect.deleteProperty(Object.prototype, 'placements');
  }
  assert.equal(equal, true);
  assert.equal(reads, 0);
});

test('rejects sparse, extended and subclassed arrays before traversing their entries', () => {
  const base = fixture();
  const sparse = new Array(1_000_000);
  sparse[sparse.length - 1] = base.doc.fields[0];
  const disguised = Object.assign(new Array(2), { 1: base.doc.fields[0], extra: base.doc.fields[1] });
  class CustomArray extends Array {}
  for (const fields of [sparse, disguised, CustomArray.of(...base.doc.fields)]) {
    assert.throws(() => diffSpineSnapshots(base, { ...base, doc: { ...base.doc, fields } }), TypeError);
  }
  assert.throws(() => diffSpineSnapshots(base, base, { surfaces: sparse }), /sparse array/);
  assert.throws(() => summarizeSpineDelta({ equal: false, changes: sparse }), /sparse array/);
});

test('rejects malformed snapshots', () => {
  const base = fixture(), cycle = {};
  Object.assign(cycle, { self: cycle });
  const invalid = [
    null, [], { ...base, doc: { ...base.doc, rev: '4' } }, { ...base, doc: { ...base.doc, id: 'different' } },
    { ...base, doc: { ...base.doc, fields: [field('story..title')] } },
    { ...base, doc: { ...base.doc, fields: [field('story.title', 3)] } },
    { ...base, doc: { ...base.doc, fields: [field('story.title'), field('story.title')] } },
    { ...base, bindings: [hero, hero] }, { ...base, bindings: [{ ...hero, mode: 1 }] },
    { ...base, surfaces: { tui: { placements: { hero: null } } } },
    { ...base, surfaces: { web: cycle } }, { ...base, [Symbol('data')]: 1 },
  ];
  for (const input of invalid) assert.throws(() => diffSpineSnapshots(base, /** @type {any} */ (input)), TypeError);
});

test('deeply freezes all results and detaches nested data from each input snapshot', () => {
  const base = fixture(), left = fixture(), right = fixture();
  left.surfaces.web.placements.hero.size[0] = 4;
  right.surfaces.web.placements.hero.size[0] = 7;
  right.surfaces.tui.placements.hero.offset++;
  const diff = diffSpineSnapshots(base, left), conflicts = detectSpineConflicts(base, left, right);
  const summary = summarizeSpineDelta(diff);
  function frozen(data) {
    if (data === null || typeof data !== 'object') return;
    assert.ok(Object.isFrozen(data));
    Object.values(data).forEach(frozen);
  }
  [diff, conflicts, summary].forEach(frozen);
  left.surfaces.web.placements.hero.size[0] = 99;
  right.surfaces.web.placements.hero.offset = 99;
  assert.deepEqual(diff.changes[0].after, { size: [4, 3], offset: 1 });
  assert.deepEqual(conflicts.conflicts[0].right.after, { size: [7, 3], offset: 1 });
});
