import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TIER1_SURFACE_IDS, TIER1_SURFACES, describeTier1Surface, isTier1Surface,
  normalizeSurfaceId, normalizeSurfaceSet, toLegacySurfaceId,
} from './surface-id.js';

test('registers exactly the Tier-1 surfaces in ADR order', () => {
  assert.deepEqual(TIER1_SURFACE_IDS, ['web', 'email', 'tui']);
  assert.deepEqual(Object.keys(TIER1_SURFACES), ['web', 'email', 'tui']);
  for (const id of TIER1_SURFACE_IDS) {
    assert.equal(TIER1_SURFACES[id].id, id);
    assert.equal(describeTier1Surface(id), TIER1_SURFACES[id]);
  }
});

test('recognizes canonical IDs and round-trips the legacy spelling', () => {
  for (const [input, canonical, legacy] of [
    ['web', 'web', 'web'], ['email', 'email', 'mail'], ['mail', 'email', 'mail'], ['tui', 'tui', 'tui'],
  ]) {
    assert.equal(isTier1Surface(input), true);
    assert.equal(normalizeSurfaceId(input), canonical);
    assert.equal(toLegacySurfaceId(input), legacy);
    assert.equal(normalizeSurfaceId(legacy), canonical);
    assert.equal(toLegacySurfaceId(canonical), legacy);
  }
  assert.equal(describeTier1Surface('mail'), describeTier1Surface('email'));
});

test('rejects Tier-2 formats, reserved frame names, and unrelated IDs', () => {
  for (const id of ['markdown', 'pdf', 'print', 'word', 'docx', 'epub', 'page', 'cell', 'wiki', 'config']) {
    assert.equal(isTier1Surface(id), false);
    for (const lookup of [normalizeSurfaceId, toLegacySurfaceId, describeTier1Surface]) {
      assert.throws(() => lookup(id), {
        name: 'RangeError', message: `Unsupported Tier-1 surface "${id}". Expected web, email (alias mail), or tui.`,
      });
    }
  }
});

test('requires exact tokens and ignores inherited object keys', () => {
  for (const id of ['', 'Web', 'EMAIL', 'Mail', 'web ', '\ttui', 'e-mail', '__proto__', 'constructor', 'toString']) {
    assert.equal(isTier1Surface(id), false);
    assert.throws(() => normalizeSurfaceId(id), RangeError);
  }
});

test('rejects non-string IDs without coercion', () => {
  const coercible = { [Symbol.toPrimitive]() { throw new Error('Unexpected coercion'); } };
  for (const id of [undefined, null, 0, false, Symbol('web'), ['web'], Object.create(null), coercible]) {
    assert.equal(isTier1Surface(id), false);
    for (const lookup of [normalizeSurfaceId, toLegacySurfaceId, describeTier1Surface]) {
      assert.throws(() => lookup(id), { name: 'RangeError', message: /Expected web, email \(alias mail\), or tui/ });
    }
  }
});

test('normalizes, deduplicates, and orders sets independently of the supplied order', () => {
  const input = Object.freeze(['tui', 'mail', 'web', 'email', 'tui']);
  const expected = ['web', 'email', 'tui'];
  assert.deepEqual(normalizeSurfaceSet(input), expected);
  assert.deepEqual(normalizeSurfaceSet(new Set(['email', 'tui', 'web', 'mail'])), expected);
  assert.deepEqual(input, ['tui', 'mail', 'web', 'email', 'tui']);
  assert.deepEqual(normalizeSurfaceSet(normalizeSurfaceSet(input)), expected);
});

test('supports empty sets and returns a fresh array for a subset', () => {
  assert.deepEqual(normalizeSurfaceSet([]), []);
  assert.deepEqual(normalizeSurfaceSet(new Set()), []);
  const input = ['tui', 'mail'].values();
  const result = normalizeSurfaceSet(input);
  assert.deepEqual(result, ['email', 'tui']);
  result.pop();
  assert.deepEqual(normalizeSurfaceSet(['tui', 'mail']), ['email', 'tui']);
});

test('rejects malformed collections and invalid entries in otherwise valid sets', () => {
  for (const input of [undefined, null, 3, 'web', {}, { 0: 'web', length: 1 }, { [Symbol.iterator]: 'web' }]) {
    assert.throws(() => normalizeSurfaceSet(input), {
      name: 'TypeError', message: 'Expected an iterable of Tier-1 surface IDs',
    });
  }
  assert.throws(() => normalizeSurfaceSet(['web', 'mail', 'pdf']), { name: 'RangeError', message: /"pdf"/ });
  assert.throws(() => normalizeSurfaceSet(new Set(['web', null])), { name: 'RangeError', message: /null/ });
  assert.throws(() => normalizeSurfaceSet(Array(1)), { name: 'RangeError', message: /undefined/ });
});

test('describes Web authoring and the wide and compact pixel previews', () => {
  assert.deepEqual(describeTier1Surface('web'), {
    id: 'web', legacyId: 'web', layoutMode: 'freeform-grid',
    capabilities: { canonicalAuthoring: true, fieldBinding: true, inlineNewField: true },
    viewports: [
      { id: 'wide', kin: 'wide', unit: 'px', width: 1440 },
      { id: 'compact', kin: 'compact', unit: 'px', width: 360 },
    ],
  });
});

test('describes Email reading flow and desktop and mobile pixel previews', () => {
  assert.deepEqual(describeTier1Surface('mail'), {
    id: 'email', legacyId: 'mail', layoutMode: 'linear-flow',
    capabilities: { canonicalAuthoring: false, fieldBinding: true, inlineNewField: false },
    viewports: [
      { id: 'desktop', kin: 'sheet', unit: 'px', width: 600 },
      { id: 'mobile', kin: 'compact', unit: 'px', width: 360 },
    ],
  });
});

test('describes TUI cell layout and the wide and narrow terminal previews', () => {
  assert.deepEqual(describeTier1Surface('tui'), {
    id: 'tui', legacyId: 'tui', layoutMode: 'cell-grid',
    capabilities: { canonicalAuthoring: false, fieldBinding: true, inlineNewField: true },
    viewports: [
      { id: 'wide', kin: 'wide', unit: 'cells', width: 160, height: 48 },
      { id: 'narrow', kin: 'compact', unit: 'cells', width: 80 },
    ],
  });
});

test('freezes the registry and every nested part of its descriptions', () => {
  assert.equal(Object.isFrozen(TIER1_SURFACE_IDS), true);
  assert.equal(Object.isFrozen(TIER1_SURFACES), true);
  for (const surface of Object.values(TIER1_SURFACES)) {
    assert.equal(Object.isFrozen(surface), true);
    assert.equal(Object.isFrozen(surface.capabilities), true);
    assert.equal(Object.isFrozen(surface.viewports), true);
    for (const viewport of surface.viewports) assert.equal(Object.isFrozen(viewport), true);
  }
});
