import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckpointStore, listCheckpoints, loadCheckpoint, saveCheckpoint } from './checkpoint-store.js';
import { diffRevisions, readRevisionCheckpoint } from './revision-diff.js';
import { createSurfaceReplay } from './surface-replay.js';

/** @typedef {ReturnType<typeof diffRevisions>['redo']} Patch */

const paragraph = (id, text = id) => ({ id, type: 'paragraph', text });
const section = (id, blocks) => ({ id, type: /** @type {const} */ ('section'), blocks });
const field = (name, title = name) => ({ name, title, type: /** @type {const} */ ('string') });
const schema = (...fields) => ({ type: 'page', fields });
const stageOne = (sections = [section('main', [paragraph('intro')])], values = {}, fields = schema()) => ({
  stage: 1, docId: 'story', doc: { type: 'page', sections }, schema: fields, values,
});
const allSurfaces = ['web', 'email', 'tui'];
const noBlocks = { added: [], removed: [], moved: [], updated: [] };

function overlay(candidate, label = 'Edition') {
  return { candidate, label, decision: 'use-stage-2', translation: { ok: true, violations: [] },
    comparison: { decision: 'use-stage-2' } };
}

/** Apply the emitted JSON Pointer operations to a detached state. @param {Patch} steps */
function apply(input, steps) {
  const result = structuredClone(input);
  for (const step of steps) {
    assert.ok(step.path.startsWith('/'));
    const path = step.path.slice(1).split('/').map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
    const key = path.pop();
    const parent = path.reduce((node, part) => {
      assert.ok(Object.hasOwn(node, part));
      return node[part];
    }, result);
    assert.equal(Object.hasOwn(parent, key), step.op !== 'add');
    if (step.op === 'remove') delete parent[key];
    else Object.defineProperty(parent, key, { value: structuredClone(step.value), enumerable: true,
      writable: true, configurable: true });
  }
  return result;
}

function roundTrip(before, after, store = undefined) {
  const diff = diffRevisions(before, after, store);
  const { state: start } = readRevisionCheckpoint(before, store);
  const { state: end } = readRevisionCheckpoint(after, store);
  assert.deepEqual(apply(start, diff.redo), end);
  assert.deepEqual(apply(end, diff.undo), start);
  return diff;
}

test('compares saved entries and detached Stage 1 snapshots', () => {
  const before = stageOne([section('main', [paragraph('intro'), paragraph('cut'), paragraph('stay')])]);
  const after = stageOne([section('main', [paragraph('new'), paragraph('intro', 'Edited'), paragraph('stay')])]);
  const a = saveCheckpoint(createCheckpointStore(), before);
  const b = saveCheckpoint(a.store, after);
  const [end, start] = listCheckpoints(b.store);
  const diff = roundTrip(start, end);
  assert.equal(diff.beforeRev, a.id);
  assert.equal(diff.afterRev, b.id);
  assert.deepEqual(diff.blocks, { added: ['new'], removed: ['cut'], moved: [], updated: ['intro'] });
  assert.deepEqual(diff.impactedSurfaces, allSurfaces);
  assert.deepEqual(diff.fieldSlots, []);
  assert.equal(readRevisionCheckpoint(loadCheckpoint(b.store, a.id)).rev, null);
});

test('tracks sibling order, reparenting and nested edits by ID', () => {
  const group = (blocks) => ({ id: 'group', type: 'group', blocks });
  const first = paragraph('first'), second = paragraph('second'), child = paragraph('child', 'Revised');
  const a = stageOne([section('root', [second, group([paragraph('child')]), first]), section('out', [])]);
  const b = stageOne([section('root', [first, group([child]), second]), section('out', [])]);
  const c = stageOne([section('root', [first, group([]), second]), section('out', [child])]);
  assert.deepEqual(roundTrip(a, b).blocks, { ...noBlocks, moved: ['first', 'second'], updated: ['child'] });
  assert.deepEqual(roundTrip(b, c).blocks, { ...noBlocks, moved: ['child'] });
});

test('classifies changed pinned areas as moves', () => {
  const placed = (area) => stageOne([{ ...section('main', [paragraph('intro'), paragraph('detail')]),
    layout: { frames: { wide: { places: { intro: { area }, detail: { area: [2, 1, 3, 3] } } } } },
  }]);
  const diff = roundTrip(placed([1, 1, 2, 3]), placed([1, 2, 2, 4]));
  assert.deepEqual(diff.blocks, { ...noBlocks, moved: ['intro'], updated: ['main'] });
});

test('reports only changed schema, value and attachment slots', () => {
  const opening = { ...paragraph('opening'), binding: { field: 'story.title', fallback: 'Local' } };
  const nested = { ...paragraph('details'), items: [{ binding: { field: 'story.summary' } }] };
  const note = { ...paragraph('note'), intent: { boundFieldRefs: ['editor'] } };
  const fields = schema(field('story.title'), field('story.summary'), field('editor'), field('issue'), field('keep'));
  const a = stageOne([section('main', [opening, nested, note])],
    { story: { title: null, summary: 'Digest' }, editor: 'Desk', keep: 'Stable' }, fields);
  const b = stageOne([section('main', [{ ...opening, binding: { field: 'story.summary', fallback: 'Elsewhere' } },
    { ...nested, items: [{ binding: { field: 'issue' } }] }, paragraph('note')])],
  { story: { summary: 'Digest' }, editor: 'Desk', keep: 'Stable' },
  schema(...fields.fields.map((item) => item.name === 'issue' ? field('issue', 'Issue label') : item)));
  const diff = roundTrip(a, b);
  assert.deepEqual(diff.fieldSlots, ['doc.editor', 'doc.issue', 'doc.story.summary', 'doc.story.title']);
  assert.deepEqual(diff.blocks.updated, ['details', 'note', 'opening']);
  assert.ok(diff.undo.some((step) => step.op === 'add' && step.path === '/values/story/title' && step.value === null));
});

test('isolates replay projection edits and normalizes mail', () => {
  const original = createSurfaceReplay('first', {
    sections: [section('main', [paragraph('intro')])], doc: {}, schema: schema(),
  });
  const a = original.replay();
  const b = original.record({ kind: 'taste', surface: 'email', taste: { gap: 2 } }, { ifRev: 'first', rev: 'second' });
  const legacy = { ...b, taste: { web: null, mail: { gap: 2 }, tui: null } };
  const diff = roundTrip(a, legacy);
  assert.deepEqual(diff.impactedSurfaces, ['email']);
  assert.deepEqual(diff.blocks, noBlocks);
  assert.equal(diff.afterRev, 'second');
  assert.deepEqual(diff.redo, [{ op: 'replace', path: '/surfaces/email', value: { gap: 2 } }]);
  assert.deepEqual(roundTrip(b, legacy).redo, []);
  const undone = original.undo({ ifRev: 'second', rev: 'third' });
  const redone = original.redo({ ifRev: 'third', rev: 'fourth' });
  assert.deepEqual(diffRevisions(b, undone).redo, diff.undo);
  assert.deepEqual(diffRevisions(undone, redone).redo, diff.redo);
  assert.throws(() => diffRevisions(b, { ...b, taste: { ...b.taste, mail: {} } }), /one projection/);
});

test('resolves Stage 2 bases and compares projected candidates', () => {
  const a = saveCheckpoint(createCheckpointStore(), stageOne());
  const first = { stage: 2, base: a.id, overlays: { email: overlay({ inset: 1 }), tui: overlay({ gap: 2 }) } };
  const b = saveCheckpoint(a.store, first);
  const c = saveCheckpoint(b.store, { ...first, overlays: { ...first.overlays,
    web: overlay({ gap: 3 }), email: overlay({ inset: 1 }, 'Reviewed edition') } });
  const [web, emailTui, base] = listCheckpoints(c.store);
  assert.deepEqual(roundTrip(base, emailTui, c.store).impactedSurfaces, ['email', 'tui']);
  assert.deepEqual(roundTrip(emailTui, web, c.store).impactedSurfaces, ['web']);
  assert.throws(() => diffRevisions(base, web), /store/);
  assert.throws(() => diffRevisions(base, { ...first, base: 'missing' }, c.store), /base checkpoint/);
  const d = saveCheckpoint(c.store, stageOne([section('main', [paragraph('intro', 'Updated')])]));
  assert.deepEqual(roundTrip(emailTui, { ...first, base: d.id }, d.store).blocks.updated, ['intro']);
});

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).reverse().map(([key, member]) => [key, reverseKeys(member)]);
    return Object.setPrototypeOf(Object.fromEntries(entries), null);
  }
  return value;
}

test('sorts patches and escapes JSON Pointer tokens', () => {
  const before = stageOne(undefined, { meta: { 'z/part~': null, old: true }, list: [1, 2] });
  const meta = JSON.parse('{"z/part~":{"n":1},"new":true,"__proto__":{"marker":1}}');
  const after = stageOne(undefined, { list: [2, 1], meta });
  const diff = roundTrip(before, after);
  assert.deepEqual(diff.redo, [
    { op: 'replace', path: '/values/list', value: [2, 1] },
    { op: 'add', path: '/values/meta/__proto__', value: { marker: 1 } },
    { op: 'add', path: '/values/meta/new', value: true },
    { op: 'remove', path: '/values/meta/old' },
    { op: 'replace', path: '/values/meta/z~1part~0', value: { n: 1 } },
  ]);
  assert.equal(JSON.stringify(diffRevisions(reverseKeys(before), reverseKeys(after))), JSON.stringify(diff));
  assert.deepEqual(roundTrip(before, reverseKeys(before)).redo, []);
});

test('deeply freezes detached patch values and metadata', () => {
  const value = { list: [{ text: 'Original' }] };
  const before = stageOne();
  const after = stageOne(undefined, { value });
  const diff = roundTrip(before, after);
  function assertFrozen(item) {
    if (item === null || typeof item !== 'object') return;
    assert.ok(Object.isFrozen(item));
    for (const child of Object.values(item)) assertFrozen(child);
  }
  assertFrozen(diff);
  assertFrozen(readRevisionCheckpoint(after));
  assert.equal(Object.isFrozen(value.list[0]), false);
  value.list[0].text = 'Later';
  assert.deepEqual(diff.redo, [{ op: 'add', path: '/values/value', value: { list: [{ text: 'Original' }] } }]);
});

test('rejects accessors at every depth without invoking them', () => {
  let reads = 0;
  const accessor = (object, key, enumerable = true) => Object.defineProperty(object, key, {
    enumerable, get() { reads++; throw new Error('getter invoked'); },
  });
  const before = stageOne();
  for (const input of [accessor(stageOne(), 'doc'), stageOne(undefined, accessor({}, 'toJSON', false)),
    stageOne([section('main', accessor([paragraph('intro')], '0'))]),
    { stage: 2, base: 'base', overlays: { tui: accessor({}, 'candidate') } }]) {
    const store = { entries: [{ id: 'base', snapshot: before }] };
    assert.throws(() => diffRevisions(before, input, store), /data property/);
    assert.throws(() => diffRevisions(input, before, store), /data property/);
  }
  const edition = { stage: 2, base: 'base', overlays: { tui: overlay({}) } };
  assert.throws(() => diffRevisions(before, edition, accessor({}, 'entries')), /data property/);
  assert.equal(reads, 0);
});

test('rejects custom prototypes and ignores inherited fields', () => {
  let reads = 0;
  const prototype = Object.defineProperty({}, 'binding', { get() { reads++; return { field: 'ghost' }; } });
  const before = stageOne();
  assert.throws(() => diffRevisions(before, stageOne(undefined, { nested: Object.create(prototype) })), /plain JSON/);
  const key = 'canonical';
  Object.defineProperty(Object.prototype, key, { configurable: true, get() { reads++; return {}; } });
  try {
    assert.deepEqual(diffRevisions(before, before).redo, []);
  } finally {
    delete Object.prototype[key];
  }
  assert.equal(reads, 0);
});

test('rejects holes and altered arrays', () => {
  const before = stageOne();
  const sparse = Array(2);
  assert.throws(() => diffRevisions(before, stageOne([section('main', sparse)])), /dense array/);
  const disguised = Object.assign(Array(1), { stray: paragraph('stray') });
  assert.throws(() => diffRevisions(before, stageOne([section('main', disguised)])), /data property/);
  const exotic = Object.setPrototypeOf([paragraph('intro')], null);
  assert.throws(() => diffRevisions(before, stageOne([section('main', exotic)])), /plain JSON/);
});
