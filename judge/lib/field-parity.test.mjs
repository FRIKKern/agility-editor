import assert from 'node:assert/strict';
import test from 'node:test';
import { assertZeroFieldDrift, formatFieldParityReport, judgeFieldParity } from './field-parity.mjs';

const surfaceIds = /** @type {const} */ (['web', 'email', 'tui']);

function evidence() {
  const doc = { event: { title: '  Start & finish  ', date: '2024-02-29' }, count: 1250, open: false };
  const schema = { fields: [
    { name: 'event.title', type: 'string' },
    { name: 'event.date', type: 'string' },
    { name: 'count', type: 'number' },
    { name: 'open', type: 'boolean' },
  ] };
  const elements = [
    { id: 'title', type: 'heading', binding: { field: 'event.title' } },
    { id: 'card', type: 'card', slots: {
      body: { binding: { field: 'event.date', mode: 'text' } },
      badge: { binding: { field: 'count', mode: 'value' } },
    } },
    { id: 'flag', type: 'badge', binding: { field: 'open' } },
    { id: 'aside', type: 'paragraph' },
  ];
  const rendered = (date, count, open) => [
    { elementId: 'title', field: 'event.title', slot: 'title', value: '  Start & finish  ' },
    { elementId: 'card', field: 'event.date', slot: 'body', value: date },
    { elementId: 'card', field: 'count', slot: 'badge', value: count },
    { elementId: 'flag', field: 'open', slot: 'badge', value: open },
  ];
  const surfaces = {
    web: rendered('Feb 29, 2024', '1,250', 'No'),
    email: rendered('29 Feb 2024', '1,250', 'No'),
    tui: rendered('2024-02-29', '1250', 'false'),
  };
  const options = { formats: { 'event.date': { type: 'date' } } };
  return { input: { doc, schema, elements, surfaces }, options };
}

function single(type, value, rendered, slot = 'body') {
  const elements = [{ id: 'entry', type: 'card', slots: { [slot]: { binding: { field: 'entry' } } } }];
  const capture = (value) => [{ elementId: 'entry', slot, field: 'entry', value }];
  const surfaces = { web: capture(rendered[0]), email: capture(rendered[1]), tui: capture(rendered[2]) };
  return { doc: { entry: value }, schema: { fields: [{ name: 'entry', type }] }, elements, surfaces };
}

const repeated = (value) => [value, value, value];
const pass = { status: 'pass', bindings: 4, failures: [] };
const badGetter = () => assert.fail('invoked an accessor from evidence');
const codes = (input, options = {}) => judgeFieldParity(input, options).failures.map(({ code }) => code);

test('compares each slot with its canonical formatted value', () => {
  const { input, options } = evidence();
  input.surfaces.email.reverse();
  assert.deepEqual(judgeFieldParity(input, options), pass);
  assert.equal(judgeFieldParity(input).status, 'fail');
  assert.deepEqual(assertZeroFieldDrift(input, options), pass);
});

test('supports blank, rich, list and media output', () => {
  const rich = { blocks: [{ text: 'First' }, { content: [{ text: ' Next' }] }] };
  assert.deepEqual(codes(single('portableDoc', rich, repeated('First Next'))), []);
  assert.deepEqual(codes(single('list', ['One', 'Two'], ['One, Two', 'One, Two', 'One; Two'])), []);
  assert.deepEqual(codes(single('image', { src: '/map', alt: 'A map' }, ['/map', '/map', 'A map'], 'media')), []);
  const blank = single('number', 0, repeated(''));
  const options = { formats: { entry: { type: 'number', maxWidth: 0 } } };
  assert.deepEqual(codes(blank, options), []);
  delete blank.surfaces.web[0].value;
  assert.deepEqual(codes(blank, options), ['invalid-rendered-value']);
});

test('normalizes mail and rejects simultaneous alias keys', () => {
  const { input, options } = evidence();
  const { web, email, tui } = input.surfaces;
  assert.deepEqual(judgeFieldParity({ ...input, surfaces: { mail: email, tui, web } }, options), pass);
  const conflict = judgeFieldParity({ ...input, surfaces: { web, email, tui, mail: email } }, options);
  assert.deepEqual(conflict.failures, [{ code: 'surface-alias-conflict', path: 'surfaces' }]);
  const { failures } = judgeFieldParity({ ...input, surfaces: { web, mail: [], tui } }, options);
  assert.equal(failures[0].path, 'surfaces.email');
});

test('finds shared omissions on two or three surfaces', () => {
  const { input, options } = evidence();
  input.surfaces.email.pop();
  input.surfaces.tui.pop();
  for (const omitted of [['email', 'tui'], surfaceIds]) {
    if (omitted === surfaceIds) input.surfaces.web.pop();
    const verdict = judgeFieldParity(input, options);
    assert.deepEqual(verdict.failures.map(({ code, path, elementId }) => [code, path, elementId]),
      omitted.map((id) => ['missing-capture', `surfaces.${id}`, 'flag']));
  }
});

test('finds shared stale values, format drift and type drift', () => {
  const { input, options } = evidence();
  input.doc.count = 1500;
  const { failures } = judgeFieldParity(input, options);
  assert.deepEqual(failures.map(({ code, path, expected, actual }) => [code, path, expected, actual]), [
    ['value-drift', 'surfaces.web[2]', '1,500', '1,250'],
    ['value-drift', 'surfaces.email[2]', '1,500', '1,250'],
    ['value-drift', 'surfaces.tui[2]', '1500', '1250'],
  ]);
  input.surfaces.web[2].value = 1500;
  input.surfaces.tui[2].value = '1,500';
  assert.deepEqual(codes(input, options), ['invalid-rendered-value', 'value-drift', 'value-drift']);
});

test('rejects orphaned bindings and field substitutions', () => {
  const { input, options } = evidence();
  input.doc.open = undefined;
  input.schema.fields = input.schema.fields.filter(({ name }) => name !== 'count');
  input.surfaces.web[0].field = 'titleAlias';
  input.surfaces.email.push({ elementId: 'aside', slot: 'body', field: 'event.title', value: '  Start & finish  ' });
  assert.deepEqual(judgeFieldParity(input, options).failures.map(({ code, field }) => [code, field]), [
    ['orphan-binding', 'count'], ['orphan-binding', 'open'], ['field-drift', 'titleAlias'],
    ['orphan-capture', 'event.title'],
  ]);
});

test('refuses bindings to structural slots and incompatible slot modes', () => {
  const items = single('string', 'Entry', repeated('Entry'), 'items');
  assert.deepEqual(codes(items), Array(4).fill('structural-slot'));
  const title = single('number', 10, repeated('10'), 'title');
  assert.deepEqual(codes(title), ['binding-mode']);
  const { input, options } = evidence();
  input.elements[1].slots.body.binding.mode = 'value';
  assert.deepEqual(codes(input, options), ['binding-mode']);
});

test('fails empty evidence and duplicate entries', () => {
  const { input, options } = evidence();
  assert.ok(codes({ ...input, elements: [] }, options).includes('empty-bindings'));
  input.schema.fields.push(input.schema.fields[0]);
  input.elements[1].binding = { field: 'event.date' };
  input.elements.push(input.elements[0]);
  input.surfaces.tui.push(input.surfaces.tui[0]);
  assert.deepEqual(codes(input, options),
    ['invalid-field', 'duplicate-binding', 'invalid-element', 'duplicate-capture']);
});

test('rejects accessors in evidence, options and reports', () => {
  const { input, options } = evidence();
  Object.defineProperty(input.elements[3], 'binding', { get: badGetter, enumerable: true });
  Object.defineProperty(input.surfaces.web[0], 'value', { get: badGetter, enumerable: true });
  Object.defineProperty(input.surfaces.email, '0', { get: badGetter, enumerable: true });
  Object.defineProperty(input.doc.event, 'title', { get: badGetter, enumerable: true });
  Object.defineProperty(options.formats['event.date'], 'fallback', { get: badGetter, enumerable: true });
  const failures = codes(input, options);
  for (const code of ['invalid-row', 'invalid-list', 'orphan-binding', 'invalid-format']) {
    assert.ok(failures.includes(code), code);
  }
  const invalid = Object.defineProperty({}, 'failures', { get: badGetter, enumerable: true });
  assert.throws(() => formatFieldParityReport(invalid), TypeError);
});

test('requires plain records and accepts null prototypes', () => {
  const { input, options } = evidence();
  Object.setPrototypeOf(input, null);
  Object.setPrototypeOf(input.doc.event, null);
  Object.setPrototypeOf(input.surfaces.email[0], null);
  assert.deepEqual(judgeFieldParity(input, options), pass);
  const surfaces = Object.create(input.surfaces);
  assert.ok(codes({ ...input, surfaces }, options).includes('invalid-surfaces'));
  const rich = { blocks: [Object.create({ text: 'Inherited' })] };
  assert.deepEqual(codes(single('portableDoc', rich, repeated('Inherited'))), ['invalid-field-value']);
});

test('rejects million-slot sparse arrays', { timeout: 2000 }, () => {
  const sparse = new Array(1_000_000);
  const { input, options } = evidence();
  assert.equal(codes({ ...input, elements: sparse }, options)[0], 'invalid-list');
  sparse[0] = input.surfaces.web[0];
  sparse[999_999] = input.surfaces.web[1];
  input.surfaces.web = sparse;
  assert.equal(codes(input, options)[0], 'invalid-list');
  assert.deepEqual(codes(single('list', sparse, repeated(''))), ['invalid-field-value']);
  const choices = single('enum', 'one', repeated('One'));
  assert.deepEqual(codes(choices, { formats: { entry: { type: 'enum', options: sparse } } }), ['invalid-format']);
});

test('rejects array subclasses, extra keys and inherited indices', () => {
  const { input, options } = evidence();
  class Rows extends Array {}
  const subclass = Rows.from(input.surfaces.web);
  const padded = Object.assign([input.surfaces.web[0], , input.surfaces.web[1]], { extra: true });
  const iterator = Object.defineProperty([...input.surfaces.web], Symbol.iterator, { get: badGetter });
  for (const web of [subclass, padded, iterator]) {
    assert.equal(codes({ ...input, surfaces: { ...input.surfaces, web } }, options)[0], 'invalid-list');
  }
  assert.deepEqual(codes(single('list', Rows.from(['One']), repeated('One'))), ['invalid-field-value']);
  Object.defineProperty(Array.prototype, '9999', { get: badGetter, configurable: true });
  try {
    const value = ['One'];
    value.length = 10_000;
    assert.deepEqual(codes(single('list', value, repeated('One'))), ['invalid-field-value']);
  } finally {
    delete Array.prototype[9999];
  }
});

test('agreement cannot hide invalid values or formats', () => {
  for (const [type, value] of [['number', '1'], ['number', NaN], ['boolean', 'false'], ['date', '2024-02-31'],
    ['list', ['First', 2]], ['image', { src: 1 }], ['portableDoc', { blocks: true }]]) {
    const input = single(type, value, repeated('-'), type === 'image' ? 'media' : 'body');
    assert.deepEqual(codes(input), ['invalid-field-value']);
  }
  const option = single('number', 1, repeated(''));
  assert.deepEqual(codes(option, { formats: { entry: { type: 'number', maxWidth: -1 } } }), ['invalid-format']);
  assert.deepEqual(codes(option, { formats: { entry: { type: 'boolean' } } }), ['invalid-field-value']);
  const cycle = { blocks: [] };
  cycle.blocks.push(cycle);
  assert.deepEqual(codes(single('portableDoc', cycle, repeated('-'))), ['invalid-field-value']);
});

test('freezes verdicts and reports drift in ASCII with a coded error', () => {
  const { input, options } = evidence();
  const success = assertZeroFieldDrift(input, options);
  assert.ok(Object.isFrozen(success) && Object.isFrozen(success.failures));
  assert.equal(formatFieldParityReport(success), 'Field parity PASS (4 bindings, 0 failures)');
  input.surfaces.tui[3].value = 'Old\x1b[31m\u4ee5\n';
  const verdict = judgeFieldParity(input, options);
  assert.ok(Object.isFrozen(verdict) && Object.isFrozen(verdict.failures) && Object.isFrozen(verdict.failures[0]));
  assert.equal(Reflect.set(verdict.failures[0], 'actual', 'changed'), false);
  assert.throws(() => Array.prototype.push.call(verdict.failures, verdict.failures[0]), TypeError);
  const report = formatFieldParityReport(verdict);
  assert.equal(report, 'Field parity FAIL (4 bindings, 1 failures)\n- value-drift at surfaces.tui[3]');
  assert.match(report, /^[\x20-\x7e\n]+$/);
  assert.throws(() => assertZeroFieldDrift(input, options), { code: 'FIELD_PARITY_DRIFT', verdict, message: report });
});
