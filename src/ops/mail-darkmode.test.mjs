import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditMailContrast, planMailDarkMode } from './mail-darkmode.js';
import { renderMailHtml } from './mail-render.js';

const clients = ['outlook-web', 'outlook-mso', 'gmail-ios', 'gmail-android'];
const sample = (foregroundLuminance = 0, surfaceLuminance = 1) => ({ foregroundLuminance, surfaceLuminance });
const block = (id = 'sample', kind = 'text') => ({
  id, kind,
  light: { foreground: '--bark-ink-primary', surface: '--ui-surface-canvas', ...sample() },
  dark: { foreground: '--bark-ink-night', surface: '--ui-surface-night', ...sample(1, 0) },
  inverted: Object.fromEntries(clients.map((client) => [client, sample(1, 0)])),
});
const spec = (...blocks) => ({ surface: 'email', blocks });
const codes = (result) => result.findings.map(({ code, path }) => [code, path]);

function assertFrozen(value) {
  if (value && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) assertFrozen(child);
  }
}

test('plans opt-in metadata and paired client rules on the existing email targets', () => {
  const cta = block('subscribe', 'cta');
  const input = spec(block(), cta);
  const result = planMailDarkMode(input);
  assert.equal(result.ok, true);
  assert.equal(result.surface, 'email');
  assert.deepEqual(planMailDarkMode({ ...input, surface: 'mail' }), result);
  const { headHtml, rootRule, blocks: targets, clients: rules } = result.plan;
  assert.match(headHtml, /<meta name="color-scheme" content="light dark">/);
  assert.match(headHtml, /<meta name="supported-color-schemes" content="light dark">/);
  assert.deepEqual(rootRule, {
    selector: ':root', declarations: { 'color-scheme': 'light dark', 'supported-color-schemes': 'light dark' },
  });
  const row = '[data-block-id="subscribe"]';
  assert.equal(targets[1].selector, `${row} a`);
  assert.deepEqual(targets[1].inline, {
    color: 'var(--bark-ink-primary)', 'background-color': 'var(--ui-surface-canvas)',
  });
  const darkRule = {
    selector: `${row} a`, paint: { color: 'var(--bark-ink-night)', 'background-color': 'var(--ui-surface-night)' },
  };
  const apple = rules['apple-mail'];
  assert.equal(apple.media, '(prefers-color-scheme: dark)');
  assert.equal(apple.important, true);
  assert.deepEqual(apple.rules[1], darkRule);
  const outlook = rules['outlook-web'];
  assert.equal(outlook.inversion, 'partial');
  assert.equal(outlook.important, true);
  assert.deepEqual(outlook.rules[1].paint, darkRule.paint);
  assert.deepEqual(outlook.rules[1].selector.split(', '), [
    `[data-ogsc] ${row} a`, `${row}[data-ogsc] a`, `${row} a[data-ogsc]`,
    `[data-ogsb] ${row} a`, `${row}[data-ogsb] a`, `${row} a[data-ogsb]`,
  ]);
  const mso = rules['outlook-mso'];
  assert.equal(mso.open, '<!--[if mso]>');
  assert.equal(mso.close, '<![endif]-->');
  assert.deepEqual(mso.rules[1], { selector: `.${targets[1].msoClass}`, paint: targets[1].inline });
  assert.deepEqual(rules['gmail-ios'], { inversion: 'full', strategy: 'keep-inline-pair-invertible' });
  assert.deepEqual(rules['gmail-android'], { inversion: 'partial', strategy: 'check-selective-inversion' });
  assertFrozen(result);
});

test('retains the rendered link and body fallback when adding only the head markup', () => {
  const content = { href: '#subscribe', anchor: 'subscribe', label: 'Subscribe' };
  const node = { id: 'subscribe', type: 'action', content };
  const html = renderMailHtml([node]);
  const cta = block(node.id, 'cta');
  delete cta.inverted;
  const result = planMailDarkMode({ blocks: [cta], html, plainText: 'Subscribe' });
  assert.equal(result.ok, true);
  assert.ok(!result.plan.headHtml.includes('Subscribe'));
  // An in-message link is an Action's chip (mail-cells.js).
  assert.match(html, new RegExp('<td data-block-id="subscribe" id="subscribe"><table [^>]*><tr><td [^>]*>'
    + '<a href="#subscribe" style="[^"]*" dir="auto">Subscribe</a>'));
  assert.equal(renderMailHtml([node]), html);
});

test('escapes nonidentifier characters in block selectors and refuses injected token syntax', () => {
  const unusual = block('a"\\</style>é');
  const result = planMailDarkMode(spec(unusual));
  assert.equal(result.ok, true);
  assert.equal(result.plan.blocks[0].selector, '[data-block-id="a\\22 \\5c \\3c \\2f style\\3e \\e9 "]');
  assert.ok(!JSON.stringify(result.plan.blocks[0].selector).includes('</style>'));
  for (const token of ['--ui-surface-canvas\n', 'var(--ui-surface-canvas)', '--ui-a);x:unset', '</style>']) {
    unusual.light.surface = token;
    const refused = planMailDarkMode(spec(unusual));
    assert.equal(refused.plan, null);
    assert.deepEqual(codes(refused), [['mail-darkmode-spec', 'blocks[0].light']]);
  }
});

test('accepts WCAG AA thresholds and checks unrounded values, including with swapped luminance order', () => {
  const text = block('copy');
  const large = block('title', 'large-text');
  const image = block('graphic', 'image');
  Object.assign(text.light, sample(0.175, 0));
  Object.assign(large.dark, sample(0, 0.1));
  Object.assign(image.dark, sample(0.1, 0));
  assert.deepEqual(auditMailContrast(spec(text, large, image)), { ok: true, surface: 'email', findings: [] });
  Object.assign(text.light, sample(0.17499, 0));
  Object.assign(large.dark, sample(0, 0.09999));
  Object.assign(image.dark, sample(0.09999, 0));
  const result = auditMailContrast(spec(text, large, image));
  assert.equal(result.ok, false);
  assert.deepEqual(result.findings.map(({ blockId, profile, minimum }) => [blockId, profile, minimum]), [
    ['copy', 'light', 4.5], ['title', 'dark', 3], ['graphic', 'dark', 3],
  ]);
  assert.ok(result.findings.every(({ ratio, minimum }) => ratio < minimum));
  assert.match(result.findings[0].message, /--bark-ink-primary.*--ui-surface-canvas.*4\.5:1/);
});

test('uses the measured client pairs for full and partial inversion independently of authored dark mode', () => {
  const content = block();
  content.inverted['outlook-web'] = sample(0, 0.2);
  content.inverted['outlook-mso'] = sample(0.2, 0.2);
  content.inverted['gmail-ios'] = sample(0, 0.2);
  content.inverted['gmail-android'] = sample(0.2, 0.2);
  const result = auditMailContrast(spec(content));
  assert.deepEqual(result.findings.map(({ path, profile, ratio }) => [path, profile, ratio]), [
    ['blocks[0].inverted.outlook-mso', 'outlook-mso', 1],
    ['blocks[0].inverted.gmail-android', 'gmail-android', 1],
  ]);
  assert.deepEqual(auditMailContrast({ ...spec(content), surface: 'mail' }), result);
  assertFrozen(result);
});

test('reports missing or invalid client samples in client order', () => {
  const content = block();
  delete content.inverted['outlook-web'];
  content.inverted['gmail-ios'] = sample(Infinity, 0);
  const result = auditMailContrast(spec(content));
  assert.deepEqual(codes(result), [
    ['mail-inversion-sample', 'blocks[0].inverted.outlook-web'],
    ['mail-inversion-sample', 'blocks[0].inverted.gmail-ios'],
  ]);
  assert.match(result.findings[0].message, /partial inversion in outlook-web/);
  assert.match(result.findings[1].message, /full inversion in gmail-ios/);
  delete content.inverted;
  assert.deepEqual(auditMailContrast(spec(content)).findings.map(({ profile }) => profile), clients);
});

test('flags CTA and badge blending and dark artwork on transparent PNGs', () => {
  const cta = { ...block('subscribe', 'cta'), blendsInDark: true };
  const badge = { ...block('status', 'badge'), blendsInDark: true };
  const image = { ...block('logo', 'image'), darkOnTransparentPng: true };
  Object.assign(cta.dark, sample(0, 0.15));
  Object.assign(badge.dark, sample(0, 0.15));
  const input = spec(cta, badge, image);
  assert.deepEqual(codes(auditMailContrast(input)), [
    ['mail-contrast', 'blocks[0].dark'], ['mail-dark-blend', 'blocks[0].blendsInDark'],
    ['mail-contrast', 'blocks[1].dark'], ['mail-dark-blend', 'blocks[1].blendsInDark'],
    ['mail-dark-png', 'blocks[2].darkOnTransparentPng'],
  ]);
  const { blocks: targets } = planMailDarkMode(input).plan;
  assert.deepEqual(targets.map(({ contrastOutline, opaqueBacking }) => [contrastOutline, opaqueBacking]), [
    [true, false], [true, false], [false, true],
  ]);
});

test('refuses invalid surface, block IDs, roles, flags and luminances', () => {
  for (const [input, path] of [
    [{ ...spec(block()), surface: 'web' }, 'surface'], [spec(), 'blocks'],
    [spec(block(' ')), 'blocks[0].id'], [spec(block(), block()), 'blocks[1].id'],
    [spec(block('a', 'button')), 'blocks[0].kind'],
    [spec({ ...block(), blendsInDark: true }), 'blocks[0].blendsInDark'],
    [spec({ ...block('logo', 'image'), darkOnTransparentPng: 1 }), 'blocks[0].darkOnTransparentPng'],
  ]) {
    const result = planMailDarkMode(input);
    assert.equal(result.plan, null);
    assert.deepEqual(codes(result), [['mail-darkmode-spec', path]]);
    assertFrozen(result);
  }
  for (const value of [NaN, -0.001, 1.001, Infinity, '0.1', null]) {
    const content = block();
    const input = spec({ ...content, light: { ...content.light, surfaceLuminance: value } });
    assert.deepEqual(codes(auditMailContrast(input)), [['mail-darkmode-spec', 'blocks[0].light']]);
  }
});

test('rejects accessors at all consumed input layers without invoking them', () => {
  let reads = 0;
  const guarded = (target, key) => Object.defineProperty(target, key, { get() { reads++; throw Error('getter'); } });
  const content = block();
  assert.equal(planMailDarkMode(guarded(spec(content), 'surface')).findings[0].path, 'surface');
  assert.equal(planMailDarkMode(guarded(spec(content), 'blocks')).findings[0].path, 'blocks');
  assert.equal(planMailDarkMode({ blocks: guarded([content], 0) }).findings[0].path, 'blocks[0]');
  assert.equal(planMailDarkMode(spec(guarded(block(), 'id'))).findings[0].path, 'blocks[0].id');
  const cta = guarded(block('cta', 'cta'), 'blendsInDark');
  assert.equal(auditMailContrast(spec(cta)).findings[0].path, 'blocks[0].blendsInDark');
  const pair = { ...content, dark: guarded({ ...content.dark }, 'foreground') };
  assert.equal(planMailDarkMode(spec(pair)).findings[0].path, 'blocks[0].dark');
  const noSamples = guarded(block(), 'inverted');
  assert.equal(auditMailContrast(spec(noSamples)).findings[0].path, 'blocks[0].inverted');
  guarded(content.inverted, 'gmail-ios');
  guarded(content.inverted['gmail-android'], 'foregroundLuminance');
  const report = auditMailContrast(spec(content));
  assert.deepEqual(report.findings.map(({ profile }) => profile), ['gmail-ios', 'gmail-android']);
  assert.equal(reads, 0);
});

test('rejects unexpected prototypes and sparse arrays and accepts null-prototype data', () => {
  class BlockList extends Array {}
  assert.equal(planMailDarkMode({ blocks: new BlockList(block()) }).findings[0].path, 'blocks');
  assert.equal(planMailDarkMode({ blocks: Array(1_000_000) }).findings[0].path, 'blocks');
  assert.equal(planMailDarkMode(Object.create(spec(block()))).findings[0].path, 'spec');
  assert.equal(planMailDarkMode(spec(Object.create(block()))).findings[0].path, 'blocks[0]');
  assert.equal(planMailDarkMode(spec({ ...block(), light: Object.create(block().light) })).findings[0].path,
    'blocks[0].light');
  const badSamples = { ...block(), inverted: Object.create(block().inverted) };
  assert.deepEqual(codes(auditMailContrast(spec(badSamples))), [['mail-darkmode-spec', 'blocks[0].inverted']]);
  const nullProto = (value) => Object.assign(Object.create(null), value);
  const content = nullProto(block());
  content.light = nullProto(content.light);
  content.inverted = nullProto(content.inverted);
  const input = nullProto(spec(content));
  assert.equal(planMailDarkMode(input).ok, true);
  assert.equal(auditMailContrast(input).ok, true);
});
