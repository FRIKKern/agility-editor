import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBlockValue } from './binding.js';
import {
  isTier1Surface, normalizeSurfaceIntent as normalize, resolveSurfaceIntent as resolve,
  SURFACE_STAGES, SurfaceIntentError, TIER_1_SURFACES, validateSurfaceIntent as validate,
} from './surface-intent.js';

/** @typedef {import('./surface-intent.js').SurfaceQuery} SurfaceQuery */
/** @typedef {import('./surface-intent.js').SurfaceOverride} SurfaceOverride */

const [safe, taste] = SURFACE_STAGES;
/** @type {SurfaceQuery} */ const docTarget = { surface: 'email', scope: 'doc' };
/** @type {SurfaceQuery} */ const intro = { surface: 'email', scope: 'section', sectionId: 'intro' };
/** @type {SurfaceQuery} */ const hero = { surface: 'email', scope: 'block', sectionId: 'intro', blockId: 'hero' };
const defaults = { visible: true, density: 'normal', mediaMode: 'native' };
const docPatch = { ...docTarget, stage: safe, visible: false };

/** @param {unknown} input @param {string} path @param {string} code */
function invalidIntent(input, path, code) {
  const findings = validate(input);
  assert.equal(findings[0]?.path, `surfaceIntent${path}`);
  assert.equal(findings[0]?.code, code);
  assert.throws(() => normalize(input), (error) => {
    assert.ok(error instanceof SurfaceIntentError);
    assert.deepEqual(error.findings, findings);
    return true;
  });
}

/** @param {unknown} query @param {string} path @param {string} code */
function invalidQuery(query, path, code) {
  assert.throws(() => resolve([], /** @type {SurfaceQuery} */ (query)), (error) => {
    assert.ok(error instanceof SurfaceIntentError);
    assert.equal(error.findings[0].path, `target${path}`);
    assert.equal(error.findings[0].code, code);
    return true;
  });
}

test('accepts exactly the three Tier-1 IDs', () => {
  assert.deepEqual(TIER_1_SURFACES, ['web', 'email', 'tui']);
  assert.deepEqual(SURFACE_STAGES, ['safe-checkpoint', 'taste-layer']);
  assert.ok(Object.isFrozen(TIER_1_SURFACES));
  assert.ok(Object.isFrozen(SURFACE_STAGES));
  for (const surface of ['web', 'email', 'tui']) {
    assert.equal(isTier1Surface(surface), true);
    assert.deepEqual(validate([{ ...docPatch, surface }]), []);
  }
  for (const surface of ['mail', 'markdown', 'pdf', 'print', 'docx', 'epub', 'Email', 'web ', '', null, undefined, 1]) {
    assert.equal(isTier1Surface(surface), false);
    invalidIntent([{ ...docPatch, surface }], '[0].surface', 'unsupported-surface');
    invalidQuery({ ...docTarget, surface }, '.surface', 'unsupported-surface');
  }
});

test('omitted metadata resolves to defaults', () => {
  assert.deepEqual(validate(), []);
  assert.deepEqual(normalize(), []);
  assert.deepEqual(normalize([]), []);
  for (const query of [docTarget, intro, hero]) {
    assert.deepEqual(resolve(undefined, query), defaults);
    assert.deepEqual(resolve([], { ...query, stage: taste }), defaults);
  }
});

test('normalization is stable under reordering and a JSON round trip', () => {
  const input = [
    { visible: false, stage: safe, scope: 'doc', surface: 'tui' },
    { stage: taste, sectionId: 'z', scope: 'section', surface: 'email', mediaMode: 'alt-text' },
    { sectionId: 'z', surface: 'email', density: 'compact', scope: 'section', stage: safe },
    { sectionId: 'A', mediaMode: 'native', density: 'normal', visible: true,
      stage: safe, scope: 'section', surface: 'email' },
    { visible: true, scope: 'doc', surface: 'web', stage: safe },
  ];
  const expected = [
    { surface: 'web', stage: safe, scope: 'doc', visible: true },
    { surface: 'email', stage: safe, scope: 'section', sectionId: 'A',
      visible: true, density: 'normal', mediaMode: 'native' },
    { surface: 'email', stage: safe, scope: 'section', sectionId: 'z', density: 'compact' },
    { surface: 'email', stage: taste, scope: 'section', sectionId: 'z', mediaMode: 'alt-text' },
    { surface: 'tui', stage: safe, scope: 'doc', visible: false },
  ];
  const normal = normalize(input);
  const permuted = input.toReversed().map((entry) => Object.fromEntries(Object.entries(entry).reverse()));
  assert.equal(JSON.stringify(normal), JSON.stringify(expected));
  assert.equal(JSON.stringify(normalize(permuted)), JSON.stringify(expected));
  assert.equal(JSON.stringify(normalize(JSON.parse(JSON.stringify(normal)))), JSON.stringify(expected));
});

test('normalization detaches frozen and null-prototype data', () => {
  const entry = Object.freeze(Object.assign(Object.create(null), docPatch));
  const input = Object.freeze([entry]);
  const normalized = normalize(input);
  assert.deepEqual(normalized, [docPatch]);
  assert.notEqual(normalized[0], entry);
  normalized[0].visible = true;
  assert.equal(entry.visible, false);
  assert.equal(resolve(input, docTarget).visible, false);
});

test('duplicate targets fail even with disjoint patches', () => {
  const second = { ...docTarget, stage: safe, density: 'normal' };
  invalidIntent([docPatch, second], '[1]', 'surface-duplicate');
  invalidIntent([docPatch, docPatch], '[1]', 'surface-duplicate');
});

test('override lists need dense, enumerable data entries', () => {
  for (const value of [null, {}, 'overrides', Array(1), Object.assign([docPatch], { extra: true }),
    Object.assign([docPatch], { [Symbol('extra')]: true }), new (class extends Array {})()]) {
    invalidIntent(value, '', 'surface-list');
  }
  const compensatingKey = Object.assign(Array(1), { extra: true });
  const hidden = Object.defineProperty([docPatch], '0', { enumerable: false });
  const accessor = Object.defineProperty([], '0', {
    enumerable: true, get() { assert.fail('read list accessor'); },
  });
  for (const value of [compensatingKey, hidden, accessor]) {
    invalidIntent(value, '[0]', 'surface-data');
  }
});

test('records reject unsupported shapes and hidden or computed properties', () => {
  for (const value of [null, undefined, [], 1, Object.create(docPatch), new Date(0)]) {
    invalidIntent([value], '[0]', 'surface-record');
  }
  const accessor = { ...docTarget, stage: safe, get visible() { return assert.fail('read record accessor'); } };
  invalidIntent([accessor], '[0].visible', 'surface-data');
  const hidden = Object.defineProperty({ ...docPatch }, 'density', { value: 'normal' });
  invalidIntent([hidden], '[0].density', 'surface-data');
  invalidIntent([{ ...docPatch, [Symbol('extra')]: true }], '[0].Symbol(extra)', 'surface-key');
});

test('stage and scope determine valid target IDs', () => {
  const { stage, ...withoutStage } = docPatch;
  const section = { ...intro, stage, visible: false };
  const block = { ...hero, stage, visible: true };
  for (const [entry, field, code] of [
    [withoutStage, 'stage', 'surface-stage'], [{ ...docPatch, stage: 1 }, 'stage', 'surface-stage'],
    [{ ...docPatch, stage: 'TASTE-LAYER' }, 'stage', 'surface-stage'],
    [{ ...docPatch, scope: 'page' }, 'scope', 'surface-scope'],
    [{ ...docPatch, sectionId: 'intro' }, 'sectionId', 'surface-id'],
    [{ ...docPatch, blockId: undefined }, 'blockId', 'surface-id'],
    [{ ...section, sectionId: undefined }, 'sectionId', 'surface-id'],
    [{ ...section, sectionId: '' }, 'sectionId', 'surface-id'],
    [{ ...section, blockId: 'hero' }, 'blockId', 'surface-id'],
    [{ ...block, blockId: ' hero' }, 'blockId', 'surface-id'],
    [{ ...block, blockId: 1 }, 'blockId', 'surface-id'],
    [{ ...block, sectionId: null }, 'sectionId', 'surface-id'],
  ]) {
    invalidIntent([entry], `[0].${field}`, String(code));
  }
});

test('presentation is a nonempty patch of exact domain values', () => {
  invalidIntent([{ ...docTarget, stage: safe }], '[0]', 'surface-empty');
  for (const [field, value] of [
    ['visible', 'false'], ['visible', 0], ['visible', undefined],
    ['density', 'NORMAL'], ['density', null], ['density', 1],
    ['mediaMode', 'embed-source'], ['mediaMode', {}], ['mediaMode', undefined],
  ]) {
    invalidIntent([{ ...docPatch, [String(field)]: value }], `[0].${field}`, 'surface-value');
  }
});

test('patches cascade by scope within a surface', () => {
  /** @type {SurfaceOverride[]} */ const intent = [
    { ...hero, stage: safe, visible: true },
    { ...intro, stage: safe, mediaMode: 'static' },
    { ...docTarget, surface: 'tui', stage: safe, mediaMode: 'alt-text' },
    { ...docPatch, density: 'spacious' },
  ];
  assert.deepEqual(resolve(intent, docTarget), { visible: false, density: 'spacious', mediaMode: 'native' });
  assert.deepEqual(resolve(intent, intro), {
    visible: false, density: 'spacious', mediaMode: 'static',
  });
  assert.deepEqual(resolve(intent, hero), { visible: true, density: 'spacious', mediaMode: 'static' });
  assert.deepEqual(resolve(intent, { ...hero, sectionId: 'other' }), {
    visible: false, density: 'spacious', mediaMode: 'native',
  });
  assert.deepEqual(resolve(intent, { ...hero, surface: 'tui' }), { ...defaults, mediaMode: 'alt-text' });
});

test('taste layers by scope and can return to the checkpoint', () => {
  /** @type {SurfaceOverride[]} */ const intent = [
    { ...hero, stage: taste, mediaMode: 'alt-text' },
    { ...hero, stage: safe, density: 'normal' },
    { ...intro, stage: taste, density: 'spacious', visible: false },
    { ...intro, stage: safe, visible: true, mediaMode: 'static' },
    { ...docTarget, stage: taste, density: 'compact' },
    { ...docTarget, stage: safe, density: 'spacious' },
  ];
  const checkpoint = { ...defaults, mediaMode: 'static' };
  assert.deepEqual(resolve(intent, hero), checkpoint);
  assert.deepEqual(resolve(intent, { ...intro, stage: taste }), {
    visible: false, density: 'spacious', mediaMode: 'static',
  });
  const candidate = resolve(intent, { ...hero, stage: taste });
  assert.deepEqual(candidate, { visible: false, density: 'normal', mediaMode: 'alt-text' });
  candidate.density = 'compact';
  assert.deepEqual(resolve(intent, { ...hero, stage: safe }), checkpoint);
  assert.equal(resolve(intent, { ...hero, stage: taste }).density, 'normal');
});

test('block IDs are scoped to a section or the doc', () => {
  /** @type {SurfaceOverride[]} */ const intent = [
    { ...hero, stage: safe, mediaMode: 'alt-text' },
    { ...hero, sectionId: '__proto__', stage: safe, mediaMode: 'static' },
    { ...docTarget, scope: 'block', blockId: 'hero', stage: safe, density: 'compact' },
  ];
  assert.equal(resolve(intent, hero).mediaMode, 'alt-text');
  assert.equal(resolve(intent, { ...hero, sectionId: '__proto__' }).mediaMode, 'static');
  assert.deepEqual(resolve(intent, { ...docTarget, scope: 'block', blockId: 'hero' }), {
    ...defaults, density: 'compact',
  });
});

test('resolution rejects invalid queries and metadata', () => {
  invalidQuery(null, '', 'surface-record');
  invalidQuery({ ...docTarget, stage: undefined }, '.stage', 'surface-stage');
  invalidQuery({ ...docTarget, scope: 'block' }, '.blockId', 'surface-id');
  invalidQuery({ ...docTarget, visible: true }, '.visible', 'surface-key');
  assert.throws(() => resolve([{ ...docPatch, surface: 'tui', visible: 'false' }], docTarget),
    SurfaceIntentError);
});

test('overrides preserve canonical prose and live bindings', () => {
  const binding = Object.freeze(/** @type {const} */ ({ field: 'story.title', mode: 'text', fallback: 'Fallback' }));
  const block = Object.freeze({ id: 'hero', type: 'heading', heading: 'Canonical heading', binding });
  const doc = Object.freeze({ fields: Object.freeze({ story: Object.freeze({ title: 'Live title' }) }), block });
  const before = JSON.stringify(doc);
  for (const stage of SURFACE_STAGES) {
    const override = { ...hero, stage, visible: false, mediaMode: 'alt-text' };
    for (const key of ['heading', 'text', 'content', 'binding', 'fields', 'boundFieldRefs', 'doc.field', '__proto__']) {
      invalidIntent([{ ...override, [key]: 'Replacement' }], `[0].${key}`, 'surface-key');
    }
    assert.deepEqual(resolve([override], { ...hero, stage }), {
      ...defaults, visible: false, mediaMode: 'alt-text',
    });
    assert.equal(JSON.stringify(doc), before);
    assert.equal(doc.block.binding, binding);
    assert.equal(resolveBlockValue(doc.block, doc.fields), 'Live title');
  }
});
