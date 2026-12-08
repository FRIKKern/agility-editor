import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSpineBounds, computeSurfaceSafeFrame } from './spine-bounds.js';

/** @typedef {import('./spine-bounds.js').SpineElement} SpineElement */

const web = /** @type {const} */ ({ surface: 'web', width: 375 });
const email = /** @type {const} */ ({ surface: 'email', width: 320 });
const tui = /** @type {const} */ ({ surface: 'tui', width: 80 });
const rect = (x = 0, y = 0, width = 44, height = 44) => ({ x, y, width, height });

/** @param {string} id @param {SpineElement['box']} box @param {Partial<SpineElement>} [extra] */
const bound = (id, box, extra) => ({ id, box, binding: { field: `content.${id}` }, ...extra });

/** @param {import('./spine-bounds.js').Viewport} viewport @param {SpineElement[]} elements */
const codes = (viewport, elements) => auditSpineBounds(viewport, elements).findings.map(({ code }) => code);

/** @param {object} target @param {PropertyKey} key */
function accessor(target, key) {
  return Object.defineProperty(target, key, { enumerable: true, configurable: true,
    get() { assert.fail('input getter executed'); } });
}

test('canonical safe areas and edge-aligned boxes', () => {
  const budgets = /** @type {const} */ ([
    ['web', 1280, 720, 'px', 44], ['web', 375, 667, 'px', 44],
    ['email', 600, null, 'px', 44], ['email', 320, null, 'px', 44],
    ['tui', 120, 40, 'cell', null], ['tui', 80, 24, 'cell', null],
  ]);
  for (const [surface, width, height, unit, minTouchSize] of budgets) {
    const viewport = { surface, width };
    const safeArea = { x: 0, y: 0, width, height };
    const frame = computeSurfaceSafeFrame(viewport);
    assert.deepEqual(frame, { surface, width, height, unit, safeArea, minTouchSize });
    const elements = [bound('cta', { ...safeArea, height: height ?? 1400 }, { type: 'button' })];
    assert.deepEqual(auditSpineBounds(viewport, elements), { ok: true, frame, findings: [] });
  }
});

test('Email alias, insets and height budget', () => {
  const viewport = { ...email, height: 240, insets: { top: 5, right: 11, bottom: 15, left: 9 } };
  const mail = /** @type {const} */ ({ ...viewport, surface: 'mail' });
  const frame = computeSurfaceSafeFrame(viewport);
  assert.deepEqual(frame.safeArea, rect(9, 5, 300, 220));
  assert.deepEqual(computeSurfaceSafeFrame(mail), frame);
  const elements = [bound('body', rect(9, 5, 300, 221))];
  assert.deepEqual(auditSpineBounds(mail, elements), auditSpineBounds(viewport, elements));
  assert.deepEqual(codes(mail, elements), ['box-clipping']);
  assert.deepEqual(computeSurfaceSafeFrame({ ...tui, insets: { left: 2, bottom: 1 } }).safeArea, rect(2, 0, 78, 23));
});

test('clipping at all four edges and horizontal overflow', () => {
  const viewport = { ...web, height: 80, insets: { left: 10, right: 20, top: 5, bottom: 15 } };
  for (const box of [rect(9, 5, 44, 60), rect(312, 5, 44, 60), rect(400, 5)]) {
    assert.deepEqual(codes(viewport, [bound('body', box)]), ['box-clipping', 'horizontal-overflow']);
  }
  for (const box of [rect(10, 4, 345, 60), rect(10, 5, 345, 61), rect(10, 100)]) {
    assert.deepEqual(codes(viewport, [bound('body', box)]), ['box-clipping']);
  }
  assert.deepEqual(codes(viewport, [bound('body', rect(10, 5, 345, 60))]), []);
  assert.deepEqual(codes(tui, [bound('line', rect(0, 23, 80, 2))]), ['box-clipping']);
});

test('direct and ancestor containers clip a child listed first', () => {
  const outer = { id: 'outer', box: rect(10, 10, 200, 100) };
  const inner = { id: 'inner', box: rect(20, 20, 200, 100), parentId: 'outer' };
  const child = bound('body', rect(170, 60, 45, 45), { parentId: 'inner' });
  const verdict = auditSpineBounds(web, [child, outer, inner]);
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.findings.map(({ code, path, elementId, field }) => ({ code, path, elementId, field })), [
    { code: 'box-clipping', path: 'elements[0].box', elementId: 'body', field: 'content.body' },
    { code: 'horizontal-overflow', path: 'elements[0].box', elementId: 'body', field: 'content.body' },
  ]);
  inner.box.width = 150;
  assert.deepEqual(codes(web, [child, outer, inner]), ['box-clipping', 'horizontal-overflow']);
  assert.deepEqual(codes(web, [{ ...child, box: rect(126, 66) }, outer, inner]), []);
});

test('one overlap per sibling pair affecting a binding', () => {
  const elements = [
    { id: 'outer', box: rect(0, 0, 200, 200) },
    { id: 'float', parentId: 'outer', box: rect(0, 0) },
    bound('first', rect(20, 0), { parentId: 'outer' }),
    bound('second', rect(44, 0), { parentId: 'outer' }),
    bound('edge', rect(88, 0), { parentId: 'outer' }),
    { id: 'float2', parentId: 'outer', box: rect(0, 0, 1, 1) },
  ];
  const { findings } = auditSpineBounds(web, elements);
  assert.deepEqual(findings.map(({ code, elementId, siblingId }) => [code, elementId, siblingId]), [
    ['sibling-overlap', 'first', 'float'], ['sibling-overlap', 'first', 'second'],
  ]);
  assert.deepEqual(codes(web, [bound('a', rect(0.1, 0, 0.2, 1)), bound('b', rect(0.3, 0, 0.2, 1))]), []);
  assert.deepEqual(codes(tui, [bound('a', rect(0, 0, 2, 1)), bound('b', rect(1, 0, 2, 1))]), ['sibling-overlap']);
});

test('pointer hit targets and one-cell TUI targets', () => {
  for (const viewport of [web, email, /** @type {const} */ ({ ...email, surface: 'mail' })]) {
    const elements = [
      bound('wide', rect(0, 0, 100, 43.99), { type: 'action' }),
      bound('tall', rect(0, 60, 43.99, 100), { interactive: true }),
      bound('disabled', rect(0, 180, 1, 1), { type: 'button', interactive: false }),
      bound('link', rect(0, 200), { type: 'link' }),
      bound('text', rect(0, 250, 10, 10), { type: 'heading' }),
    ];
    const { findings } = auditSpineBounds(viewport, elements);
    assert.deepEqual(findings.map(({ code, elementId }) => [code, elementId]), [
      ['touch-target', 'wide'], ['touch-target', 'tall'],
    ]);
  }
  assert.deepEqual(codes(tui, [bound('cta', rect(0, 0, 1, 1), { interactive: true })]), []);
});

test('omitted and zero-area allocations', () => {
  const elements = [
    bound('missing', undefined), bound('zeroWidth', rect(0, 0, 0, 44), { interactive: true }),
    bound('zeroHeight', rect(0, 0, 44, 0)), bound('allocated', rect()),
    { id: 'unmeasured' }, bound('child', rect(), { parentId: 'unmeasured' }),
  ];
  const { findings } = auditSpineBounds(web, elements);
  assert.deepEqual(findings.map(({ code, elementId }) => [code, elementId]), [
    ['unallocated', 'missing'], ['unallocated', 'zeroWidth'], ['unallocated', 'zeroHeight'], ['unallocated', 'child'],
  ]);
});

test('invalid viewport and box dimensions', () => {
  for (const viewport of [{ ...web, width: 360 }, { ...email, width: 375 }, { ...tui, width: 160 },
    { ...tui, height: 40 }, { ...tui, insets: { top: 0.5 } }, { ...email, insets: { bottom: 1 } },
    { ...web, insets: { left: 375 } }, { ...web, height: Infinity }, { ...web, height: null }]) {
    assert.throws(() => computeSurfaceSafeFrame(viewport), RangeError);
  }
  for (const box of [rect(0.5), rect(0, 0, 1.5, 1), rect(0, 0, 1, -1),
    rect(0, Infinity, 1, 1), rect(Number.MAX_SAFE_INTEGER, 0, 1, 1)]) {
    assert.throws(() => auditSpineBounds(tui, [bound('line', box)]), RangeError);
  }
  const numericObject = accessor({}, 'valueOf');
  const box = { ...rect(), width: /** @type {any} */ (numericObject) };
  assert.throws(() => auditSpineBounds(web, [bound('body', box)]), RangeError);
});

test('empty coverage, duplicate ids, unsafe fields and invalid parents', () => {
  for (const elements of [[], [{ id: 'free', box: rect() }],
    [bound('a', rect()), bound('a', rect())], [bound('a', rect(), { binding: { field: 'content.__proto__' } })],
    [bound('a', rect(), { parentId: 'missing' })], [bound('a', rect(), { parentId: 'a' })],
    [bound('a', rect(), { parentId: 'b' }), { id: 'b', parentId: 'a', box: rect() }]]) {
    assert.throws(() => auditSpineBounds(web, elements), TypeError);
  }
});

test('relevant accessors throw without invocation', () => {
  for (const key of ['surface', 'width', 'height', 'insets']) {
    assert.throws(() => computeSurfaceSafeFrame(accessor({ ...web }, key)), TypeError);
  }
  assert.throws(() => computeSurfaceSafeFrame({ ...web, insets: accessor({}, 'left') }), TypeError);
  for (const key of ['id', 'parentId', 'binding', 'type', 'interactive', 'box']) {
    assert.throws(() => auditSpineBounds(web, [accessor(bound('body', rect()), key)]), TypeError);
  }
  const badBinding = { ...bound('body', rect()), binding: accessor({ field: 'body' }, 'field') };
  assert.throws(() => auditSpineBounds(web, [badBinding]), TypeError);
  assert.throws(() => auditSpineBounds(web, [bound('body', accessor(rect(), 'width'))]), TypeError);
  assert.throws(() => auditSpineBounds(web, accessor([bound('body', rect())], 0)), TypeError);
  assert.deepEqual(codes(web, [accessor(bound('body', rect()), 'irrelevant')]), []);
});

test('strict record prototypes and inherited fields', () => {
  assert.throws(() => computeSurfaceSafeFrame(Object.create(accessor({}, 'surface'))), TypeError);
  assert.throws(() => computeSurfaceSafeFrame({ ...web, insets: Object.create(accessor({}, 'left')) }), TypeError);
  assert.throws(() => auditSpineBounds(web, [Object.create(accessor({}, 'id'))]), TypeError);
  const badBinding = { ...bound('body', rect()), binding: Object.create(accessor({}, 'field')) };
  assert.throws(() => auditSpineBounds(web, [badBinding]), TypeError);
  assert.throws(() => auditSpineBounds(web, [bound('body', Object.create(accessor({}, 'x')))]), TypeError);
  try {
    accessor(Object.prototype, 'interactive');
    accessor(Object.prototype, 'field');
    assert.deepEqual(codes(web, [bound('body', rect(0, 0, 1, 1))]), []);
    const badField = { ...bound('body', rect()), binding: /** @type {any} */ ({}) };
    assert.throws(() => auditSpineBounds(web, [badField]), TypeError);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'interactive');
    Reflect.deleteProperty(Object.prototype, 'field');
  }
});

test('sparse and nonstandard arrays', () => {
  const item = bound('body', rect());
  const sparse = [item];
  sparse.length = 2;
  const sparseWithExtraKey = Object.assign(sparse.slice(), { extra: item });
  const custom = Object.setPrototypeOf([item], Object.create(Array.prototype));
  const hidden = Object.defineProperty([item], '0', { enumerable: false });
  const customIterator = accessor([item], Symbol.iterator);
  for (const list of [sparse, sparseWithExtraKey, custom, hidden, customIterator]) {
    assert.throws(() => auditSpineBounds(web, list), TypeError);
  }
  accessor(Array.prototype, '1');
  let thrown;
  try {
    auditSpineBounds(web, sparseWithExtraKey);
  } catch (error) {
    thrown = error;
  } finally {
    Reflect.deleteProperty(Array.prototype, '1');
  }
  assert.ok(thrown instanceof TypeError);
});

test('frozen deterministic results from null-prototype inputs', () => {
  const record = (value) => Object.assign(Object.create(null), value);
  const viewport = record({ ...web, insets: record({ left: 3 }) });
  const box = record(rect());
  const binding = record({ field: 'content.body' });
  const elements = Object.freeze([record({ id: 'body', box, binding }), bound('peer', rect(20, 0))]);
  const verdict = auditSpineBounds(viewport, elements);
  assert.deepEqual(auditSpineBounds(viewport, elements), verdict);
  assert.equal(verdict.findings.length, 3);
  for (const value of [verdict, verdict.frame, verdict.frame.safeArea, verdict.findings, ...verdict.findings]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.throws(() => Object.assign(verdict.findings[0], { code: 'changed' }), TypeError);
  box.x = 100;
  binding.field = 'content.other';
  viewport.insets.left = 5;
  assert.equal(verdict.frame.safeArea.x, 3);
  assert.equal(verdict.findings[0].field, 'content.body');
  assert.ok(auditSpineBounds(viewport, elements).ok);
});
