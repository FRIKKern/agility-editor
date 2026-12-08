import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame } from '../../src/ops/tui-render.js';
import { auditTuiSurface } from './tui-audit.mjs';

const VIEWPORTS = ['80x24', '100x30', '120x40'];
const heading = '2026. Trail guide';
const item = 'Meet at the visitor centre';
const room = 'Summit Hall';
const field = 'meeting.room';
/** @type {{ id: string, text: string, fields?: {field: string, value: string | number | boolean}[] }[]} */
const blocks = [
  { id: 'guide', text: heading },
  { id: 'meeting', text: item, fields: [{ field, value: room }] },
  { id: 'kit', text: 'Bring a map' },
];
const plain = `# ${heading}\n1. ${item}\nRoom: ${room}\n2. Bring a map`;
const sgr = (/** @type {string | number} */ parameter) => `\x1b[${parameter}m`;

function evidence(output = plain) {
  return {
    source: { blocks: structuredClone(blocks) },
    viewports: Object.fromEntries(VIEWPORTS.map((viewport) => [viewport, output])),
  };
}

function report(/** @type {unknown} */ input, code, path, details = {}) {
  const result = auditTuiSurface(input);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some((violation) => violation.code === code && violation.path === path
    && Object.entries(details).every(([key, value]) => violation[key] === value)), JSON.stringify(result));
  return result;
}

test('styles take zero cells and viewport order is fixed', () => {
  const styled = `${sgr('01;2;3;4;7')}${plain}${sgr(0)}${sgr('')}\n`;
  const input = evidence(styled);
  input.viewports = Object.fromEntries(Object.entries(input.viewports).reverse());
  const result = auditTuiSurface(input);
  assert.deepEqual(result, auditTuiSurface(evidence()));
  assert.equal(result.ok, true);
  assert.deepEqual(result.metrics.viewports.map((metric) => metric.viewport), VIEWPORTS);
  assert.equal(result.metrics.requiredFields, 1);
});

test('measures visual cells at each viewport limit', () => {
  for (const viewport of VIEWPORTS) {
    const cols = parseInt(viewport, 10);
    // Ideographs, family, flag, keycap, fullwidth form, Latin and Hangul occupy 15 cells.
    const mixed = `旅𠮷👩‍👩‍👧‍👦🇳🇴5️⃣Ａe${sgr(3)}\u0301가`;
    const input = evidence();
    input.viewports[viewport] += '\n' + 'x'.repeat(cols - 15) + sgr(4) + mixed + sgr(0);
    const result = auditTuiSurface(input);
    assert.equal(result.ok, true);
    assert.equal(result.metrics.viewports.find((metric) => metric.viewport === viewport)?.maxLineCols, cols);
    input.viewports[viewport] += '!';
    assert.deepEqual(auditTuiSurface(input).violations, [{
      code: 'line-width', path: `viewports.${viewport}.lines[4]`, severity: 'blocking', measured: cols + 1, limit: cols,
    }]);
  }
});

test('blocks palette indices and extended SGR forms', () => {
  const parameters = [
    ...[30, 40, 90, 100].flatMap((start) => Array.from({ length: 8 }, (_, offset) => start + offset)),
    '1;038;5;137', '48;2;15;25;35', '38:2::1:2:3', '48:5:137', '38', '48',
  ];
  for (const parameter of parameters) {
    const input = evidence();
    input.viewports['80x24'] = sgr(parameter) + plain;
    assert.equal(report(input, 'sgr-colour', 'viewports.80x24.lines[0]').violations.length, 1);
  }
});

test('blocks unsupported SGR syntax and attributes', () => {
  for (const parameter of [5, 6, 8, 9, 22, 39, 49, '58;5;2', '1;;2', '1:2', '1;']) {
    const input = evidence();
    input.viewports['100x30'] = sgr(parameter) + plain;
    assert.equal(report(input, 'unsupported-sgr', 'viewports.100x30.lines[0]').violations.length, 1);
  }
});

test('blocks OSC, other escape commands and unsafe code points', () => {
  for (const control of [
    '\x1b]8;;target\x07', '\x1b]52;c;dGV4dA==\x1b\\', '\x1b[2J', '\x1b[1', '\x1b[?1m',
    '\x9b1m', '\x9d0;title\x9c', '\x1bPpayload\x1b\\', '\x00', '\b', '\t', '\r', '\x7f',
    '\u2067', '\u2028', '\u2029', '\ud800',
  ]) {
    const input = evidence();
    input.viewports['120x40'] = plain + '\n' + control;
    report(input, 'unsafe-control', 'viewports.120x40.lines[4]');
  }
});

test('detects dropped and truncated text', () => {
  const input = evidence();
  input.viewports['80x24'] = plain.replace(heading, 'Trail guid…');
  input.viewports['100x30'] = plain.replace(item, '');
  input.viewports['120x40'] = plain.replace('Bring a map', 'Bring a mapping tool');
  const result = report(input, 'missing-text', 'viewports.80x24', { blockId: 'guide' });
  assert.deepEqual(result.violations.map(({ path, blockId }) => [path, blockId]), [
    ['viewports.80x24', 'guide'], ['viewports.100x30', 'meeting'], ['viewports.120x40', 'kit'],
  ]);
});

test('anchors wrapped headings and list items in source order', () => {
  const input = evidence(plain.replace(item, 'Meet at the\n   visitor centre'));
  assert.equal(auditTuiSurface(input).ok, true);
  const [first, second, third, fourth] = plain.split('\n');
  for (const frame of [[second, third, first, fourth], [first, fourth, second, third]]) {
    const reversed = evidence(frame.join('\n'));
    assert.ok(auditTuiSurface(reversed).violations.some((finding) => finding.code === 'reading-order'));
  }
});

test('requires full field values in their own block', () => {
  const input = evidence();
  input.viewports['80x24'] = plain.replace(room, 'Summit Hal…');
  input.viewports['100x30'] = plain.replace(`Room: ${room}\n`, '') + `\nRoom: ${room}`;
  input.viewports['120x40'] = plain.replace(room, 'Summit Hallway');
  const result = auditTuiSurface(input);
  assert.deepEqual(result.violations, VIEWPORTS.map((viewport) => ({
    code: 'missing-field-value', path: `viewports.${viewport}`, severity: 'blocking', blockId: 'meeting', field,
  })));
});

test('accepts wrapped and scalar field values', () => {
  const input = evidence(plain.replace(room, 'Summit\n   Hall') + '\nCount: 0\nOpen: false');
  input.source.blocks[2].fields = [{ field: 'kit.count', value: 0 }, { field: 'kit.open', value: false }];
  assert.equal(auditTuiSurface(input).ok, true);
  input.viewports['80x24'] = input.viewports['80x24'].replace('0\n', '0.5\n').replace('false', 'falsehood');
  assert.deepEqual(auditTuiSurface(input).violations.map(({ field }) => field), ['kit.count', 'kit.open']);
  input.source.blocks[2].fields.push({ field: 'kit.ready', value: false });
  report(input, 'missing-field-value', 'viewports.100x30');
});

test('recovers hard wraps in real panes', () => {
  const input = evidence();
  const long = 'Expedition ' + '旅🏕️e\u0301'.repeat(48) + ' complete';
  input.source.blocks[1].text = long;
  for (const viewport of VIEWPORTS) {
    const cols = parseInt(viewport, 10);
    input.viewports[viewport] = renderTuiFrame([
      { id: 'guide', type: 'heading', title: heading },
      { id: 'meeting', type: 'figure', title: long, fieldKey: field, alt: room },
      { id: 'kit', type: 'list', title: 'Bring a map' },
    ], { cols }).replace(room, sgr(7) + room + sgr(0));
  }
  const result = auditTuiSurface(input);
  assert.equal(result.ok, true, JSON.stringify(result));
  input.viewports['80x24'] = input.viewports['80x24'].replace('complete', '       ');
  report(input, 'missing-text', 'viewports.80x24', { blockId: 'meeting' });
  input.source.blocks[1].text = field;
  report(input, 'missing-text', 'viewports.100x30', { blockId: 'meeting' });
  input.source.blocks[1].fields[0].value = field;
  report(input, 'missing-field-value', 'viewports.120x40', { blockId: 'meeting', field });
});

test('uses pane IDs to disambiguate equal labels', () => {
  const input = evidence();
  input.source.blocks = [{ id: 'a', text: 'Same label' }, { id: 'b', text: 'Same label' }];
  for (const viewport of VIEWPORTS) {
    const cols = parseInt(viewport, 10);
    input.viewports[viewport] = renderTuiFrame([
      { id: 'a', title: 'Same label' }, { id: 'b', title: 'Same label' },
    ], { cols });
  }
  assert.equal(auditTuiSurface(input).ok, true);
  input.viewports['80x24'] = input.viewports['80x24'].split(/(?<=┘)\n(?=┌)/u).reverse().join('\n');
  report(input, 'reading-order', 'viewports.80x24', { blockId: 'a' });
  input.viewports['100x30'] = input.viewports['100x30'].replace('┘', '┐');
  report(input, 'invalid-pane', 'viewports.100x30.lines[4]');
});

test('rejects empty source and capture evidence', () => {
  report({}, 'invalid-source', 'source.blocks');
  const input = evidence();
  input.source.blocks.length = 0;
  input.viewports = { '80x24': '', '100x30': sgr(0) + ' \n', '120x40': '\u200b' };
  report(input, 'missing-capture', 'viewports.80x24');
  report(input, 'empty-capture', 'viewports.100x30');
  report(input, 'empty-capture', 'viewports.120x40');
});

const forbid = () => { throw new Error('untrusted property was read'); };
const getter = (object, key) => Object.defineProperty(object, key, { get: forbid });

test('rejects record accessors at each input level', () => {
  const input = evidence();
  getter(input.viewports, '80x24');
  getter(input.source.blocks[0], 'text');
  getter(input.source.blocks[1].fields[0], 'value');
  getter(input.source.blocks[2], 'fields');
  report(input, 'missing-capture', 'viewports.80x24');
  report(input, 'invalid-block', 'source.blocks[0]');
  report(input, 'invalid-field', 'source.blocks[1].fields[0]');
  report(input, 'invalid-fields', 'source.blocks[2].fields');
  getter(input, 'source');
  report(input, 'invalid-source', 'source.blocks');
});

test('accepts only plain records including null prototypes', () => {
  const input = evidence();
  for (const object of [input, input.source, input.viewports, ...input.source.blocks]) {
    Object.setPrototypeOf(object, null);
  }
  assert.equal(auditTuiSurface(input).ok, true);
  Object.setPrototypeOf(input.source.blocks[1], getter({}, 'text'));
  report(input, 'invalid-block', 'source.blocks[1]');
  Object.setPrototypeOf(input.viewports, {});
  report(input, 'missing-capture', 'viewports.100x30');
});

test('ignores inherited properties on plain records', () => {
  const input = evidence();
  delete input.source.blocks[2].text;
  getter(Object.prototype, 'text');
  try {
    report(input, 'invalid-block', 'source.blocks[2]');
  } finally {
    Reflect.deleteProperty(Object.prototype, 'text');
  }
});

test('reads dense lists by own data index', () => {
  const input = evidence();
  getter(input.source.blocks, Symbol.iterator);
  assert.equal(auditTuiSurface(input).ok, true);
  const fields = input.source.blocks[1].fields;
  getter(fields, 0);
  report(input, 'invalid-fields', 'source.blocks[1].fields');
  input.source.blocks[1].fields = new Array(1);
  report(input, 'invalid-fields', 'source.blocks[1].fields');
  delete input.source.blocks[1];
  report(input, 'invalid-source', 'source.blocks');
  Object.setPrototypeOf(input.source.blocks, getter(Object.create(Array.prototype), 1));
  report(input, 'invalid-source', 'source.blocks');
});

test('rejects proxies without calling traps', () => {
  const input = evidence();
  const handler = { get: forbid, getPrototypeOf: forbid, getOwnPropertyDescriptor: forbid };
  input.viewports = new Proxy(input.viewports, handler);
  report(input, 'missing-capture', 'viewports.80x24');
  input.source.blocks = new Proxy(input.source.blocks, handler);
  report(input, 'invalid-source', 'source.blocks');
  report(new Proxy(input, handler), 'invalid-source', 'source.blocks');
});

test('returns deterministic deeply frozen verdicts', () => {
  const input = evidence();
  const pass = auditTuiSurface(input);
  input.viewports['120x40'] = plain.replace(room, '');
  const fail = auditTuiSurface(input);
  assert.deepEqual(fail, auditTuiSurface(structuredClone(input)));
  for (const result of [pass, fail]) {
    const { violations, metrics } = result;
    for (const object of [result, violations, metrics, metrics.viewports, ...metrics.viewports, ...violations]) {
      assert.equal(Object.isFrozen(object), true);
    }
  }
  assert.equal(Object.isFrozen(input.source.blocks[0]), false);
});
