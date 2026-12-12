import assert from 'node:assert/strict';
import test from 'node:test';
import { auditMailTouchTargets, solveMailStack, verifyMailStackOrder } from './mail-stack.js';

const box = (id, bounds = {}) => ({ id, type: 'body', x: 0, y: 0, width: 300, height: 28, ...bounds });
const state = (blocks, surface = 'email') => ({ surfaces: { [surface]: { blocks } } });
const codes = ({ findings }) => findings.map(({ code }) => code);
const sample = () => [
  box('intro', { x: 308, width: 292, height: 64 }),
  box('detail', { width: 292, height: 72 }),
  box('next', { type: 'action', x: 308, y: 70, width: 28, height: 16 }),
  box('footer', { y: 92, width: 600, height: 24 }),
];

test('reflows 600px desktop columns in authored order across mobile widths', () => {
  const blocks = sample(), input = state(blocks);
  for (const mobileWidth of [320, 360, 375, 414]) {
    const result = solveMailStack(input, { mobileWidth, gap: 12 });
    assert.deepEqual(result, {
      surface: 'email', desktopWidth: 600, mobileWidth, gap: 12, contentHeight: 240, desktopBlocks: blocks,
      mobileStack: [
        box('intro', { width: mobileWidth, height: 64 }),
        box('detail', { y: 76, width: mobileWidth, height: 72 }),
        box('next', { type: 'action', y: 160, width: mobileWidth, height: 44 }),
        box('footer', { y: 216, width: mobileWidth, height: 24 }),
      ],
    });
    assert.deepEqual(verifyMailStackOrder(result.desktopBlocks, result.mobileStack), { ok: true, findings: [] });
    assert.deepEqual(auditMailTouchTargets(result.mobileStack, { mobileWidth, gap: 12 }), { ok: true, findings: [] });
    assert.deepEqual(result, solveMailStack(structuredClone(input), { mobileWidth, gap: 12 }));
  }
  assert.equal(solveMailStack(input).mobileWidth, 360);
  assert.equal(solveMailStack(input).gap, 8);
});

test('normalizes the mail alias and refuses conflicting own keys even when a value is undefined', () => {
  const blocks = sample();
  assert.deepEqual(solveMailStack(state(blocks, 'mail')), solveMailStack(state(blocks)));
  for (const mail of [undefined, { blocks }]) {
    assert.throws(() => solveMailStack({ surfaces: { email: { blocks }, mail } }), /contain email and mail/);
  }
  assert.throws(() => solveMailStack(state(blocks, 'web')), /email must be a plain object/);
});

test('reports array and geometric order inversions independently', () => {
  const { desktopBlocks, mobileStack } = solveMailStack(state(sample()));
  const [first, second, ...rest] = mobileStack;
  const reversed = [{ ...second, y: 0 }, { ...first, y: second.height + 1 }, ...rest];
  assert.deepEqual(codes(verifyMailStackOrder(desktopBlocks, reversed)), ['reading-order']);
  assert.deepEqual(codes(verifyMailStackOrder(desktopBlocks, [reversed[1], reversed[0], ...rest])), ['reading-order']);
});

test('reports dropped, duplicate, and unexpected blocks', () => {
  const { desktopBlocks, mobileStack } = solveMailStack(state(sample()));
  const [first, second, third, fourth] = mobileStack;
  const modified = [first, { ...second, id: first.id }, { ...third, id: 'unknown' }, fourth];
  assert.deepEqual(codes(verifyMailStackOrder(desktopBlocks, modified)),
    ['duplicate-block', 'unexpected-block', 'missing-block', 'missing-block']);
  assert.deepEqual(codes(verifyMailStackOrder(desktopBlocks, [])), Array(4).fill('missing-block'));
});

test('finds overlapping desktop and mobile boxes, allowing desktop edge contact', () => {
  const desktop = [box('first', { height: 100 }), box('second', { x: 300 }), box('third', { y: 100 })];
  const { mobileStack } = solveMailStack(state(desktop));
  assert.equal(verifyMailStackOrder(desktop, mobileStack).ok, true);
  desktop[1].x = 299.5;
  const mobile = mobileStack.map((entry, i) => i === 2 ? { ...entry, y: mobileStack[1].y + 1 } : entry);
  assert.deepEqual(codes(verifyMailStackOrder(desktop, mobile)), ['desktop-overlap', 'mobile-overlap']);
  assert.throws(() => solveMailStack(state(desktop)), /desktop blocks overlap/);
});

test('desktop overlap agrees with pairwise checks for fractional edges', () => {
  let seed = 34;
  const next = () => (seed = (seed * 48271) % 2147483647) % 20;
  for (let trial = 0; trial < 100; trial++) {
    const blocks = Array.from({ length: 12 }, (_, i) => box(`block-${i}`, {
      x: next() * 1.25, y: next() * 1.25, width: (next() % 4 + 1) * 1.25, height: (next() % 4 + 1) * 1.25,
    }));
    const stack = blocks.map((entry, i) => ({ ...entry, x: 0, y: i * 8 }));
    const intersects = blocks.some((a, i) => blocks.slice(i + 1).some((b) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
    assert.equal(codes(verifyMailStackOrder(blocks, stack)).includes('desktop-overlap'), intersects);
  }
});

test('audits CTA dimensions, viewport bounds, and positive separation', () => {
  const first = box('first', { interactive: true, width: 43.5, height: 43.5 });
  const second = box('second', { type: 'link', x: 1, y: 43.5, width: 414, height: 44 });
  assert.deepEqual(codes(auditMailTouchTargets([first, second])),
    ['touch-width', 'touch-height', 'mobile-overflow', 'touch-gap']);
  const exact = [box('first', { type: 'cta', width: 44, height: 44 }),
    box('second', { y: 44.25, width: 414, height: 1 })];
  assert.equal(auditMailTouchTargets(exact).ok, true);
  assert.deepEqual(codes(auditMailTouchTargets(exact, { mobileWidth: 413, gap: 1 })),
    ['mobile-overflow', 'touch-gap']);
  assert.equal(auditMailTouchTargets(exact, { gap: 0.25 }).ok, true);
});

test('rejects accessors on records, list slots, and options without calling them', () => {
  let calls = 0;
  const accessor = (key, data = {}) => Object.defineProperty(data, key, { get() { calls++; throw Error('getter'); } });
  const good = state(sample());
  const stack = solveMailStack(good).mobileStack;
  assert.throws(() => solveMailStack(accessor('surfaces')), /own data properties/);
  assert.throws(() => solveMailStack({ surfaces: accessor('email') }), /own data properties/);
  assert.throws(() => solveMailStack({ surfaces: accessor('mail', good.surfaces) }), /email and mail/);
  assert.throws(() => solveMailStack({ surfaces: { email: accessor('blocks') } }), /own data properties/);
  const indexed = accessor('0', [box('only')]);
  assert.throws(() => solveMailStack(state(indexed)), /own data properties/);
  assert.throws(() => verifyMailStackOrder(sample(), indexed), /own data properties/);
  assert.throws(() => auditMailTouchTargets(indexed), /own data properties/);
  assert.throws(() => solveMailStack(state(sample()), accessor('gap')), /own data properties/);
  assert.throws(() => auditMailTouchTargets(stack, accessor('mobileWidth')), /own data properties/);
  assert.throws(() => auditMailTouchTargets([accessor('width', box('bad'))]), /own data properties/);
  assert.equal(solveMailStack(state([accessor('content', box('safe'))])).mobileStack[0].id, 'safe');
  assert.equal(calls, 0);
});

test('accepts null-prototype records and rejects custom prototypes and non-records', () => {
  const plain = (data) => Object.assign(Object.create(null), data);
  const input = plain({ surfaces: plain({ email: plain({ blocks: sample().map(plain) }) }) });
  const plan = solveMailStack(input, plain({ mobileWidth: 414 }));
  assert.deepEqual(plan, solveMailStack(state(sample()), { mobileWidth: 414 }));
  for (const value of [null, [], new Date(0), Object.create({ surfaces: input.surfaces })]) {
    assert.throws(() => solveMailStack(value), /plain object/);
  }
  const viaPrototype = Object.create(box('inherited'));
  assert.throws(() => auditMailTouchTargets([viaPrototype]), /plain object/);
  assert.throws(() => solveMailStack(input, Object.create({ mobileWidth: 320 })), /plain object/);
});

test('never reads an inherited property on an ordinary record', () => {
  let calls = 0;
  Object.defineProperty(Object.prototype, 'interactive', { configurable: true, get() { calls++; return true; } });
  try {
    const { mobileStack } = solveMailStack(state([box('prose', { height: 12 })]));
    assert.equal(mobileStack[0].height, 12);
    assert.equal(auditMailTouchTargets([box('prose', { width: 5, height: 5 })]).ok, true);
    assert.equal(calls, 0);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'interactive');
  }
});

test('rejects sparse arrays, extra keys, and subclasses', () => {
  class BoxList extends Array {}
  const sparse = Array(1_000_000), endpoints = Array(1_000_000);
  endpoints[0] = box('first');
  endpoints[999_999] = box('last');
  const disguised = [box('first'), , box('last')];
  Object.defineProperty(disguised, 'extra', { value: box('extra') });
  const subclass = new BoxList();
  subclass.push(box('first'));
  const standardWithExtra = Object.assign([box('first')], { [Symbol('extra')]: true });
  const good = sample();
  for (const bad of [sparse, endpoints, disguised, subclass, standardWithExtra]) {
    assert.throws(() => solveMailStack(state(bad)), /dense standard array/);
    assert.throws(() => verifyMailStackOrder(bad, good), /dense standard array/);
    assert.throws(() => verifyMailStackOrder(good, bad), /dense standard array/);
    assert.throws(() => auditMailTouchTargets(bad), /dense standard array/);
  }
  assert.throws(() => solveMailStack(state([])), /at least one box/);
  assert.throws(() => auditMailTouchTargets([]), /at least one box/);
});

test('rejects invalid measurements, metadata, and viewport widths', () => {
  const good = state(sample());
  for (const invalid of [-1, Infinity, -Infinity, NaN, '44', null, undefined, 1n, {}]) {
    for (const key of ['x', 'y', 'width', 'height']) {
      const bad = [box('bad', { [key]: invalid })];
      assert.throws(() => solveMailStack(state(bad)), RangeError);
      assert.throws(() => auditMailTouchTargets(bad), RangeError);
    }
  }
  for (const mobileWidth of [319.99, 414.01, 600, NaN, '360']) {
    assert.throws(() => solveMailStack(good, { mobileWidth }), RangeError);
    assert.throws(() => auditMailTouchTargets(sample(), { mobileWidth }), RangeError);
  }
  for (const gap of [0, -1, Infinity, '8']) {
    assert.throws(() => solveMailStack(good, { gap }), RangeError);
    assert.throws(() => auditMailTouchTargets(sample(), { gap }), RangeError);
  }
  for (const invalid of [{ id: ' ' }, { type: 42 }, { interactive: 'true' }]) {
    assert.throws(() => solveMailStack(state([box('bad', invalid)])), TypeError);
  }
  assert.throws(() => solveMailStack(state([box('outside', { x: 301 })])), /exceeds the desktop sheet/);
  assert.throws(() => solveMailStack(state([box('huge', { y: Number.MAX_SAFE_INTEGER })])), /bottom edge/);
  const full = [box('tall', { height: Number.MAX_SAFE_INTEGER }), box('next', { x: 300 })];
  assert.throws(() => solveMailStack(state(full), { gap: 0.1 }), /below coordinate precision/);
});

test('freezes plans and findings deeply and keeps inputs mutable', () => {
  function checkFrozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.equal(Object.isFrozen(value), true);
    Object.values(value).forEach(checkFrozen);
  }
  const blocks = sample(), input = state(blocks), options = { mobileWidth: 320 };
  const plan = solveMailStack(input, options);
  const order = verifyMailStackOrder(plan.desktopBlocks, plan.mobileStack.slice(1));
  const audit = auditMailTouchTargets([box('small', { type: 'cta', height: 20 })]);
  [plan, order, audit].forEach(checkFrozen);
  assert.throws(() => Object.assign(plan.mobileStack[0], { width: 0 }), TypeError);
  assert.throws(() => Object.assign(order.findings[0], { path: 'other' }), TypeError);
  assert.throws(() => Array.prototype.pop.call(audit.findings), TypeError);
  for (const value of [input, input.surfaces, input.surfaces.email, blocks, ...blocks, options]) {
    assert.equal(Object.isFrozen(value), false);
  }
  blocks[0].height = 63;
  options.mobileWidth = 414;
  assert.equal(plan.desktopBlocks[0].height, 64);
  assert.equal(plan.mobileStack[0].width, 320);
});
