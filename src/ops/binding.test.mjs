import assert from 'node:assert/strict';
import test from 'node:test';
import { projectSectionWithDoc, resolveBlockValue, validateBindings } from '../model/binding.js';
import { applyBindingOp } from './binding.js';

/** @returns {import('./binding.js').BindingState} */
function fixture() {
  return {
    section: {
      blocks: [
        { type: 'heading', id: 'h', heading: 'Standalone', level: 1, text: 'Old text' },
        { type: 'text', id: 'p', text: 'Standalone' },
        { type: 'figure', id: 'i', src: '/old.png', alt: 'Old alt', caption: 'Caption' },
      ],
    },
    doc: { title: 'Live', hero: { subtitle: 'Subtitle' }, cover: { src: '/new.png', alt: 'Leaf' } },
    schema: {
      type: 'page',
      fields: [
        { name: 'title', title: 'Title', type: 'string' },
        { name: 'hero.subtitle', title: 'Subtitle', type: 'text' },
        { name: 'cover', title: 'Cover', type: 'image' },
      ],
    },
  };
}

/** @param {import('./binding.js').BindingState} before
 * @param {import('./binding.js').BindingOp} op
 * @param {string} reverse
 */
function roundTrip(before, op, reverse) {
  const snapshot = structuredClone(before);
  const done = applyBindingOp(before, op);
  assert.equal(done.inverse.op, reverse);
  const undone = applyBindingOp(done.state, done.inverse);
  assert.deepEqual(undone.state, before);
  assert.equal(undone.inverse.op, op.op);
  assert.deepEqual(applyBindingOp(undone.state, undone.inverse).state, done.state);
  assert.deepEqual(before, snapshot);
  return done.state;
}

test('bind, rebind and unbind preserve the exact standalone and prior binding state', () => {
  const before = fixture();
  const bound = roundTrip(before, {
    op: 'bind-field', id: 'h', field: 'title', mode: 'text', fallback: 'Fallback',
  }, 'unbind-field');
  assert.equal(bound.section.blocks[0].heading, 'Standalone');
  assert.equal(projectSectionWithDoc(bound.section, bound.doc).blocks[0].heading, 'Live');
  const rebound = roundTrip(bound, { op: 'bind-field', id: 'h', field: 'hero.subtitle' }, 'bind-field');
  const detached = roundTrip(rebound, { op: 'unbind-field', id: 'h' }, 'bind-field');
  assert.deepEqual(detached.section.blocks[0], {
    id: 'h', type: 'heading', heading: 'Subtitle', level: 1, text: 'Subtitle', content: 'Subtitle',
  });
  assert.equal(detached.doc, before.doc);
});

test('two bound blocks immediately see the same doc write and detach at its last live value', () => {
  let state = fixture();
  for (const id of ['h', 'p']) state = applyBindingOp(state, { op: 'bind-field', id, field: 'title' }).state;
  const written = roundTrip(state, { op: 'set-bound-value', id: 'p', value: 'Edited' }, 'set-bound-value');
  assert.equal(written.section, state.section);
  assert.equal(written.doc.title, 'Edited');
  const live = projectSectionWithDoc(written.section, written.doc);
  assert.equal(live.blocks[0].heading, 'Edited');
  assert.equal(live.blocks[1].text, 'Edited');
  const detached = roundTrip(written, { op: 'unbind-field', id: 'h' }, 'bind-field');
  const newer = applyBindingOp(detached, { op: 'set-bound-value', id: 'p', value: 'Newer' }).state;
  assert.equal(projectSectionWithDoc(newer.section, newer.doc).blocks[0].heading, 'Edited');
});

test('doc edits undo to missing, undefined, null and existing nested slots exactly', () => {
  const docs = [{}, { hero: undefined }, { hero: null }, { hero: {} },
    { hero: { subtitle: undefined, note: 'Keep' } }, { hero: { subtitle: 'Before', note: 'Keep' } }];
  const before = fixture();
  for (const doc of docs) {
    const bound = applyBindingOp({ ...before, doc }, { op: 'bind-field', id: 'h', field: 'hero.subtitle' }).state;
    const written = roundTrip(bound, { op: 'set-bound-value', id: 'h', value: '' }, 'set-bound-value');
    assert.equal(written.doc.hero['subtitle'], '');
  }
});

test('adding a field, binding it and seeding its value are one reversible op', () => {
  const before = applyBindingOp(fixture(), { op: 'bind-field', id: 'h', field: 'title' }).state;
  const field = /** @type {const} */ ({ name: 'summary.heading', type: 'text', title: 'Summary', required: true });
  for (const doc of [before.doc, { ...before.doc, summary: { heading: 'Existing', note: 'Keep' } }]) {
    const done = roundTrip({ ...before, doc }, {
      op: 'add-doc-field', field, bindBlockId: 'h', initialValue: 'Seeded',
    }, 'remove-doc-field');
    assert.deepEqual(done.schema.fields.at(-1), field);
    assert.deepEqual(done.section.blocks[0].binding, { field: 'summary.heading' });
    assert.equal(projectSectionWithDoc(done.section, done.doc).blocks[0].heading, 'Seeded');
    assert.deepEqual(validateBindings(done.section, done.doc, done.schema), []);
  }
  const optional = roundTrip(before, {
    op: 'add-doc-field', field: { name: 'enabled', type: 'boolean', title: 'Enabled' },
  }, 'remove-doc-field');
  assert.equal(optional.section, before.section);
  assert.equal(optional.doc, before.doc);
});

test('removing a field snapshots every attached block and restores schema order and content on undo', () => {
  let before = fixture();
  for (const id of ['h', 'p']) before = applyBindingOp(before, { op: 'bind-field', id, field: 'hero.subtitle' }).state;
  const done = roundTrip(before, { op: 'remove-doc-field', field: 'hero.subtitle' }, 'add-doc-field');
  assert.deepEqual(done.schema.fields.map(({ name }) => name), ['title', 'cover']);
  assert.deepEqual(done.doc.hero, {});
  for (const block of done.section.blocks.slice(0, 2)) {
    assert.equal(Object.hasOwn(block, 'binding'), false);
    assert.equal(block.text, 'Subtitle');
  }
});

test('unbind snapshots media slots and rich content alongside local block metadata', () => {
  let before = applyBindingOp(fixture(), { op: 'bind-field', id: 'i', field: 'cover' }).state;
  const detached = roundTrip(before, { op: 'unbind-field', id: 'i' }, 'bind-field');
  assert.deepEqual(detached.section.blocks[2], {
    type: 'figure', id: 'i', src: '/new.png', alt: 'Leaf', caption: 'Caption', content: before.doc.cover,
  });
  const body = { blocks: [{ type: 'text', text: 'Body' }] };
  before = applyBindingOp(before, {
    op: 'add-doc-field', field: { name: 'body', type: 'portableDoc', title: 'Body' }, bindBlockId: 'p',
  }).state;
  const rich = roundTrip(before, { op: 'set-bound-value', id: 'p', value: body }, 'set-bound-value');
  const standalone = roundTrip(rich, { op: 'unbind-field', id: 'p' }, 'bind-field');
  assert.deepEqual(standalone.section.blocks[1], { type: 'text', id: 'p', content: body });
  assert.notEqual(rich.doc.body, body);
  assert.notEqual(standalone.section.blocks[1].content, rich.doc.body);
});

test('refusals leave the section, schema and doc intact', () => {
  const before = fixture();
  const snapshot = structuredClone(before);
  /** @type {[import('./binding.js').BindingOp, string][]} */
  const cases = [
    [{ op: 'bind-field', id: 'h', field: 'cover' }, 'binding-type'],
    [{ op: 'bind-field', id: 'h', field: 'missing' }, 'binding-field'],
    [{ op: 'bind-field', id: 'missing', field: 'title' }, 'block'],
    [{ op: 'bind-field', id: 'h', field: 'hero.__proto__.title' }, 'binding-path'],
    [{ op: 'set-bound-value', id: 'h', value: 'Unbound' }, 'binding'],
    [{ op: 'remove-doc-field', field: 'constructor' }, 'binding-path'],
    [{ op: 'add-doc-field', field: before.schema.fields[0] }, 'field-exists'],
    [{ op: 'add-doc-field', field: { name: 'hero', type: 'string', title: 'Hero' } }, 'binding-path'],
    [{ op: 'add-doc-field', field: { name: 'x.prototype', type: 'string', title: 'Unsafe' } }, 'binding-path'],
    [{ op: 'add-doc-field', field: { name: 'live', type: 'number', title: 'Live' },
      initialValue: 'X' }, 'binding-value'],
    [{ op: 'add-doc-field', field: { name: 'new', type: 'number', title: 'New' }, bindBlockId: 'h' }, 'binding-type'],
  ];
  for (const [op, code] of cases) assert.throws(() => applyBindingOp(before, op), { code });
  assert.deepEqual(before, snapshot);
});

test('value writes reject wrong types and paths crossing scalars or getters', () => {
  const before = fixture();
  const bound = applyBindingOp(before, { op: 'bind-field', id: 'h', field: 'hero.subtitle' }).state;
  assert.throws(() => applyBindingOp(bound, { op: 'set-bound-value', id: 'h', value: 3 }), { code: 'binding-value' });
  for (const doc of [{ hero: 'Existing' }, { get hero() { throw new Error('getter was called'); } }]) {
    assert.throws(() => applyBindingOp({ ...bound, doc }, { op: 'set-bound-value', id: 'h', value: 'Edit' }),
      { code: 'binding-path' });
  }
});

test('unbinding a custom value block retains a false value alongside its label', () => {
  const before = fixture();
  before.section.blocks.push({ id: 'flag', type: 'toggle', text: 'Enabled' });
  const bound = applyBindingOp(before, {
    op: 'add-doc-field', field: { name: 'enabled', type: 'boolean', title: 'Enabled' },
    bindBlockId: 'flag', initialValue: false,
  }).state;
  const detached = roundTrip(bound, { op: 'unbind-field', id: 'flag' }, 'bind-field');
  const block = detached.section.blocks.at(-1);
  assert.equal(resolveBlockValue(block, detached.doc), false);
  assert.equal(block.text, 'Enabled');
});
