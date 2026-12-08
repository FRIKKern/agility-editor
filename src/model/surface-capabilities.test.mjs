import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSurfaceSupport, getSurfaceCapabilities, supportsSurfaceFeature } from './surface-capabilities.js';
import { describeTier1Surface, TIER1_SURFACE_IDS } from './surface-id.js';

const expected = {
  web: {
    tier: 1, layout: 'freeform-grid', breakpoints: 'viewport-width',
    media: ['rasterImages', 'svgImages'], actions: 'native-controls', darkMode: 'theme-tokens',
    features: ['layout.grid', 'actions.links', 'actions.controls', 'darkMode.tokens'],
  },
  email: {
    tier: 1, layout: 'linear-flow', breakpoints: 'fluid-sheet',
    media: ['rasterImages'], actions: 'links-only', darkMode: 'client-dependent',
    features: ['actions.links', 'darkMode.tokens'],
  },
  tui: {
    tier: 1, layout: 'cell-grid', breakpoints: 'terminal-columns',
    media: ['halfBlockArt'], actions: 'keyboard-controls', darkMode: 'terminal-palette',
    features: ['layout.grid', 'actions.controls'],
  },
  'markdown-svg': {
    tier: 2, layout: 'linear-flow', breakpoints: 'reader-reflow',
    media: ['rasterImages', 'svgImages'], actions: 'links-only', darkMode: 'asset-variants',
    features: ['actions.links', 'stage2.nativeProse', 'stage2.selectiveSvgOnly'],
  },
  'pdf-print': {
    tier: 2, layout: 'fixed-page', breakpoints: 'page-size',
    media: ['rasterImages'], actions: 'static', darkMode: 'fixed',
    features: ['layout.paginated'],
  },
  docx: {
    tier: 2, layout: 'linear-flow', breakpoints: 'page-size',
    media: ['rasterImages'], actions: 'links-only', darkMode: 'reader-theme',
    features: ['layout.paginated', 'actions.links', 'stage2.nativeProse'],
  },
  epub: {
    tier: 2, layout: 'reflowable', breakpoints: 'reader-reflow',
    media: ['rasterImages', 'svgImages'], actions: 'links-only', darkMode: 'reader-theme',
    features: ['actions.links', 'stage2.nativeProse'],
  },
};

for (const [id, target] of Object.entries(expected)) {
  test(`${id} declares its layout, media, actions, theme, and translation bounds`, () => {
    const profile = getSurfaceCapabilities(id);
    assert.equal(profile.id, id);
    assert.equal(profile.tier, target.tier);
    assert.equal(profile.layout.mode, target.layout);
    assert.equal(profile.breakpoints.model, target.breakpoints);
    assert.equal(profile.actions.mode, target.actions);
    assert.equal(profile.darkMode.model, target.darkMode);

    for (const name of ['rasterImages', 'svgImages', 'halfBlockArt']) {
      assert.equal(supportsSurfaceFeature(id, `media.${name}`), target.media.includes(name), name);
    }
    for (const feature of [
      'layout.grid', 'layout.paginated', 'actions.links', 'actions.controls', 'darkMode.tokens',
      'stage2.nativeProse', 'stage2.selectiveSvgOnly',
    ]) {
      assert.equal(supportsSurfaceFeature(id, feature), target.features.includes(feature), feature);
    }
    assert.deepEqual(profile.stage1, {
      deterministic: true, reversible: true, publishable: true, readable: true, visualStructure: true,
      readingOrder: true, headingHierarchy: true, fieldBindings: true,
    });
    for (const name of [
      'requiresCheckpoint', 'inspectBesideWeb', 'preserveContent', 'preserveReadingOrder', 'preserveHeadingHierarchy',
      'preserveFieldBindings', 'allowNonessentialFlourishOmission', 'allowNativeReinterpretation',
    ]) {
      assert.equal(supportsSurfaceFeature(id, `stage2.${name}`), true, name);
    }
  });
}

test('matches the Tier-1 layout registry and resolves mail as email throughout the API', () => {
  for (const id of TIER1_SURFACE_IDS) {
    assert.equal(getSurfaceCapabilities(id).layout.mode, describeTier1Surface(id).layoutMode);
  }
  assert.equal(getSurfaceCapabilities('mail'), getSurfaceCapabilities('email'));
  assert.equal(supportsSurfaceFeature('mail', 'actions.links'), true);
  assert.deepEqual(compareSurfaceSupport('mail', 'email'), { from: 'email', to: 'email', changes: [] });
});

test('compares flag and model changes in stable order and reverses their direction', () => {
  const report = compareSurfaceSupport('mail', 'markdown-svg');
  assert.deepEqual(report, {
    from: 'email', to: 'markdown-svg', changes: [
      { feature: 'breakpoints.model', from: 'fluid-sheet', to: 'reader-reflow' },
      { feature: 'media.svgImages', from: false, to: true },
      { feature: 'darkMode.model', from: 'client-dependent', to: 'asset-variants' },
      { feature: 'darkMode.tokens', from: true, to: false },
      { feature: 'stage2.nativeProse', from: false, to: true },
      { feature: 'stage2.selectiveSvgOnly', from: false, to: true },
    ],
  });
  assert.deepEqual(compareSurfaceSupport('markdown-svg', 'email'), {
    from: 'markdown-svg', to: 'email',
    changes: report.changes.map(({ feature, from, to }) => ({ feature, from: to, to: from })),
  });
  assert.ok(!compareSurfaceSupport('web', 'tui').changes.some(({ feature }) => feature === 'layout.grid'));
  assert.deepEqual(compareSurfaceSupport('web', 'tui').changes[0], {
    feature: 'layout.mode', from: 'freeform-grid', to: 'cell-grid',
  });
});

test('reads own data IDs without evaluating getters, coercing inputs, or mutating records', () => {
  const reference = { id: 'mail', get ignored() { return assert.fail('unrelated getter ran'); } };
  const before = Object.getOwnPropertyDescriptors(reference);
  const proxy = new Proxy(reference, { get() { assert.fail('surface property read bypassed its descriptor'); } });
  assert.equal(getSurfaceCapabilities(proxy).id, 'email');
  assert.equal(supportsSurfaceFeature(reference, 'stage1.fieldBindings'), true);
  assert.equal(compareSurfaceSupport(reference, Object.assign(Object.create(null), { id: 'epub' })).to, 'epub');
  assert.deepEqual(Object.getOwnPropertyDescriptors(reference), before);
  assert.equal(Object.isFrozen(reference), false);

  const accessor = { get id() { return assert.fail('id getter ran'); } };
  const setter = { set id(value) { assert.fail(`id setter ran with ${value}`); } };
  assert.throws(() => getSurfaceCapabilities(accessor), TypeError);
  assert.throws(() => supportsSurfaceFeature(setter, 'layout.grid'), TypeError);
  assert.throws(() => compareSurfaceSupport('web', accessor), TypeError);

  const coercible = { [Symbol.toPrimitive]() { assert.fail('input was coerced'); } };
  const inherited = Object.create(accessor);
  for (const invalid of [inherited, { id: coercible }, coercible, ' WEB ', 'markdown', 'constructor', '__proto__',
    null, undefined, 1, Symbol('web')]) {
    assert.throws(() => getSurfaceCapabilities(invalid), RangeError);
  }
  for (const invalid of [coercible, null, ['layout', 'grid'], 'layout.mode', 'layout.grid.extra', 'layout.',
    'tier', 'stage1.toString', '__proto__.grid', 'unknown.feature']) {
    assert.equal(supportsSurfaceFeature('web', invalid), false);
  }
});

test('freezes all profile groups and comparison rows', () => {
  for (const id of Object.keys(expected)) {
    const profile = getSurfaceCapabilities(id);
    assert.ok(Object.isFrozen(profile));
    for (const group of Object.values(profile).filter((part) => typeof part === 'object')) {
      assert.ok(Object.isFrozen(group));
    }
  }
  const web = getSurfaceCapabilities('web');
  assert.equal(Reflect.set(web.layout, 'grid', false), false);
  assert.equal(supportsSurfaceFeature('web', 'layout.grid'), true);

  const report = compareSurfaceSupport('web', 'epub');
  assert.ok(Object.isFrozen(report));
  assert.ok(Object.isFrozen(report.changes));
  assert.ok(report.changes.every(Object.isFrozen));
  assert.ok(Object.isFrozen(compareSurfaceSupport('epub', 'epub').changes));
});
