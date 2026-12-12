import assert from 'node:assert/strict';
import test from 'node:test';
import { auditTuiTableParity, planTuiTableLowering, renderAlignedTuiTable } from './tui-table-parity.js';

/** @param {unknown[]} headers @param {unknown[]} [rows] */
const table = (headers, rows = []) => ({ type: 'table', id: 'metrics', headers, rows });

/** @param {unknown} source @param {import('./tui-table-parity.js').Options} [options] */
const draw = (source, options) => renderAlignedTuiTable(planTuiTableLowering(source, options));

/** @param {string} rendered @param {string} edge */
const body = (rendered, edge) => rendered.split('\n').filter((line) => line.startsWith(edge))
  .map((line) => line.split(edge).slice(1, -1));

for (const cols of /** @type {const} */ ([80, 120])) {
  for (const ascii of [false, true]) {
    test('aligns the ' + cols + '-column ' + (ascii ? 'ASCII' : 'Unicode') + ' grid', () => {
      const source = table(['Metric', 'Count'], [['Open', 27], ['Ready', false]]);
      const options = { cols, ascii };
      const rendered = draw(source, options);
      const lines = rendered.split('\n');
      const edge = ascii ? '|' : '│';
      assert.equal(lines.length, 7);
      for (const line of lines) assert.equal(line.length, cols);
      const firstDivider = lines[1].indexOf(edge, 1);
      for (const line of [lines[1], lines[3], lines[5]]) assert.equal(line.indexOf(edge, 1), firstDivider);
      for (const line of [lines[0], lines[2], lines[4], lines[6]])
        assert.match(line[firstDivider], /[+┬┼┴]/u);
      assert.deepEqual(body(rendered, edge).map((row) => row.map((value) => value.trim())),
        [['Metric', 'Count'], ['Open', '27'], ['Ready', 'false']]);
      assert.deepEqual(auditTuiTableParity(source, rendered, options), []);
    });
  }
}

test('measures CJK, fullwidth forms, NFD Hangul, marks and emoji', () => {
  const korean = '\u1100\u1161\u11a8';
  const values = [
    '界', 'Ａ', '　', '\u{20000}', korean, '\u115f\u1161', 'é', 'e\u0301',
    '👩🏽‍💻', '🇳🇴', '1️⃣', 'Ω',
  ];
  const measured = [2, 2, 2, 2, 2, 2, 1, 1, 2, 2, 2, 1];
  const source = table(['Name', 'Marker'], values.map((value) => [value, 'x']));
  const grid = draw(source);
  const lines = grid.split('\n');
  const divider = lines[0].indexOf('┬');
  const cells = body(grid, '│').slice(1);
  for (const [i, [cell, marker]] of cells.entries()) {
    assert.equal(cell, ' ' + values[i] + ' '.repeat(divider - measured[i] - 2));
    assert.equal(cell.length - values[i].length + measured[i] + marker.length + 3, 80);
  }
  assert.deepEqual(auditTuiTableParity(source, grid), []);
});

test('wraps whole graphemes and preserves significant whitespace', () => {
  const header = '詳細\u1100\u1161\u11a8'.repeat(45) + '  ';
  const value = ' entry '.repeat(45) + '\\';
  const options = { ascii: true };
  const source = table([header, 'Item'], [[value, 'tail']]);
  const lines = draw(source, options).split('\n');
  const bands = lines.slice(1, -1).join('\n').split('\n' + lines[0] + '\n');
  const unpad = (/** @type {string} */ band) => body(band, '|')
    .map(([cell]) => cell.slice(1).trimEnd()).join('');
  const unescape = (/** @type {string} */ text) => text.replace(/\\u\{([\da-f]+)\}/g, (_, code) =>
    String.fromCodePoint(parseInt(code, 16)));
  assert.equal(unescape(unpad(bands[0])), header);
  assert.equal(unescape(unpad(bands[1])), value);
  assert.ok(lines.length > 7);
  assert.deepEqual(auditTuiTableParity(source, lines.join('\n'), options), []);
  const stripped = table([header.trimEnd(), 'Item'], [[value, 'tail']]);
  assert.ok(auditTuiTableParity(stripped, lines.join('\n'), options).some(({ code }) => code === 'header'));
});

test('uses reversible escapes for controls and delimiters', () => {
  const text = '\x1b[31mOpen\x1b[0m\x1b]8;;link\x07click\x9b2J\x00\t\r\n\u202e\u2028|│\\u{1b}\ud800';
  const source = table(['Status'], [[text]]);
  for (const ascii of [false, true]) {
    const options = { ascii, cols: /** @type {const} */ (120) };
    const rendered = draw(source, options);
    assert.doesNotMatch(rendered.replaceAll('\n', ''), /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u);
    const recovered = body(rendered, ascii ? '|' : '│').slice(1).map(([cell]) => cell.slice(1).trimEnd()).join('')
      .replace(/\\u\{([\da-f]+)\}/g, (_, code) => String.fromCodePoint(parseInt(code, 16)));
    assert.equal(recovered, text);
    assert.deepEqual(auditTuiTableParity(source, rendered, options), []);
    const injected = rendered.replace('Open', '\x1b[31mOpen');
    assert.ok(auditTuiTableParity(source, injected, options).some(({ code }) => code === 'control'));
  }
});

test('resolves table and cell bindings in model fallback order', () => {
  const source = {
    type: 'table',
    binding: { field: 'doc.metrics' },
    content: { columns: [{ header: 'Offline' }], rows: [{ cells: ['Local'] }] },
  };
  const cells = [
    { text: 'Local', binding: { field: 'labels.name', fallback: 'Fallback' } },
    { text: 'Stored', binding: { field: 'labels.absent' } },
    { text: 'Default', binding: { field: 'labels.enabled' } },
    { text: 'Default', binding: { field: 'labels.count' } },
  ];
  const doc = {
    doc: { metrics: { columns: [{ header: 'Item' }, { header: 'Note' }, { header: 'On' }, { header: 'N' }],
      rows: [{ cells }] } },
    labels: { name: null, enabled: false, count: 0 },
  };
  const plan = planTuiTableLowering(source, { doc });
  assert.equal(plan.field, 'doc.metrics');
  assert.deepEqual(plan.rows[0].map(({ field }) => field),
    ['labels.name', 'labels.absent', 'labels.enabled', 'labels.count']);
  const rendered = renderAlignedTuiTable(plan);
  assert.deepEqual(body(rendered, '│')[1].map((cell) => cell.trim()), ['Fallback', 'Stored', 'false', '0']);
  assert.deepEqual(auditTuiTableParity(source, rendered, { doc }), []);
  doc.labels.name = 'Current';
  assert.equal(renderAlignedTuiTable(plan), rendered);
  assert.ok(auditTuiTableParity(source, rendered, { doc })
    .some(({ code, path }) => code === 'field-value' && path === 'rows[0][0]'));
  assert.match(draw(source), /Offline/);
});

test('reports header drift, missing cells, missing rows and malformed borders', () => {
  const source = table(['Label', 'Count'], [['Open', '275'], ['Ready', '100']]);
  const original = draw(source);
  const grid = original.replace('Label', '     ').replace('275', '   ');
  assert.deepEqual(auditTuiTableParity(source, grid).map(({ code, path }) => [code, path]),
    [['header', 'headers[0]'], ['cell', 'rows[0][1]']]);
  const lines = original.split('\n');
  assert.ok(auditTuiTableParity(source, lines.toSpliced(4, 2).join('\n')).some(({ code }) => code === 'row-count'));
  assert.ok(auditTuiTableParity(source, original.replace('┌', '+')).some(({ code }) => code === 'border'));
  const extra = lines.toSpliced(2, 0, lines[1].replace(/[A-Za-z]/g, ' ')).join('\n');
  assert.ok(auditTuiTableParity(source, extra).some(({ code }) => code === 'row-height'));
  assert.ok(auditTuiTableParity(source, original.replace('│ Open', '│  Open')).length);
});

test('rejects accessors without invoking them', () => {
  let calls = 0;
  const getter = () => { calls++; throw new Error('getter ran'); };
  const slot = (/** @type {object} */ object, /** @type {PropertyKey} */ key) =>
    Object.defineProperty(object, key, { get: getter });
  const source = table(['Item'], [[{ text: 'Local', binding: { field: 'group.name' } }]]);
  const plan = planTuiTableLowering(source);
  for (const build of [
    () => planTuiTableLowering(slot({ type: 'table' }, 'headers')),
    () => planTuiTableLowering(table(slot(['Item'], 0))),
    () => planTuiTableLowering(table([slot({}, 'text')])),
    () => planTuiTableLowering(table([{ binding: slot({}, 'field') }])),
    () => planTuiTableLowering(source, { doc: { group: slot({}, 'name') } }),
    () => planTuiTableLowering(source, slot({}, 'cols')),
    () => renderAlignedTuiTable(slot({ ...plan }, 'rows')),
    () => renderAlignedTuiTable(plan, slot({}, 'ascii')),
  ]) assert.throws(build, /own data property/);
  assert.equal(auditTuiTableParity(source, 'grid', slot({}, 'doc'))[0].code, 'source');
  assert.equal(calls, 0);
});

test('validates record and array prototypes', () => {
  class Rows extends Array {}
  const bad = [
    Object.create(table(['Item'])),
    table([Object.create({ text: 'Item' })]),
    table(['Item'], new Rows(['value'])),
    { ...table(['Item']), columns: [], content: Object.create({ headers: ['Item'], rows: [] }) },
    table([{ binding: Object.create({ field: 'group.name' }) }]),
  ];
  for (const source of bad) assert.throws(() => planTuiTableLowering(source), /plain object|standard array/);
  const bound = table([{ text: 'Local', binding: { field: 'group.name' } }]);
  assert.throws(() => planTuiTableLowering(bound, { doc: { group: Object.create({ name: 'Inherited' }) } }),
    /plain object/);
  const nullRecord = (/** @type {object} */ value) => Object.assign(Object.create(null), value);
  const doc = nullRecord({ group: nullRecord({ name: 'Stored' }) });
  assert.match(draw(nullRecord(bound), nullRecord({ doc })), /Stored/);
});

test('rejects huge sparse inputs and checks descriptors on dense arrays', () => {
  const huge = new Array(1_000_000);
  const endsOnly = new Array(1_000_000);
  endsOnly[0] = ['first'];
  endsOnly[endsOnly.length - 1] = ['last'];
  for (const source of [table(huge), table(['Item'], huge), table(['Item'], endsOnly),
    table(['One', 'Two', 'Three'], [['a', , 'c']])]) {
    assert.throws(() => planTuiTableLowering(source), /dense array/);
    assert.equal(auditTuiTableParity(source, 'grid')[0].code, 'source');
  }
  const headers = Object.defineProperty([], 0, { value: 'Item' });
  Object.defineProperty(headers, Symbol.iterator, { get() { assert.fail('custom iterator ran'); } });
  assert.match(draw(table(headers)), /Item/);
});

test('validates inputs and supports width overrides', () => {
  for (const source of [null, [], { type: 'quote' }, table([]), table([undefined]), table([Infinity]),
    table(['Item'], [[]]), table(['Item'], [[{}]]), table([{ binding: { field: 'x.__proto__.y' } }])])
    assert.throws(() => planTuiTableLowering(source), TypeError);
  const source = table(['Item']);
  const plan = planTuiTableLowering(source);
  for (const cols of [79, 160, '80', null])
    assert.throws(() => Reflect.apply(planTuiTableLowering, null, [source, { cols }]), RangeError);
  for (const options of [null, [], { ascii: 1 }, { ascii: null }, { doc: [] }])
    assert.throws(() => Reflect.apply(planTuiTableLowering, null, [source, options]), TypeError);
  assert.throws(() => renderAlignedTuiTable(planTuiTableLowering(table(Array(20).fill('Item')))), /terminal width/);
  const wide = renderAlignedTuiTable(plan, { cols: 120, ascii: true });
  assert.deepEqual(auditTuiTableParity(source, wide, { cols: 120, ascii: true }), []);
  assert.equal(auditTuiTableParity(source, {})[0].code, 'rendered');
});

test('returns detached, deeply frozen plans and stable sorted diagnostics', () => {
  const source = table([{ text: 'Item' }], [[{ text: 'Open' }]]);
  const plan = planTuiTableLowering(source);
  const before = structuredClone(source);
  const findings = auditTuiTableParity(source, 'broken');
  assert.deepEqual(source, before);
  source.rows[0][0].text = 'Updated';
  assert.equal(plan.rows[0][0].text, 'Open');
  for (const value of [plan, plan.headers, plan.headers[0], plan.rows, plan.rows[0], plan.rows[0][0],
    findings, ...findings]) assert.ok(Object.isFrozen(value));
  assert.throws(() => /** @type {{ text: string }} */ (plan.headers[0]).text = 'Edit', TypeError);
  const keys = findings.map(({ path, code }) => path + ' ' + code);
  assert.deepEqual(keys, keys.toSorted((a, b) => a.localeCompare(b, 'en')));
  assert.deepEqual(auditTuiTableParity(before, 'broken'), findings);
});
