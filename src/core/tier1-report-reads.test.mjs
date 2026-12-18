import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTier1ReadinessReport, formatTier1Summary } from './tier1-report.js';

/** The report of synthetic evidence, hostile shapes included. @param {unknown} input */
const build = (input) => buildTier1ReadinessReport(/** @type {never} */ (input));

const revision = 'rev-3';
const audit = (surface) => ({ surface, ok: true, issues: [] });
const parity = (surface) => ({ surface, ok: true, metrics: { preservedFields: 1 }, issues: [] });

// Synthetic evidence that holds: every surface current, every audit clean.
function fixture() {
  return { revision, surfaces: {
    web: { stage1: { revision, a11y: audit('web'), stats: { web: { blocks: 2, fields: { declared: 1, bound: 1 } },
      mail: { htmlBytes: 9 }, tui: { rows: 4 }, overBudget: [] } } },
    email: { stage1: { revision, a11y: audit('mail'), parity: parity('mail'),
      compatibility: { ok: true, findings: [], gmail: { bytes: 9 } } } },
    tui: { stage1: { revision, a11y: audit('tui'), parity: parity('tui'), flow: { focusOrder: ['a'], findings: [],
      viewport: { cols: 40, rows: 12 }, contentRows: 3, focusLinks: { a: { next: null, previous: null } } } } },
  } };
}

const codes = (report) => report.blockers.map(({ surface, check, code }) => `${surface}/${check}/${code}`);

test('valid synthetic evidence is ready and its summary is unchanged', () => {
  const report = build(fixture());
  assert.equal(report.ready, true);
  assert.deepEqual(report.surfaces.web.metrics, { blocks: 2, fields: { declared: 1, bound: 1 } });
  assert.deepEqual(report.surfaces.tui.stage1.metrics.tui, { viewport: { cols: 40, rows: 12 }, contentRows: 3 });
  assert.equal(report.summaryText.split('\n')[0], 'Tier 1 READY (revision rev-3)');
});

test('a finding getter never runs and its key is not copied', () => {
  const input = fixture();
  let calls = 0;
  const finding = { code: 'contrast' };
  Object.defineProperty(finding, 'message', { enumerable: true, get: () => { calls++; return 'ran'; } });
  input.surfaces.web.stage1.a11y = { surface: 'web', ok: false, issues: [finding] };
  const report = build(input);
  assert.equal(calls, 0);
  assert.deepEqual(codes(report), ['web/a11y/contrast']);
  assert.equal(Object.hasOwn(report.blockers[0], 'message'), false);
});

test('keys planted on Object.prototype and Array.prototype supply nothing', () => {
  const saved = Object.getOwnPropertyDescriptor(Object.prototype, 'revision');
  try {
    Reflect.set(Object.prototype, 'revision', revision);
    Array.prototype[0] = { code: 'planted' };
    const report = build({ surfaces: {} });
    assert.equal(report.blockers[0].code, 'missing-release-revision');
    const input = fixture();
    input.surfaces.web.stage1.a11y = { surface: 'web', ok: false, issues: [, ] };
    assert.deepEqual(codes(build(input)), ['web/a11y/missing-report']);
  } finally {
    if (saved) Object.defineProperty(Object.prototype, 'revision', saved);
    else Reflect.deleteProperty(Object.prototype, 'revision');
    delete Array.prototype[0];
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Object.prototype, 'revision'), false);
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
});

test('a list whose keys pass its length is refused, never read short', () => {
  const input = fixture();
  const lying = new Proxy([], {
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (target, key) => key === '0'
      ? { value: { code: 'hidden' }, enumerable: true, writable: true, configurable: true }
      : Reflect.getOwnPropertyDescriptor(target, key),
  });
  input.surfaces.web.stage1.a11y = { surface: 'web', ok: true, issues: lying };
  assert.deepEqual(codes(build(input)), ['web/a11y/missing-report']);
});

test('throwing and revoked proxies are unreadable evidence, not a thrown error', () => {
  const input = fixture();
  const trap = () => { throw new Error('trap'); };
  input.surfaces.email.stage1 = /** @type {never} */ (new Proxy({}, { get: trap, ownKeys: trap,
    getOwnPropertyDescriptor: trap }));
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  input.surfaces.tui = /** @type {never} */ (proxy);
  const report = build(input);
  assert.deepEqual(codes(report), ['email/revision/missing-revision', 'tui/revision/missing-evidence']);
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  const flow = fixture();
  flow.surfaces.tui.stage1.flow.findings = revoked.proxy;
  assert.deepEqual(codes(build(flow)), ['tui/tui-flow/missing-report']);
});

test('a record with no prototype prints as text instead of throwing', () => {
  const input = fixture();
  input.surfaces.web.stage1.a11y = { surface: 'web', ok: false,
    issues: [{ code: Object.create(null), message: Object.create(null), path: Object.create(null) }] };
  const report = build(input);
  assert.match(report.summaryText, /Blocker \[Web, Stage 1, \[object Object\]\] \[object Object\] - \[object Object\]/);
  assert.doesNotThrow(() => formatTier1Summary(/** @type {never} */ (Object.create(null))));
});

test('replaced built-ins and a planted Array.prototype.length change nothing', () => {
  const expected = build(fixture());
  const blocked = fixture();
  blocked.surfaces.web.stage1.a11y = { surface: 'web', ok: false, issues: [{ code: 'contrast', message: 'Low' }] };
  const blockedText = build(blocked).summaryText;
  const A = Array.prototype, S = String.prototype, R = RegExp.prototype;
  const saved = { push: A.push, map: A.map, join: A.join, filter: A.filter, every: A.every,
    iterator: A[Symbol.iterator],
    trim: S.trim, replace: S.replace, exec: R.exec, isArray: Array.isArray, hasOwn: Object.hasOwn,
    ownKeys: Reflect.ownKeys, String: globalThis.String };
  let report, again;
  try {
    A.length = 5;
    A.push = function () { return 0; };
    A.map = A.filter = function () { return []; };
    A.join = function () { return 'joined'; };
    A.every = /** @type {never} */ (function () { return true; });
    A[Symbol.iterator] = function* () {};
    S.trim = function () { return ''; };
    S.replace = function () { return 'replaced'; };
    R.exec = function () { return null; };
    Array.isArray = /** @type {never} */ (() => false);
    Object.hasOwn = () => false;
    Reflect.ownKeys = () => [];
    globalThis.String = /** @type {never} */ (() => 'string');
    report = build(fixture());
    again = build(blocked);
  } finally {
    A.length = 0;
    A.push = saved.push; A.map = saved.map; A.join = saved.join; A.filter = saved.filter; A.every = saved.every;
    A[Symbol.iterator] = saved.iterator;
    S.trim = saved.trim; S.replace = saved.replace; R.exec = saved.exec;
    Array.isArray = saved.isArray; Object.hasOwn = saved.hasOwn; Reflect.ownKeys = saved.ownKeys;
    globalThis.String = saved.String;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(String.prototype.trim, saved.trim);
  assert.equal(report.ready, true);
  assert.equal(report.summaryText, expected.summaryText);
  assert.equal(again.ready, false);
  assert.equal(again.summaryText, blockedText);
  assert.equal([1, 2].join('-'), '1-2');
});

test('an object met twice in one call is read once', () => {
  const input = fixture();
  let keys = 0, slots = 0;
  const finding = new Proxy({ code: 'contrast', message: 'Low' }, {
    ownKeys: (target) => { keys++; return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor: (target, key) => { slots++; return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  input.surfaces.web.stage1.a11y = { surface: 'web', ok: false, issues: [finding, finding] };
  input.surfaces.email.stage1.a11y = { surface: 'mail', ok: false, issues: [finding] };
  const report = build(input);
  assert.deepEqual([keys, slots], [1, 2]);
  assert.deepEqual(codes(report), ['web/a11y/contrast', 'web/a11y/contrast', 'email/a11y/contrast']);
});

test('a getter planted on Object.prototype never runs when Web evidence is missing', () => {
  let calls = 0, report;
  Object.defineProperty(Object.prototype, 'stats', { configurable: true, get: () => { calls++; return true; } });
  try {
    const input = fixture();
    delete input.surfaces.web;
    report = build(input);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'stats');
  }
  assert.equal(Object.hasOwn(Object.prototype, 'stats'), false);
  assert.equal(calls, 0);
  assert.equal(report.surfaces.web.metrics, null);
  assert.deepEqual(codes(report), ['web/revision/missing-evidence']);
});

test('a huge sparse list is refused without walking its length', () => {
  const sparse = [];
  sparse.length = 0xffffffff;
  const huge = new Proxy(sparse, {});
  const report = build(fixture());
  const summary = formatTier1Summary(/** @type {never} */ ({ ...report,
    stage2: { status: 'pending', fallbackSurfaces: huge } }));
  assert.equal(summary.split('\n')[2], 'Stage 2 Visual Taste - pending');
  const input = fixture();
  input.surfaces.web.stage1.a11y = { surface: 'web', ok: true, issues: /** @type {never} */ (huge) };
  assert.deepEqual(codes(build(input)), ['web/a11y/missing-report']);
});
