import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSkinPairs, validateSiteStyles } from './site-styles.mjs';

const colours = (fg, bg) => ({ fg, bg });
const declaration = (kind, light = colours('#0a0a0a', '#ffffff'), dark = colours('#FFF', '#0a0a0a')) =>
  ({ kind, light, dark });
const site = (...pairs) => ({ skins: pairs.map((list) => ({ pairs: list })) });

test('site styles accept accessible declared text, controls and focus rings in both schemes', () => {
  const result = validateSiteStyles(site(
    [declaration('normal'), declaration('normal', colours('#ffffff', '#14532d'), colours('#bbf7d0', '#14532d'))],
    [declaration('large', colours('#767676', '#ffffff')), declaration('ui', colours('#949494', '#ffffff')),
      declaration('ring', colours('#949494', '#ffffff'), colours('#717171', '#0a0a0a'))],
  ));
  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.summary, { pairs: 10, passed: 10, failures: 0 });
  assert.deepEqual(result.pairs.map(({ scheme, min }) => [scheme, min]), [
    ['light', 7], ['dark', 7], ['light', 7], ['dark', 7], ['light', 4.5], ['dark', 4.5],
    ['light', 3], ['dark', 3], ['light', 3], ['dark', 3],
  ]);
  assert.equal(result.pairs[1].fg, '#ffffff');
});

test('a single failing pair, in either scheme, refuses the site at each contrast floor', () => {
  for (const [kind, fg, rounded, min] of [
    ['normal', '#5a5a5a', '6.9', 7], ['large', '#787878', '4.4', 4.5],
    ['ui', '#979797', '2.9', 3], ['ring', '#979797', '2.9', 3],
  ]) {
    for (const scheme of ['light', 'dark']) {
      const pair = { ...declaration(kind), [scheme]: colours(fg, '#ffffff') };
      const result = validateSiteStyles(site([declaration('ring')], [pair]));
      assert.equal(result.ok, false);
      assert.deepEqual(result.summary, { pairs: 4, passed: 3, failures: 1 });
      const [failure] = result.failures;
      assert.equal(failure.code, 'contrast');
      assert.equal(failure.path, `skins[1].pairs[0].${scheme}`);
      assert.equal(failure.min, min);
      assert.equal(failure.ratio.toFixed(1), rounded);
    }
  }
});

test('a finite minimum can raise the floor and is compared without rounding', () => {
  const pair = declaration('normal', colours('#000', '#fff'), colours('#fff', '#000'));
  assert.equal(auditSkinPairs([{ ...pair, min: 21 }]).ok, true);
  const raised = auditSkinPairs([{ ...pair, min: 21.001 }]);
  assert.equal(raised.ok, false);
  assert.deepEqual(raised.failures.map(({ ratio, min }) => [ratio, min]), [[21, 21.001], [21, 21.001]]);
  const looser = auditSkinPairs([{ ...declaration('normal', colours('#5a5a5a', '#fff')), min: 3 }]);
  assert.equal(looser.ok, false);
  assert.equal(looser.failures[0].min, 7);
  for (const min of [NaN, Infinity, -Infinity, '7', null, undefined]) {
    assert.deepEqual(auditSkinPairs([{ ...pair, min }]).failures, [{ code: 'invalid-minimum', path: 'pairs[0].min' }]);
  }
  const belowLarge = auditSkinPairs([declaration('large', colours('#81737a', '#fff'))]);
  assert.equal(belowLarge.ok, false);
  assert.equal(belowLarge.failures[0].ratio.toFixed(2), '4.50');
});

test('unsupported or translucent colours and a missing scheme are ungradable', () => {
  const unsupported = [
    'transparent', 'rgb(0, 0, 0)', 'rgba(0, 0, 0, 0.5)', 'oklch(0.4 0.2 250)', '#0008', '#00000080',
    'hsl(0 0% 0%)', 'var(--bark-base-ring)', new String('#000'),
  ];
  for (const value of unsupported) {
    const result = auditSkinPairs([declaration('ring', colours(value, '#fff'), colours('#fff', value))]);
    assert.equal(result.ok, false);
    assert.deepEqual(result.failures.map(({ code, path }) => [code, path]), [
      ['ungradable', 'pairs[0].light'], ['ungradable', 'pairs[0].dark'],
    ]);
    assert.deepEqual(result.pairs.map(({ ratio }) => ratio), [null, null]);
  }
  const result = auditSkinPairs([{ kind: 'normal', light: colours('#000', '#fff') }]);
  assert.deepEqual(result.failures, [{ code: 'ungradable', path: 'pairs[0].dark', min: 7 }]);
});

test('empty or malformed declarations refuse the gate', () => {
  for (const { result, path } of [
    { result: auditSkinPairs([]), path: 'pairs' },
    { result: validateSiteStyles(site()), path: 'skins' },
  ]) {
    assert.equal(result.ok, false);
    assert.deepEqual(result.failures, [{ code: 'empty-list', path }]);
  }
  const emptySkin = validateSiteStyles(site([declaration('normal')], []));
  assert.equal(emptySkin.ok, false);
  assert.deepEqual(emptySkin.failures, [{ code: 'empty-list', path: 'skins[1].pairs' }]);
  assert.deepEqual(validateSiteStyles(null).failures, [{ code: 'invalid-site-styles', path: 'site' }]);
  assert.deepEqual(validateSiteStyles({ skins: [null] }).failures, [{ code: 'invalid-skin', path: 'skins[0]' }]);
  assert.deepEqual(auditSkinPairs().failures, [{ code: 'invalid-list', path: 'pairs' }]);
  assert.deepEqual(auditSkinPairs([null]).failures, [{ code: 'invalid-pair', path: 'pairs[0]' }]);
  assert.deepEqual(auditSkinPairs([declaration('constructor')]).failures, [
    { code: 'invalid-kind', path: 'pairs[0].kind' },
  ]);
});

test('only own data on plain or null-prototype records counts', () => {
  const nullRecord = (fields) => Object.assign(Object.create(null), fields);
  const pair = nullRecord({
    kind: 'normal',
    light: nullRecord(colours('#000', '#fff')),
    dark: nullRecord(colours('#fff', '#000')),
  });
  assert.equal(validateSiteStyles(nullRecord({ skins: [nullRecord({ pairs: [pair] })] })).ok, true);
  assert.equal(validateSiteStyles(Object.create(site([pair]))).ok, false);
  assert.equal(validateSiteStyles({ skins: [Object.create({ pairs: [pair] })] }).ok, false);
  assert.equal(auditSkinPairs([Object.create(pair)]).ok, false);
  assert.equal(auditSkinPairs([{ ...pair, dark: Object.create(pair.dark) }]).ok, false);
});

test('accessors, colour coercion and proxy traps never run', () => {
  let calls = 0;
  const read = () => { calls++; throw new Error('unexpected user code'); };
  const accessor = (value, key) => Object.defineProperty(value, key, { get: read });
  const pair = declaration('normal');
  assert.equal(validateSiteStyles(accessor({}, 'skins')).ok, false);
  assert.equal(validateSiteStyles({ skins: [accessor({}, 'pairs')] }).ok, false);
  for (const key of ['kind', 'min', 'light', 'dark']) {
    assert.equal(auditSkinPairs([accessor({ ...pair }, key)]).ok, false);
  }
  for (const key of ['fg', 'bg']) {
    const light = accessor({ ...pair.light }, key);
    assert.equal(auditSkinPairs([{ ...pair, light }]).failures[0].code, 'ungradable');
  }
  assert.equal(auditSkinPairs(accessor([pair], '0')).ok, false);
  assert.equal(auditSkinPairs([declaration('ring', colours({ toString: read }, '#fff'))]).ok, false);
  const traps = { get: read, ownKeys: read, getPrototypeOf: read, getOwnPropertyDescriptor: read };
  assert.equal(validateSiteStyles(new Proxy(site([pair]), traps)).ok, false);
  assert.equal(auditSkinPairs(new Proxy([pair], traps)).ok, false);
  assert.equal(auditSkinPairs([new Proxy(pair, traps)]).ok, false);
  assert.equal(calls, 0);
});

test('sparse arrays fail at their first absent index or at the length guard', () => {
  const pair = declaration('normal');
  const sparse = [pair];
  sparse[2] = pair;
  assert.deepEqual(auditSkinPairs(sparse).failures, [{ code: 'invalid-list-entry', path: 'pairs[1]' }]);
  const inherited = Object.setPrototypeOf(Array(1), { 0: pair });
  assert.deepEqual(auditSkinPairs(inherited).failures, [{ code: 'invalid-list-entry', path: 'pairs[0]' }]);
  const huge = Array(0xffffffff);
  assert.deepEqual(auditSkinPairs(huge).failures, [{ code: 'list-too-long', path: 'pairs' }]);
  assert.deepEqual(validateSiteStyles({ skins: huge }).failures, [{ code: 'list-too-long', path: 'skins' }]);
});

test('results are deterministic, detached and deeply frozen', () => {
  const pair = declaration('ring', colours('#979797', '#fff'));
  const input = site([pair]);
  const result = validateSiteStyles(input);
  assert.deepEqual(result, validateSiteStyles(input));
  assert.equal(result.ok, false);
  for (const part of [result, result.summary, result.failures, result.pairs, ...result.failures, ...result.pairs]) {
    assert.equal(Object.isFrozen(part), true);
  }
  assert.equal(Reflect.defineProperty(result.pairs[0], 'ratio', { value: 99 }), false);
  pair.light.fg = '#000';
  assert.equal(validateSiteStyles(input).ok, true);
  assert.equal(result.pairs[0].fg, '#979797');
});
