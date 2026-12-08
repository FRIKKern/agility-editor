import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUniversalA11y } from './a11y-audit.js';
import { reportDocStats } from './doc-stats.js';
import { auditSurfaceParity } from './surface-parity.js';
import { createTelemetrySession, recordSurfaceSample, summarizeTelemetry } from './surface-telemetry.js';

/** @typedef {Parameters<typeof createTelemetrySession>[0]} Options */
/** @typedef {Parameters<typeof recordSurfaceSample>[1]} Sample */

test('an empty session exposes absent timings and fails the Tier-1 rollup', () => {
  const session = createTelemetrySession({ budgets: { web: { renderMs: 15 } } });
  const { surfaces, rollup } = summarizeTelemetry(session);
  assert.deepEqual(Object.keys(surfaces), ['web', 'email', 'tui']);
  assert.deepEqual(rollup.latency, { samples: 0, minMs: null, maxMs: null, overBudget: 0 });
  assert.equal(rollup.samples, 0);
  assert.equal(rollup.budgetPassed, false);
  assert.deepEqual(surfaces.web.bottlenecks, [
    { surface: 'web', code: 'missingRenderSample', actual: null, limit: 15 },
  ]);
  recordSurfaceSample(session, { surface: 'email', renderMs: 0 });
  assert.deepEqual(summarizeTelemetry(session).surfaces.email.bottlenecks, [
    { surface: 'email', code: 'missingLatencyBudget', actual: 0, limit: null },
  ]);
});

test('equal limits pass and mail samples share the Email budget', () => {
  const session = createTelemetrySession({ budgets: {
    web: { renderMs: 10.5, overflow: 1 }, mail: { renderMs: 25, a11yWarnings: 2 }, tui: { renderMs: 0 },
  } });
  recordSurfaceSample(session, { surface: 'web', renderMs: 10.5, overflow: 1 });
  recordSurfaceSample(session, { surface: 'mail', renderMs: 25, a11yWarnings: 1 });
  recordSurfaceSample(session, { surface: 'email', a11yWarnings: [{ code: 'missing-alt' }] });
  recordSurfaceSample(session, { surface: 'tui', renderMs: -0 });
  const { surfaces, rollup } = summarizeTelemetry(session);
  assert.equal(surfaces.email.samples, 2);
  assert.equal(surfaces.email.counts.a11yWarnings, 2);
  assert.equal(surfaces.tui.latency.maxMs, 0);
  assert.deepEqual(Object.values(surfaces).map(({ budgetPassed }) => budgetPassed), [true, true, true]);
  assert.equal(rollup.budgetPassed, true);
  assert.deepEqual(rollup.bottlenecks, []);
});

test('counts every category and sorts reasons independently of recording order', () => {
  const options = { budgets: { web: { renderMs: 10 }, email: { renderMs: 20 }, tui: { renderMs: 100 } } };
  /** @type {Sample[]} */
  const samples = [
    { surface: 'tui', renderMs: 80, parityDrift: 1 },
    { surface: 'mail', renderMs: 21.25, missingBindings: 1, clipping: 2 },
    { surface: 'web', renderMs: 12.5, overflow: 2, parityDrift: [{ code: 'reading-order' }] },
    { surface: 'web', renderMs: 8, a11yWarnings: 3 },
    { surface: 'email', renderMs: 18, clipping: 1 },
    { surface: 'tui', missingBindings: 1 },
  ];
  const session = createTelemetrySession(options);
  const reverse = createTelemetrySession(options);
  for (const sample of samples) recordSurfaceSample(session, sample);
  for (const sample of samples.toReversed()) recordSurfaceSample(reverse, sample);
  const summary = summarizeTelemetry(session);
  assert.equal(JSON.stringify(summary), JSON.stringify(summarizeTelemetry(reverse)));
  assert.deepEqual(summary.surfaces.web.latency, { samples: 2, minMs: 8, maxMs: 12.5, overBudget: 1 });
  assert.deepEqual(summary.surfaces.email.latency, { samples: 2, minMs: 18, maxMs: 21.25, overBudget: 1 });
  const { bottlenecks, ...rollup } = summary.rollup;
  assert.deepEqual(rollup, {
    samples: 6,
    counts: { a11yWarnings: 3, clipping: 3, missingBindings: 2, overflow: 2, parityDrift: 2 },
    latency: { samples: 5, minMs: 8, maxMs: 80, overBudget: 2 },
    budgetPassed: false,
  });
  assert.deepEqual(bottlenecks.map(({ surface, code, actual, limit }) => [surface, code, actual, limit]), [
    ['web', 'a11yWarnings', 3, 0], ['web', 'overflow', 2, 0], ['web', 'parityDrift', 1, 0],
    ['web', 'renderMs', 12.5, 10], ['email', 'clipping', 3, 0], ['email', 'missingBindings', 1, 0],
    ['email', 'renderMs', 21.25, 20], ['tui', 'missingBindings', 1, 0], ['tui', 'parityDrift', 1, 0],
  ]);
});

test('accepts accessibility and parity findings alongside document statistics', () => {
  const figure = { id: 'photo', type: 'figure', src: '/trail.jpg' };
  const web = { blocks: [{ ...figure, binding: { field: 'hero' } }] };
  const mail = { blocks: [figure] };
  /** @type {Parameters<typeof reportDocStats>[1]['schema']} */
  const schema = { type: 'guide', fields: [
    { name: 'hero', type: 'image', title: 'Hero' }, { name: 'footer', type: 'string', title: 'Footer' },
  ] };
  const stats = reportDocStats(web, { schema, budgets: { mailHtmlBytes: 1 } });
  const { surface, issues } = auditUniversalA11y(mail, { surface: 'mail', schema });
  const parity = auditSurfaceParity(web, surface, mail, { schema });
  const session = createTelemetrySession({ budgets: { email: { renderMs: 10 } } });
  recordSurfaceSample(session, { surface: 'web', missingBindings: stats.web.fields.declared - stats.web.fields.bound });
  recordSurfaceSample(session, { surface, renderMs: 3, a11yWarnings: issues, parityDrift: parity.issues,
    clipping: stats.overBudget.filter(({ metric }) => metric === 'estimatedHtmlBytes').length });
  assert.deepEqual(summarizeTelemetry(session).rollup.counts,
    { a11yWarnings: 1, clipping: 1, missingBindings: 1, overflow: 0, parityDrift: 2 });
});

test('all snapshot records are frozen and detached from input and later samples', () => {
  const budget = { renderMs: 5 };
  const session = createTelemetrySession({ budgets: { web: budget } });
  const issues = [{ code: 'missing-alt' }];
  const sample = { surface: /** @type {const} */ ('web'), renderMs: 7, a11yWarnings: issues };
  recordSurfaceSample(session, sample);
  const snapshot = summarizeTelemetry(session);
  const serialized = JSON.stringify(snapshot);
  /** @param {object} value */
  function checkFrozen(value) {
    assert.equal(Object.isFrozen(value), true);
    for (const child of Object.values(value)) {
      if (child && typeof child === 'object') checkFrozen(child);
    }
  }
  checkFrozen(session);
  checkFrozen(snapshot);
  budget.renderMs = 99;
  sample.renderMs = 9;
  issues.length = 0;
  recordSurfaceSample(session, sample);
  assert.equal(JSON.stringify(snapshot), serialized);
  const { rollup, surfaces } = summarizeTelemetry(session);
  assert.equal(surfaces.web.budget.renderMs, 5);
  assert.deepEqual(rollup.latency, { samples: 2, minMs: 7, maxMs: 9, overBudget: 2 });
  assert.equal(rollup.counts.a11yWarnings, 1);
  assert.equal(summarizeTelemetry(createTelemetrySession()).rollup.samples, 0);
  assert.throws(() => summarizeTelemetry({ ...session }), /telemetry session/);
});

test('rejects accessors at every read boundary without running them', () => {
  let reads = 0;
  const get = () => { reads++; throw new Error('getter ran'); };
  /** @param {object} object @param {PropertyKey} key */
  const withGetter = (object, key) => Object.defineProperty(object, key, { get, enumerable: true });
  for (const options of [withGetter({}, 'budgets'), { budgets: withGetter({}, 'web') },
    { budgets: { web: withGetter({}, 'renderMs') } }, { budgets: { web: withGetter({}, 'clipping') } }]) {
    assert.throws(() => createTelemetrySession(/** @type {Options} */ (options)), /own data property/);
  }
  const session = createTelemetrySession();
  for (const sample of [withGetter({ renderMs: 2 }, 'surface'), withGetter({ surface: 'web' }, 'renderMs'),
    withGetter({ surface: 'web' }, 'overflow'), { surface: 'web', parityDrift: [withGetter({}, 'code')] },
    { surface: 'web', a11yWarnings: withGetter([{}], 0) }]) {
    assert.throws(() => recordSurfaceSample(session, /** @type {Sample} */ (sample)), /own data property/);
  }
  assert.equal(reads, 0);
  assert.equal(summarizeTelemetry(session).rollup.samples, 0);
});

test('accepts null-prototype records and rejects custom prototypes and array impostors', () => {
  /** @param {object} fields */
  const plain = (fields) => Object.assign(Object.create(null), fields);
  const session = createTelemetrySession(plain({ budgets: plain({ web: plain({ renderMs: 2 }) }) }));
  recordSurfaceSample(session, plain({ surface: 'web', renderMs: 1, overflow: [plain({ code: 'overflow' })] }));
  assert.equal(summarizeTelemetry(session).surfaces.web.counts.overflow, 1);
  const custom = Object.create({ surface: 'tui', renderMs: 0, code: 'inherited' });
  const impostor = Object.setPrototypeOf(Object.assign([], { surface: 'tui', renderMs: 0 }), null);
  for (const options of [custom, { budgets: custom }, { budgets: { web: custom } }, impostor]) {
    assert.throws(() => createTelemetrySession(options), /plain object/);
  }
  for (const sample of [custom, impostor, { surface: 'web', a11yWarnings: [custom] }]) {
    assert.throws(() => recordSurfaceSample(session, sample), /plain object/);
  }
});

test('ignores inherited fields on otherwise plain input objects', () => {
  const session = createTelemetrySession();
  let reads = 0;
  Object.defineProperty(Object.prototype, 'renderMs', { configurable: true, get() { reads++; return 9; } });
  try {
    recordSurfaceSample(session, { surface: 'web', overflow: 0 });
  } finally {
    Reflect.deleteProperty(Object.prototype, 'renderMs');
  }
  assert.equal(reads, 0);
  assert.equal(summarizeTelemetry(session).surfaces.web.latency.samples, 0);
});

test('requires dense own finding slots and never reads an input array iterator', () => {
  const session = createTelemetrySession();
  const dense = [{ code: 'missing-alt' }];
  Object.defineProperty(dense, Symbol.iterator, { get() { throw new Error('unexpected array iterator'); } });
  recordSurfaceSample(session, { surface: 'tui', a11yWarnings: dense });
  const sparse = new Array(2);
  sparse[0] = { code: 'missing-block' };
  assert.throws(() => recordSurfaceSample(session, { surface: 'mail', parityDrift: sparse }),
    /parityDrift\[1\] must be a plain object/);
  const inherited = Object.assign(Object.create(Array.prototype), { 1: { code: 'reading-order' } });
  Object.setPrototypeOf(sparse, inherited);
  assert.throws(() => recordSurfaceSample(session, { surface: 'mail', parityDrift: sparse }), /plain array/);
  assert.equal(summarizeTelemetry(session).rollup.samples, 1);
});

test('rejects invalid IDs, measurements and budgets before recording', () => {
  const session = createTelemetrySession();
  const before = summarizeTelemetry(session);
  for (const sample of [{ surface: 'web' }, { surface: 'MAIL', renderMs: 5 },
    { surface: 'toString', renderMs: 5 }, { surface: 'web', renderMs: '5' }, { surface: 'web', renderMs: NaN },
    { surface: 'web', renderMs: Infinity }, { surface: 'web', renderMs: -1 }, { surface: 'web', clipping: 1.5 },
    { surface: 'web', missingBindings: -2 }, { surface: 'web', overflow: Number.MAX_SAFE_INTEGER + 1 },
    { surface: 'web', a11yWarnings: [{ code: ' ' }] }]) {
    assert.throws(() => recordSurfaceSample(session, /** @type {Sample} */ (/** @type {unknown} */ (sample))));
  }
  assert.throws(() => createTelemetrySession({ budgets: { web: { renderMs: -1 } } }), /nonnegative milliseconds/);
  assert.throws(() => createTelemetrySession({ budgets: { tui: { overflow: 0.5 } } }), /safe integer/);
  assert.throws(() => createTelemetrySession({ budgets: { email: {}, mail: {} } }), /single budget/);
  assert.deepEqual(summarizeTelemetry(session), before);
});

test('rejects an unsafe rollup sum without updating the surface totals', () => {
  const session = createTelemetrySession();
  recordSurfaceSample(session, { surface: 'web', overflow: Number.MAX_SAFE_INTEGER });
  const before = summarizeTelemetry(session);
  assert.throws(() => recordSurfaceSample(session, { surface: 'email', renderMs: 1, overflow: 1 }), /overflow total/);
  assert.deepEqual(summarizeTelemetry(session), before);
});
