import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diffSurfaceTokenProfiles as diffProfiles, getSurfaceTokens as getTokens,
  validateSurfaceTokenOverride as validateOverride,
} from './surface-tokens.js';

test('defines the canonical Web, Email and TUI geometry', () => {
  assert.deepEqual(getTokens('web'), {
    layoutMode: 'freeform-grid', unit: 'px', spacingStep: 8,
    typographyScale: [16, 24, 32], lineHeightRatio: 1.5, measure: 720, maxWidth: 1440,
  });
  assert.deepEqual(getTokens('email'), {
    layoutMode: 'linear-flow', unit: 'px', spacingStep: 4,
    typographyScale: [16, 24, 28], lineHeightRatio: 1.5, measure: 560, maxWidth: 600,
  });
  assert.deepEqual(getTokens('tui'), {
    layoutMode: 'cell-grid', unit: 'cells', spacingStep: 1,
    typographyScale: [1, 1, 1], lineHeightRatio: 1, measure: 80, columnCaps: [80, 120],
  });
  assert.equal(getTokens('mail'), getTokens('email'));
});

test('resolves exact surface IDs without coercion at every entry point', () => {
  const coercible = { [Symbol.toPrimitive]() { assert.fail('Unexpected coercion'); } };
  for (const id of ['Web', 'mail ', 'pdf', 'constructor', '__proto__', null, undefined, 0, ['web'], coercible]) {
    assert.throws(() => getTokens(id), RangeError);
    assert.throws(() => validateOverride(id, {}), RangeError);
    assert.throws(() => diffProfiles(id, 'web'), RangeError);
    assert.throws(() => diffProfiles('web', id), RangeError);
  }
});

test('validates a partial override and accepts plain records with a null prototype', () => {
  const patch = {
    maxWidth: 1000, measure: 640, spacingStep: 32, typographyScale: [8, 32, 96],
    layoutMode: 'linear-flow', unit: 'px', lineHeightRatio: 1.25,
  };
  const result = validateOverride('web', Object.assign(Object.create(null), patch));
  assert.deepEqual(result, patch);
  assert.deepEqual(Object.keys(result), Object.keys(patch).sort());
  assert.deepEqual(validateOverride('tui', {}), {});
});

test('accepts the Email sheet cap and narrower measures through either spelling', () => {
  for (const id of ['email', 'mail']) {
    const largest = { measure: 600, maxWidth: 600 };
    const narrower = { measure: 480, maxWidth: 520, typographyScale: [14, 20, 24] };
    assert.deepEqual(validateOverride(id, largest), largest);
    assert.deepEqual(validateOverride(id, narrower), narrower);
    assert.throws(() => validateOverride(id, { maxWidth: 601 }), /maxWidth.*600/);
    assert.throws(() => validateOverride(id, { measure: 601 }), /measure.*600/);
    assert.throws(() => validateOverride(id, { maxWidth: 559 }), /measure.*effective width/);
  }
});

test('bounds terminal caps at 80 and 120 whole columns and fits measure within the narrow cap', () => {
  const largest = { measure: 80, columnCaps: [80, 120] };
  const narrower = { measure: 64, columnCaps: [70, 100], spacingStep: 8 };
  assert.deepEqual(validateOverride('tui', largest), largest);
  assert.deepEqual(validateOverride('tui', narrower), narrower);
  for (const columnCaps of [[81, 120], [80, 121], [80, 79], [0, 120], [80, 120.5], [NaN, 120]]) {
    assert.throws(() => validateOverride('tui', { columnCaps }), RangeError);
  }
  assert.throws(() => validateOverride('tui', { measure: 81 }), /measure.*80/);
  assert.throws(() => validateOverride('tui', { columnCaps: [79, 120] }), /measure.*narrow column cap/);
});

test('enforces numeric types, finite values, bounds and typography order', () => {
  for (const value of ['8', true, null, undefined, 8n, Object(8), {}, []]) {
    assert.throws(() => validateOverride('web', { spacingStep: value }), TypeError);
  }
  for (const value of [NaN, Infinity, -Infinity, -1, 0, -0, 1.5, 33]) {
    assert.throws(() => validateOverride('web', { spacingStep: value }), RangeError);
  }
  for (const patch of [
    { maxWidth: 1441 }, { measure: -1 }, { lineHeightRatio: 2.01 }, { lineHeightRatio: 0.99 },
    { lineHeightRatio: Infinity }, { typographyScale: [7, 24, 32] }, { typographyScale: [16, 24, 97] },
    { typographyScale: [16, 15, 32] }, { typographyScale: [16, 32, 24] }, { typographyScale: [16, 24, NaN] },
  ]) {
    assert.throws(() => validateOverride('web', patch), RangeError);
  }
  const endpoints = { maxWidth: 1440, measure: 1440, spacingStep: 1, lineHeightRatio: 2 };
  assert.deepEqual(validateOverride('web', endpoints), endpoints);
  assert.throws(() => validateOverride('email', { typographyScale: [16, 24, 73] }), RangeError);
  assert.throws(() => validateOverride('tui', { typographyScale: [1, 1, 2] }), RangeError);
  assert.throws(() => validateOverride('tui', { spacingStep: 9 }), RangeError);
  assert.throws(() => validateOverride('tui', { lineHeightRatio: 1.01 }), RangeError);
});

test('allows only declared token keys and surface-specific enum values', () => {
  for (const key of ['palette', 'foreground', 'fontFamily', 'columnCaps', '__proto__', 'constructor']) {
    assert.throws(() => validateOverride('web', { [key]: 1 }), RangeError);
  }
  assert.throws(() => validateOverride('tui', { maxWidth: 120 }), RangeError);
  assert.throws(() => validateOverride('web', { layoutMode: 'cell-grid' }), RangeError);
  assert.throws(() => validateOverride('email', { layoutMode: 'freeform-grid' }), RangeError);
  assert.throws(() => validateOverride('tui', { unit: 'px' }), RangeError);
  assert.throws(() => validateOverride('web', { unit: Object('px') }), RangeError);
  assert.throws(() => validateOverride('web', { [Symbol('measure')]: 600 }), TypeError);
});

test('rejects nonrecord overrides and custom prototypes', () => {
  class Override {}
  const custom = Object.create({ get spacingStep() { return assert.fail('Unexpected inherited getter'); } });
  for (const input of [null, 3, 'measure', false, [], Array.prototype, new Override(), custom, new Date(), () => {}]) {
    assert.throws(() => validateOverride('web', input), /plain object/);
    assert.throws(() => diffProfiles('web', 'tui', input), /plain object/);
  }
  assert.throws(() => validateOverride('web', undefined), TypeError);
});

test('rejects accessors and hidden properties at the map, token and array levels', () => {
  const getter = () => assert.fail('Unexpected getter');
  const setter = () => assert.fail('Unexpected setter');
  for (const descriptor of [{ get: getter }, { set: setter }]) {
    const map = Object.defineProperty({}, 'web', { ...descriptor, enumerable: true });
    const token = Object.defineProperty({}, 'spacingStep', { ...descriptor, enumerable: true });
    const scale = Object.defineProperty([16, 24, 32], '0', { ...descriptor, enumerable: true });
    assert.throws(() => diffProfiles('web', 'email', map), /own data properties/);
    assert.throws(() => validateOverride('web', token), /own data properties/);
    assert.throws(() => validateOverride('web', { typographyScale: scale }), /own data properties/);
  }
  const hiddenMap = Object.defineProperty({}, 'web', { value: {} });
  const hiddenToken = Object.defineProperty({}, 'measure', { value: 500 });
  const caps = Object.defineProperty([80, 120], '1', { enumerable: false });
  assert.throws(() => diffProfiles('web', 'email', hiddenMap), TypeError);
  assert.throws(() => validateOverride('web', hiddenToken), TypeError);
  assert.throws(() => validateOverride('tui', { columnCaps: caps }), TypeError);
});

test('rejects oversized, sparse and nonstandard arrays', () => {
  class Scale extends Array {}
  const sparse = Array(3);
  sparse[0] = 16;
  sparse[2] = 32;
  const disguised = Object.assign(Array(3), { 0: 16, 2: 32, extra: 24 });
  const noProto = Object.setPrototypeOf([16, 24, 32], null);
  const millionSlots = Array(1_000_000);
  Object.defineProperty(millionSlots, '0', { get() { assert.fail('Unexpected array getter'); } });
  for (const typographyScale of [[], [16, 24], [16, 24, 32, 40], millionSlots]) {
    assert.throws(() => validateOverride('web', { typographyScale }), /exactly 3 entries/);
  }
  for (const typographyScale of [sparse, disguised, noProto, new Scale(16, 24, 32), { length: 3 }, '16,24,32']) {
    assert.throws(() => validateOverride('web', { typographyScale }), TypeError);
  }
  for (const key of ['extra', Symbol('extra')]) {
    const typographyScale = Object.assign([16, 24, 32], { [key]: 48 });
    assert.throws(() => validateOverride('web', { typographyScale }), /only indexed entries/);
  }
  assert.throws(() => validateOverride('tui', { columnCaps: Array(1_000_000) }), /exactly 2 entries/);
});

test('diffs profiles by ascending token key and reverses left and right values', () => {
  const expected = [
    { key: 'columnCaps', left: undefined, right: [80, 120] },
    { key: 'layoutMode', left: 'freeform-grid', right: 'cell-grid' },
    { key: 'lineHeightRatio', left: 1.5, right: 1 },
    { key: 'maxWidth', left: 1440, right: undefined },
    { key: 'measure', left: 720, right: 80 },
    { key: 'spacingStep', left: 8, right: 1 },
    { key: 'typographyScale', left: [16, 24, 32], right: [1, 1, 1] },
    { key: 'unit', left: 'px', right: 'cells' },
  ];
  assert.deepEqual(diffProfiles('web', 'tui'), expected);
  assert.deepEqual(diffProfiles('tui', 'web'),
    expected.map(({ key, left, right }) => ({ key, left: right, right: left })));
  assert.deepEqual(diffProfiles('email', 'mail'), []);
});

test('applies overrides by canonical ID and compares equal arrays by content', () => {
  const web = { layoutMode: 'linear-flow', typographyScale: [14, 20, 24], measure: 560, maxWidth: 600 };
  const mail = { typographyScale: [14, 20, 24] };
  const expected = [{ key: 'spacingStep', left: 8, right: 4 }];
  const map = Object.assign(Object.create(null), { web, mail });
  assert.deepEqual(diffProfiles('web', 'email', map), expected);
  assert.deepEqual(diffProfiles('web', 'mail', { email: mail, web }), expected);
  assert.deepEqual(diffProfiles('mail', 'email', { mail }), []);
});

test('validates the whole override map and rejects duplicate Email spellings', () => {
  for (const map of [{ mail: {}, email: {} }, { email: { measure: 550 }, mail: { measure: 550 } }]) {
    assert.throws(() => diffProfiles('web', 'tui', map), /one key for Email/);
  }
  const hiddenAlias = Object.defineProperty({ email: {} }, 'mail', { get() { assert.fail('Unexpected getter'); } });
  assert.throws(() => diffProfiles('web', 'tui', hiddenAlias), /one key for Email/);
  assert.throws(() => diffProfiles('web', 'web', { tui: { columnCaps: [80, 121] } }), RangeError);
  assert.throws(() => diffProfiles('web', 'tui', { pdf: {} }), RangeError);
  assert.throws(() => diffProfiles('web', 'tui', { ['__proto__']: {} }), RangeError);
  assert.throws(() => diffProfiles('web', 'tui', { [Symbol('web')]: {} }), TypeError);
  assert.throws(() => diffProfiles('web', 'tui', { web: undefined }), TypeError);
});

/** @param {unknown} value */
function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const entry of Object.values(value)) assertFrozen(entry);
}

test('freezes canonical profiles, detached patches and nested diff values', () => {
  for (const id of ['web', 'email', 'mail', 'tui']) assertFrozen(getTokens(id));
  const supplied = { typographyScale: [16, 20, 24] };
  const patch = validateOverride('web', supplied);
  const diff = diffProfiles('web', 'tui', { web: supplied });
  assertFrozen(patch);
  assertFrozen(diff);
  assertFrozen(diffProfiles('web', 'web'));
  supplied.typographyScale[0] = 12;
  assert.deepEqual(patch.typographyScale, [16, 20, 24]);
  assert.deepEqual(diff.find(({ key }) => key === 'typographyScale')?.left, [16, 20, 24]);
  assert.throws(() => Object.defineProperty(getTokens('web'), 'spacingStep', { value: 16 }), TypeError);
  assert.throws(() => Object.defineProperty(patch.typographyScale, '0', { value: 12 }), TypeError);
  assert.throws(() => Object.defineProperty(diff, '0', { value: {} }), TypeError);
  assert.throws(() => Object.defineProperty(diff[0].right, '0', { value: 65 }), TypeError);
});
