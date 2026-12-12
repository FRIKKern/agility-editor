import assert from 'node:assert/strict';
import test from 'node:test';
import { getElementSlotSpec, listElementSlots, validateElementSlotBinding } from './element-slots.js';

const FIELD_MODES = {
  string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link', boolean: 'value', number: 'value',
};
const SURFACES = ['web', 'email', 'tui'];
const FIELD = 'story.detail';

/** @param {string} slot @param {unknown} type @param {string} surface */
function request(slot = 'title', type = 'text', surface = 'web') {
  return { slot, surface, binding: { field: FIELD }, schema: { fields: [{ name: FIELD, type }] } };
}

function assertIssue(input, code, path) {
  const result = validateElementSlotBinding(input);
  assert.equal(result.ok, false);
  assert.equal(result.binding, undefined);
  assert.deepEqual(result.issues.map(({ severity, code, path }) => ({ severity, code, path })),
    [{ severity: 'error', code, path }]);
  assert.ok(result.issues[0].message);
  assertDeeplyFrozen(result);
}

function assertDeeplyFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) assertDeeplyFrozen(child);
}

function withAccessor(base, key) {
  return Object.defineProperty(base, key, {
    configurable: true, enumerable: true, get() { assert.fail('Input getter ran.'); },
  });
}

test('lists the canonical slots, their cardinality, and their optional defaults', () => {
  const specs = listElementSlots();
  assert.deepEqual(specs.map(({ name, cardinality, fallback }) => [name, cardinality, fallback]), [
    ['title', 'one', undefined], ['subtitle', 'one', ''], ['badge', 'one', undefined],
    ['cta', 'one', undefined], ['meta', 'one', undefined], ['media', 'one', undefined],
    ['body', 'one', undefined], ['caption', 'one', ''], ['items', 'many', undefined],
  ]);
  for (const spec of specs) {
    assert.strictEqual(getElementSlotSpec(spec.name), spec);
    assert.deepEqual(Object.keys(spec.surfaces), SURFACES);
  }
  assert.strictEqual(getElementSlotSpec('action'), getElementSlotSpec('cta'));
  assert.strictEqual(listElementSlots(), specs);
  assertDeeplyFrozen(specs);
  for (const name of ['TITLE', '__proto__', 'constructor', 'prototype', 'toString', null, ['title']]) {
    assert.equal(getElementSlotSpec(name), undefined);
  }
});

test('checks every slot against each existing schema field type on all three surfaces', () => {
  const allowed = {
    title: ['string', 'text'], subtitle: ['string', 'text'], badge: ['string', 'text', 'boolean', 'number'],
    cta: ['url'], meta: ['string', 'text', 'boolean', 'number'], media: ['image'],
    body: ['string', 'text', 'boolean', 'number', 'portableDoc'], caption: ['string', 'text'], items: [],
  };
  for (const [slot, fieldTypes] of Object.entries(allowed)) {
    assert.deepEqual(getElementSlotSpec(slot).fieldTypes, fieldTypes);
    for (const surface of SURFACES) {
      for (const [type, mode] of Object.entries(FIELD_MODES)) {
        const input = request(slot, type, surface);
        if (fieldTypes.includes(type)) {
          const result = validateElementSlotBinding(input);
          assert.equal(result.ok, true);
          assert.equal(result.fieldType, type);
          assert.deepEqual(result.binding, { field: FIELD, mode });
          assertDeeplyFrozen(result);
        } else {
          assertIssue(input, 'binding-type', 'binding');
        }
      }
    }
  }
  for (const type of ['float', 'constructor', '__proto__', null, {}]) {
    assertIssue(request('body', type), 'binding-type', 'binding');
  }
});

test('normalizes the mail and action aliases and reports the actual lowering', () => {
  /** @type {Array<[slot: string, type: string, modes: string[], warnsOn: string[]]>} */
  const modeCases = [
    ['cta', 'url', ['interactive-link', 'link', 'link-text'], ['tui']],
    ['media', 'image', ['responsive-image', 'static-image-or-alt', 'half-block-or-alt'], ['email', 'tui']],
    ['body', 'portableDoc', ['rich-text', 'plain-text', 'plain-text'], ['email', 'tui']],
    ['body', 'text', ['rich-text', 'plain-text', 'plain-text'], []],
  ];
  for (const [slot, type, modes, warnsOn] of modeCases) {
    const spec = getElementSlotSpec(slot);
    for (const [index, surface] of SURFACES.entries()) {
      const result = validateElementSlotBinding(request(slot, type, surface));
      assert.equal(spec.surfaces[surface].mode, modes[index]);
      const warning = { severity: 'warning', code: 'slot-degraded', path: `surfaces.${surface}.${slot}` };
      const issues = result.issues.map(({ severity, code, path }) => ({ severity, code, path }));
      assert.deepEqual(issues, warnsOn.includes(surface) ? [warning] : []);
    }
    assert.deepEqual(validateElementSlotBinding(request(slot, type, 'mail')),
      validateElementSlotBinding(request(slot, type, 'email')));
  }
  const legacy = validateElementSlotBinding(request('action', 'url', 'mail'));
  assert.equal(legacy.surface, 'email');
  assert.equal(legacy.spec.name, 'cta');
  assert.deepEqual(legacy, validateElementSlotBinding(request('cta', 'url', 'email')));
});

test('checks required slots on each surface and accepts authored or bound content', () => {
  for (const surface of [...SURFACES, 'mail']) {
    const canonical = surface === 'mail' ? 'email' : surface;
    assertIssue({ slot: 'title', surface }, 'slot-required', `surfaces.${canonical}.title`);
    assert.equal(validateElementSlotBinding({ slot: 'title', surface, present: true }).ok, true);
    assert.equal(validateElementSlotBinding(request('title', 'text', surface)).ok, true);
    for (const { name, surfaces } of listElementSlots()) {
      assert.equal(surfaces[canonical].required, name === 'title');
      if (name !== 'title') {
        const result = validateElementSlotBinding({ slot: name, surface, present: false });
        assert.equal(result.ok, true);
        assert.deepEqual(result.issues, []);
        assertDeeplyFrozen(result);
      }
    }
  }
  assertIssue({ slot: 'accent', surface: 'web' }, 'slot-unknown', 'slot');
  assertIssue({ slot: 'title', surface: 'desktop' }, 'slot-surface', 'surface');
  assertIssue({ slot: 'title', surface: 'web', present: 'true' }, 'slot-shape', 'present');
});

test('matches exact field paths, infers the mode, and preserves explicit fallbacks', () => {
  const input = request('title');
  const binding = { field: 'doc.story.title', mode: 'text', fallback: '' };
  input.schema.fields.unshift({ name: 'doc.story.title', type: 'string' });
  const result = validateElementSlotBinding({ ...input, binding });
  assert.equal(result.fieldType, 'string');
  assert.deepEqual(result.binding, binding);
  assert.notStrictEqual(result.binding, binding);
  binding.fallback = 'Draft title';
  assert.equal(result.binding.fallback, '');
  assertIssue({ ...input, binding: { field: 'title' } }, 'binding-field', 'binding.field');
  for (const field of ['story..detail', 'story.__proto__', 'constructor.detail', 'story.prototype', '$title', '']) {
    assertIssue({ ...input, binding: { field } }, 'binding-path', 'binding.field');
  }
  assertIssue({ ...input, binding: { field: FIELD, mode: 'rich' } }, 'binding-type', 'binding.mode');
  assertIssue({ ...input, binding: { field: FIELD, fallback: 0 } }, 'binding-fallback', 'binding.fallback');
  const duplicate = request();
  duplicate.schema.fields.push({ name: FIELD, type: 'string' });
  assertIssue(duplicate, 'binding-schema', 'schema.fields');
});

test('rejects accessors on request, binding, schema and field properties without invoking them', () => {
  const cases = [
    ['surface', 'slot-surface', 'surface'], ['slot', 'slot-unknown', 'slot'], ['present', 'slot-shape', 'present'],
    ['binding', 'binding-shape', 'binding'], ['schema', 'binding-schema', 'schema.fields'],
  ];
  for (const [key, code, path] of cases) assertIssue(withAccessor(request(), key), code, path);
  for (const [key, code, path] of [
    ['field', 'binding-path', 'binding.field'], ['mode', 'binding-type', 'binding.mode'],
    ['fallback', 'binding-fallback', 'binding.fallback'],
  ]) {
    const input = request();
    withAccessor(input.binding, key);
    assertIssue(input, code, path);
  }
  for (const key of ['name', 'type']) {
    const input = request();
    withAccessor(input.schema.fields[0], key);
    assertIssue(input, 'binding-schema', 'schema.fields');
  }
  const input = request();
  withAccessor(input.schema, 'fields');
  assertIssue(input, 'binding-schema', 'schema.fields');
});

test('accepts null-prototype data and rejects custom prototypes and inherited properties', () => {
  const input = request();
  const nullRecord = (data) => Object.assign(Object.create(null), data);
  assert.equal(validateElementSlotBinding(nullRecord({
    ...input, binding: nullRecord(input.binding), schema: nullRecord({ fields: [nullRecord(input.schema.fields[0])] }),
  })).ok, true);
  assertIssue(Object.create(withAccessor({}, 'slot')), 'slot-shape', 'slot');
  assertIssue({ ...input, binding: Object.create(input.binding) }, 'binding-shape', 'binding');
  assertIssue({ ...input, schema: Object.create(input.schema) }, 'binding-schema', 'schema.fields');
  assertIssue({ ...input, schema: { fields: [Object.create(input.schema.fields[0])] } },
    'binding-schema', 'schema.fields');
  for (const value of [null, [], new Date(), Object.setPrototypeOf([], null)]) {
    assertIssue(value, 'slot-shape', 'slot');
  }
  const inheritedMode = Object.defineProperty(Object.prototype, 'mode', {
    configurable: true, get() { assert.fail('Inherited input getter ran.'); },
  });
  let result;
  try {
    result = validateElementSlotBinding(input);
  } finally {
    Reflect.deleteProperty(inheritedMode, 'mode');
  }
  assert.equal(result.binding.mode, 'text');
});

test('rejects holes, inherited array entries, accessor entries, and substituted own keys', () => {
  const input = request();
  const field = input.schema.fields[0];
  const sparse = [field];
  sparse.length = 2;
  const substituted = new Array(1);
  Object.defineProperty(substituted, 'extra', { value: field });
  const inherited = Object.setPrototypeOf(new Array(1), withAccessor(Object.create(Array.prototype), '0'));
  for (const fields of [sparse, substituted, inherited, withAccessor([field], '0'), { 0: field, length: 1 }]) {
    assertIssue({ ...input, schema: { fields } }, 'binding-schema', 'schema.fields');
  }
});
