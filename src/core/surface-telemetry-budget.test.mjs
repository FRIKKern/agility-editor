import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareBudgetSnapshots, evaluateTelemetryBudget, summarizeBudgetBreaches,
} from './surface-telemetry-budget.js';

/** @returns {import('./surface-telemetry-budget.js').Snapshot} */
function snapshot() {
  return { bindings: [], surfaces: {
    web: { payload: '<p>Guide</p>', blocks: [{ id: 'guide', type: 'paragraph' }] },
    email: { html: '<p>Guide</p>' }, tui: { frames: { 80: 'Guide', 120: 'Guide' } },
  } };
}

const readings = (rows) => rows.map(({ surface, metric, actual, limit }) => [surface, metric, actual, limit]);
const paragraph = { id: 'p', type: 'paragraph' };

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('Gmail clips after exactly 102 KiB of UTF-8', () => {
  const input = snapshot(), clipLimit = 102 * 1024;
  for (const extra of [-1, 0, 1]) {
    input.surfaces.email.html = '<p>é</p>' + 'x'.repeat(clipLimit + extra - 9);
    const verdict = evaluateTelemetryBudget(input);
    assert.deepEqual(readings(verdict.surfaces.email), [['email', 'payloadBytes', clipLimit + extra, clipLimit]]);
    assert.equal(verdict.ok, extra <= 0);
    assert.equal(verdict.breaches.length, Number(extra > 0));
  }
  assert.throws(() => evaluateTelemetryBudget(input, { budgets: { email: { payloadBytes: clipLimit + 1 } } }),
    RangeError);
});

test('Web measures payload bytes, blocks, and depth', () => {
  const input = snapshot();
  input.surfaces.web = { payload: 'xé文', blocks: [{ id: 'lead', type: 'section', blocks: [paragraph] }, paragraph] };
  const budgets = { web: { payloadBytes: 6, blockCount: 3, nestingDepth: 2 } };
  assert.equal(evaluateTelemetryBudget(input, { budgets }).ok, true);
  const strict = { web: { payloadBytes: 5, blockCount: 2, nestingDepth: 1 } };
  assert.deepEqual(readings(evaluateTelemetryBudget(input, { budgets: strict }).breaches), [
    ['web', 'blockCount', 3, 2], ['web', 'nestingDepth', 2, 1], ['web', 'payloadBytes', 6, 5],
  ]);
});

test('Web measures deep and shared block trees and refuses block cycles', () => {
  const input = snapshot();
  let root = paragraph;
  for (let i = 0; i < 20; i++) root = { ...paragraph, blocks: [root, root] };
  input.surfaces.web.blocks = [root];
  assert.deepEqual(readings(evaluateTelemetryBudget(input).breaches), [
    ['web', 'blockCount', 2 ** 21 - 1, 1024], ['web', 'nestingDepth', 21, 16],
  ]);
  const cycle = { ...paragraph, blocks: [] };
  cycle.blocks.push(cycle);
  input.surfaces.web.blocks = [cycle];
  assert.throws(() => evaluateTelemetryBudget(input), /cyclic block tree/);
});

test('TUI measures rows and display cells at both widths', () => {
  const input = snapshot(), frames = input.surfaces.tui.frames;
  frames[80] = '界'.repeat(40) + '\r\n'.repeat(24);
  frames[120] = 'e\u0301'.repeat(118) + '  ' + '\n'.repeat(40);
  assert.equal(evaluateTelemetryBudget(input).ok, true);
  frames[80] = ' ' + frames[80] + '\r\n';
  frames[120] = ' ' + frames[120] + '\n';
  assert.deepEqual(readings(evaluateTelemetryBudget(input).breaches), [
    ['tui', 'columns120', 121, 120], ['tui', 'columns80', 81, 80],
    ['tui', 'rows120', 41, 40], ['tui', 'rows80', 25, 24],
  ]);
  frames[80] = 'x\t';
  assert.throws(() => evaluateTelemetryBudget(input), /unexpected control/);
});

test('fan-out counts distinct neighbors in both directions', () => {
  const input = snapshot();
  input.bindings = [
    { elementId: 'z', field: 'article.title' },
    { elementId: 'a/intro~1', field: 'article.title', slot: 'title' },
    { elementId: 'a/intro~1', field: 'article.title', slot: 'caption' },
    { elementId: 'a/intro~1', field: 'article.note', slot: 'body' },
  ];
  const opts = { bindings: { elementsPerField: 1, fieldsPerElement: 1 } };
  const verdict = evaluateTelemetryBudget(input, opts);
  assert.deepEqual(readings(verdict.breaches), [
    ['bindings', 'elementsPerField', 2, 1], ['bindings', 'fieldsPerElement', 2, 1],
  ]);
  assert.deepEqual(verdict.breaches.map(({ path }) => path), [
    '/bindings/fields/article.title', '/bindings/elements/a~1intro~01',
  ]);
  assert.deepEqual(evaluateTelemetryBudget({ ...input, bindings: input.bindings.toReversed() }, opts), verdict);
});

test('structural slots are blocked independently of fan-out budgets', () => {
  const input = snapshot();
  input.bindings = [{ elementId: 'sample', field: 'story', slot: 'items' }];
  const verdict = evaluateTelemetryBudget(input);
  assert.equal(verdict.ok, false);
  assert.deepEqual(readings(verdict.breaches), [['bindings', 'structuralSlot', 1, 0]]);
  assert.equal(verdict.breaches[0].path, '/bindings/slots/sample/items');
  assert.equal(compareBudgetSnapshots(snapshot(), input).bindings.regression, true);
});

test('normalizes the mail alias and refuses conflicting keys', () => {
  const canonical = snapshot();
  const { email, ...other } = canonical.surfaces;
  const legacy = { ...canonical, surfaces: { ...other, mail: email } };
  const budget = { payloadBytes: 4 };
  assert.deepEqual(evaluateTelemetryBudget(legacy, { budgets: { mail: budget } }),
    evaluateTelemetryBudget(canonical, { budgets: { email: budget } }));
  assert.throws(() => evaluateTelemetryBudget({ ...canonical, surfaces: { ...canonical.surfaces, mail: email } }),
    /conflicting mail and email/);
  assert.throws(() => evaluateTelemetryBudget(canonical, { budgets: { email: budget, mail: budget } }),
    /conflicting mail and email/);
  assert.equal(compareBudgetSnapshots(canonical, legacy).regression, false);
});

test('compares new, worsening, and resolved breaches', () => {
  const before = snapshot(), after = snapshot();
  before.surfaces.email.html = 'abc';
  before.bindings = [{ elementId: 'gone', field: 'removed' }];
  after.surfaces.web.payload += '!';
  after.surfaces.email.html = 'abcd';
  after.surfaces.tui.frames[120] = 'x'.repeat(121);
  after.bindings = [{ elementId: 'live', field: 'added', slot: 'body' }];
  const options = { budgets: { email: { payloadBytes: 2 } }, bindings: { fieldsPerElement: 0 } };
  const result = compareBudgetSnapshots(before, after, options);
  assert.equal(result.regression, true);
  assert.deepEqual(result.surfaces.map(({ surface, regression }) => [surface, regression]), [
    ['email', true], ['tui', true], ['web', false],
  ]);
  assert.deepEqual(result.surfaces[0].metrics[0], {
    metric: 'payloadBytes', path: '/surfaces/email/html', before: 3, after: 4, limit: 2, delta: 1, regression: true,
  });
  assert.deepEqual(result.bindings.metrics.map(({ path, delta, regression }) => [path, delta, regression]), [
    ['/bindings/fields/added', 1, false], ['/bindings/fields/removed', -1, false],
    ['/bindings/elements/gone', -1, false], ['/bindings/elements/live', 1, true],
  ]);
  assert.equal(compareBudgetSnapshots(after, after, options).regression, false);
  assert.equal(compareBudgetSnapshots(after, before, options).surfaces.some(({ regression }) => regression), false);
});

test('summary sorts without mutation and strips terminal controls from its text', () => {
  const input = snapshot();
  input.bindings = [{ elementId: 'a\x1b[1m\nname', field: 'entry', slot: 'items' }];
  const verdict = evaluateTelemetryBudget(input, { budgets: { email: { payloadBytes: 0 } } });
  const reversed = verdict.breaches.toReversed().map((row) => ({ ...row }));
  const summary = summarizeBudgetBreaches({ breaches: reversed });
  assert.equal(reversed[0].surface, 'email');
  assert.deepEqual(summary.breaches, verdict.breaches);
  assert.notEqual(summary.breaches[0], reversed[1]);
  assert.equal(summary.text, 'bindings structuralSlot /bindings/slots/a [1m name/items 1/0\n' +
    'email payloadBytes /surfaces/email/html 12/0');
  assert.equal(summarizeBudgetBreaches(evaluateTelemetryBudget(snapshot())).text, 'All budgets passed');
});

test('all entry points refuse accessors without invoking them', () => {
  const input = snapshot();
  let calls = 0;
  const get = () => { calls++; throw new Error('getter invoked'); };
  const accessor = (target, key) => Object.defineProperty(target, key, { get, enumerable: true });
  assert.throws(() => evaluateTelemetryBudget(accessor(snapshot(), 'surfaces')), /own data/);
  assert.throws(() => evaluateTelemetryBudget(input, accessor({}, 'budgets')), /own data/);
  const after = snapshot();
  accessor(after.surfaces.email, 'html');
  assert.throws(() => compareBudgetSnapshots(input, after), /own data/);
  input.bindings = accessor([{ elementId: 'a', field: 'x' }], '0');
  assert.throws(() => evaluateTelemetryBudget(input), /own data/);
  assert.throws(() => summarizeBudgetBreaches(accessor({ breaches: [] }, 'breaches')), /own data/);
  assert.equal(calls, 0);
});

test('accepts null prototypes and rejects custom prototypes', () => {
  const input = snapshot(), plain = Object.assign(Object.create(null), input);
  assert.equal(evaluateTelemetryBudget(plain).ok, true);
  assert.throws(() => evaluateTelemetryBudget(Object.create(input)), /plain record/);
  assert.throws(() => evaluateTelemetryBudget(input, Object.create({ budgets: {} })), /plain record/);
  input.surfaces.web = Object.create(input.surfaces.web);
  assert.throws(() => evaluateTelemetryBudget(input), /plain record/);
});

test('refuses sparse arrays, subclasses, and arrays with counterfeit index keys', () => {
  class CustomArray extends Array {}
  const input = snapshot(), huge = new Array(1_000_000);
  const badLists = [huge, Object.assign(new Array(1_000_000), { 0: paragraph, 999_999: paragraph }),
    new CustomArray(), Object.assign([paragraph, , paragraph], { extra: paragraph })];
  for (const candidate of badLists) {
    input.surfaces.web.blocks = candidate;
    assert.throws(() => evaluateTelemetryBudget(input), /sparse|standard array|dense/);
    assert.throws(() => evaluateTelemetryBudget({ ...snapshot(), bindings: candidate }), /sparse|standard array|dense/);
    assert.throws(() => summarizeBudgetBreaches({ breaches: candidate }), /sparse|standard array|dense/);
  }
});

test('refuses invalid limits, surfaces, and attachments', () => {
  const input = snapshot();
  for (const value of [NaN, Infinity, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, '2', null]) {
    assert.throws(() => evaluateTelemetryBudget(input, {
      budgets: { web: { payloadBytes: /** @type {number} */ (value) } },
    }), RangeError);
  }
  assert.throws(() => evaluateTelemetryBudget(input, { budgets: { tui: { columns80: 100 } } }), /unexpected key/);
  const missing = { ...input, surfaces: { ...input.surfaces, email: undefined } };
  assert.throws(() => evaluateTelemetryBudget(missing), TypeError);
  assert.throws(() => evaluateTelemetryBudget({ ...input,
    surfaces: Object.assign({ print: {} }, input.surfaces) }), RangeError);
  const row = { elementId: 'a', field: 'entry' };
  assert.throws(() => evaluateTelemetryBudget({ ...input, bindings: [row, { ...row, field: 'other' }] }),
    /duplicate binding slot/);
});

test('results are deeply frozen and detached', () => {
  const input = snapshot(), options = { budgets: { web: { blockCount: 0 } } };
  input.bindings = [{ elementId: 'entry', field: 'story.title', slot: 'title' }];
  const verdict = evaluateTelemetryBudget(input, options);
  const comparison = compareBudgetSnapshots(snapshot(), input, options);
  const summary = summarizeBudgetBreaches(verdict);
  [verdict, comparison, summary].forEach(assertFrozen);
  assert.equal(Reflect.set(verdict.breaches[0], 'actual', 88), false);
  input.surfaces.web.payload = 'edited';
  options.budgets.web.blockCount = 1;
  assert.equal(verdict.breaches[0].limit, 0);
  assert.equal(verdict.surfaces.web[2].actual, 12);
});
