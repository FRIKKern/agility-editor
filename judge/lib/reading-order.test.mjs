import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadSnapshot } from '../judge.mjs';
import { verifyReadingOrder } from './reading-order.mjs';

const makeBox = (block, x, y, w = 12) => ({ block, x, y, w, h: 10 });
const ORDER = ['title', 'intro', 'more'];

function evidence() {
  const capture = () => ({ reading_order: [...ORDER], focusables: [] });
  const visual = () => ({
    ...capture(), boxes: [makeBox('title', 0, 0), makeBox('intro', 20, 0), makeBox('more', 0, 20)],
  });
  return { source: { reading_order: [...ORDER] }, surfaces: { web: visual(), email: visual(), tui: capture() } };
}

const codes = (verdict) => verdict.violations.map(({ code }) => code);
const fixture = (name) => loadSnapshot(fileURLToPath(new URL(`../mutations/${name}/snapshot.json`, import.meta.url)));

test('accepts complete evidence with stable orders and metrics', () => {
  const bundle = evidence();
  bundle.surfaces.web.boxes.reverse();
  assert.deepEqual(verifyReadingOrder(bundle), {
    ok: true, violations: [],
    metrics: {
      sourceBlocks: 3, visualCaptures: 2, inversions: 0, visualReorders: 0,
      orphanedFocusables: 0, positiveTabindexes: 0,
    },
    surfaceSummary: Object.fromEntries(['web', 'email', 'tui'].map((surface) => [surface, {
      ok: true, readingOrder: ORDER, focusableCount: 0,
      visualOrders: surface === 'tui' ? [] : [{ path: `surfaces.${surface}.boxes`, readingOrder: ORDER }],
    }])),
  });
});

test('reads judge frames and catches the planted reading-order mutation', () => {
  const clean = fixture('clean');
  const capture = { reading_order: clean.reading_order, focusables: [], frames: clean.frames };
  const bundle = {
    source: { reading_order: clean.blocks.map(({ id }) => id) },
    surfaces: { web: { ...capture }, email: capture, tui: capture },
  };
  const check = () => verifyReadingOrder(bundle, { rowTolerance: 32 });
  assert.equal(check().ok, true);
  bundle.surfaces.web.reading_order = fixture('reading-order').reading_order;
  assert.deepEqual(codes(check()), ['invalid-reading-order']);
});

test('reports DOM and TUI inversions and out-of-band geometry changes', () => {
  const bundle = evidence();
  const { web, email, tui } = bundle.surfaces;
  web.boxes[0].x = 40;
  email.reading_order.reverse();
  email.boxes = [makeBox('more', 0, 0), makeBox('intro', 0, 20), makeBox('title', 0, 40)];
  tui.reading_order = ['intro', 'title', 'more'];
  const verdict = verifyReadingOrder(bundle);
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.violations.map(({ code, surface, path, blockId, precedingBlockId, severity }) =>
    [code, surface, path, blockId, precedingBlockId, severity]), [
    ['out-of-band-reorder', 'web', 'surfaces.web.boxes', 'title', 'intro', 'error'],
    ['reading-order-inversion', 'email', 'surfaces.email.reading_order', 'intro', 'more', 'error'],
    ['reading-order-inversion', 'email', 'surfaces.email.reading_order', 'title', 'more', 'error'],
    ['reading-order-inversion', 'tui', 'surfaces.tui.reading_order', 'title', 'intro', 'error'],
  ]);
  assert.equal(verdict.metrics.inversions, 3);
  assert.equal(verdict.metrics.visualReorders, 1);
});

test('reports missing and unexpected blocks without spurious inversions', () => {
  const bundle = evidence();
  bundle.surfaces.tui.reading_order.splice(1, 1, 'extras');
  bundle.surfaces.web.boxes.splice(1, 1, makeBox('other', 20, 0));
  const verdict = verifyReadingOrder(bundle);
  assert.deepEqual(verdict.violations.map(({ code, surface, blockId }) => [code, surface, blockId]), [
    ['missing-block', 'web', 'intro'], ['unexpected-block', 'web', 'other'],
    ['missing-block', 'tui', 'intro'], ['unexpected-block', 'tui', 'extras'],
  ]);
});

test('anchors rows at the top and sorts by the configured leading edge', () => {
  const bundle = evidence();
  bundle.surfaces.web.boxes = [makeBox('more', -2, 8, 100), makeBox('intro', 0, 0), makeBox('title', 20, 4)];
  bundle.surfaces.email.boxes = [makeBox('intro', 20, 0), makeBox('title', 0, 0, 50), makeBox('more', 0, 20)];
  assert.equal(verifyReadingOrder(bundle).ok, false);
  const verdict = verifyReadingOrder(bundle, { rowTolerance: 4, direction: 'rtl' });
  assert.equal(verdict.ok, true);
});

test('geometry ties keep observed order independent of box list order', () => {
  const bundle = evidence();
  bundle.surfaces.web.boxes = [makeBox('more', 0, 20), makeBox('intro', 0, 0), makeBox('title', 0, 0)];
  const before = verifyReadingOrder(bundle);
  assert.equal(before.ok, true);
  bundle.surfaces.web.boxes.reverse();
  assert.deepEqual(verifyReadingOrder(bundle), before);
});

test('accepts mail and rejects competing aliases', () => {
  const { source, surfaces: { web, email, tui } } = evidence();
  const bundle = { source, surfaces: { web, mail: email, tui } };
  const verdict = verifyReadingOrder(bundle);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.surfaceSummary.email.visualOrders[0].path, 'surfaces.mail.boxes');
  const ambiguous = { source, surfaces: { ...bundle.surfaces, email } };
  assert.deepEqual(codes(verifyReadingOrder(ambiguous)), ['ambiguous-surface']);
});

test('checks focus references and positive tabindex across surfaces', () => {
  const bundle = evidence();
  const { web, email, tui } = bundle.surfaces;
  web.focusables = [{ id: 'title', tabindex: 0 }, { id: 'details', blockId: 'intro', tabindex: 3 }, { id: 'loose' }];
  email.focusables = [{ id: 'details', blockId: 'intro', tabindex: ' +2 ' }, { id: 'footer', blockId: 'more' }];
  tui.focusables = [{ id: 'details', blockId: 'intro', tabindex: -1 }, { id: 'more', tabindex: 1 }];
  tui.reading_order.splice(1, 1);
  const verdict = verifyReadingOrder(bundle);
  assert.deepEqual(verdict.violations.map(({ code, surface, blockId, focusId, tabindex }) =>
    [code, surface, blockId, focusId, tabindex]), [
    ['positive-tabindex', 'web', 'intro', 'details', 3], ['orphaned-focusable', 'web', 'loose', 'loose', undefined],
    ['positive-tabindex', 'email', 'intro', 'details', 2], ['missing-block', 'tui', 'intro', undefined, undefined],
    ['orphaned-focusable', 'tui', 'intro', 'details', undefined], ['positive-tabindex', 'tui', 'more', 'more', 1],
  ]);
  assert.equal(verdict.metrics.orphanedFocusables, 2);
  assert.equal(verdict.metrics.positiveTabindexes, 3);
});

test('empty or malformed required evidence fails closed', () => {
  assert.deepEqual(codes(verifyReadingOrder(null)), ['invalid-reading-order', ...Array(3).fill('missing-capture')]);
  for (const order of [[], ['title', 'title'], ['\u200b'], ['\t']]) {
    const bundle = evidence();
    bundle.source.reading_order = order;
    assert.deepEqual(codes(verifyReadingOrder(bundle)), ['invalid-reading-order']);
  }
  for (const options of [null, { rowTolerance: NaN }, { rowTolerance: -1 }, { direction: 'down' }]) {
    assert.deepEqual(codes(verifyReadingOrder(evidence(), options)), ['invalid-options']);
  }
});

test('rejects malformed visual and focus evidence', () => {
  const { source, surfaces: { web, email: visual, tui } } = evidence();
  web.focusables = undefined;
  const { boxes, ...email } = visual;
  const frames = {
    small: { 360: { boxes: [] }, '0375': { boxes: web.boxes } },
    desktop: { 1280: { boxes: [makeBox('title', 0, Infinity)] } },
    blank: {},
  };
  const bundle = { source, surfaces: { web, tui, email: { ...email, frames } } };
  assert.deepEqual(verifyReadingOrder(bundle).violations.map(({ code, path }) => [code, path]), [
    ['invalid-focusables', 'surfaces.web.focusables'], ['invalid-frame', 'surfaces.email.frames["blank"]'],
    ['invalid-boxes', 'surfaces.email.frames["desktop"]["1280"].boxes'],
    ['invalid-viewport', 'surfaces.email.frames["small"]["0375"]'],
    ['invalid-boxes', 'surfaces.email.frames["small"]["360"].boxes'],
  ]);
  web.boxes[1] = { ...web.boxes[0] };
  assert.equal(codes(verifyReadingOrder(bundle))[0], 'invalid-boxes');
});

function forbid(target, key) {
  Object.defineProperty(target, key, { configurable: true, get() { assert.fail(`read ${String(key)}`); } });
}

test('rejects accessors without invoking getters', () => {
  const bundle = evidence();
  forbid(bundle.source, 'reading_order');
  forbid(bundle.surfaces.email.boxes[0], 'x');
  forbid(bundle.surfaces.tui.reading_order, 1);
  forbid(bundle.surfaces.web, 'focusables');
  assert.deepEqual(codes(verifyReadingOrder(bundle)), [
    'invalid-reading-order', 'invalid-focusables', 'invalid-boxes', 'invalid-reading-order',
  ]);

  const other = evidence();
  const focus = { id: 'title' };
  forbid(focus, 'tabindex');
  other.surfaces.web.focusables.push(focus);
  forbid(other.surfaces.web.boxes, Symbol.iterator);
  forbid(other.surfaces, 'mail');
  assert.deepEqual(codes(verifyReadingOrder(other)), ['invalid-tabindex', 'ambiguous-surface']);
  const options = {};
  forbid(options, 'rowTolerance');
  assert.deepEqual(codes(verifyReadingOrder(evidence(), options)), ['invalid-options']);
});

test('accepts only plain records and ignores inherited evidence', () => {
  const bundle = evidence();
  bundle.surfaces.web.boxes[0] = Object.create(bundle.surfaces.web.boxes[0]);
  bundle.surfaces.email = Object.create(bundle.surfaces.email);
  bundle.surfaces.tui.focusables.push(Object.create({ id: 'title' }));
  assert.deepEqual(codes(verifyReadingOrder(bundle)), ['invalid-boxes', 'missing-capture', 'invalid-focusables']);
  const valid = evidence();
  const plain = (value) => Object.assign(Object.create(null), value);
  valid.surfaces.web.boxes = valid.surfaces.web.boxes.map(plain);
  assert.equal(verifyReadingOrder(plain(valid), plain({ direction: 'ltr' })).ok, true);
  forbid(Object.prototype, 'direction');
  try {
    assert.equal(verifyReadingOrder(valid).ok, true);
  } finally {
    delete Object.prototype['direction'];
  }
});

test('rejects sparse arrays and ignores inherited array entries', () => {
  const bundle = evidence();
  const sparse = new Array(2 ** 32 - 1);
  Object.setPrototypeOf(sparse, { 0: 'title' });
  bundle.source.reading_order = sparse;
  delete bundle.surfaces.web.boxes[1];
  bundle.surfaces.email.focusables = new Array(2);
  delete bundle.surfaces.tui.reading_order[1];
  assert.deepEqual(codes(verifyReadingOrder(bundle)), [
    'invalid-reading-order', 'invalid-boxes', 'invalid-focusables', 'invalid-reading-order',
  ]);
});

test('rejects proxies and revoked array proxies without running traps', () => {
  const trap = () => assert.fail('ran a proxy trap');
  const bundle = evidence();
  const { proxy, revoke } = Proxy.revocable(bundle.surfaces.web.boxes, {});
  revoke();
  bundle.surfaces.web.boxes = proxy;
  bundle.surfaces.email = new Proxy(bundle.surfaces.email, { getPrototypeOf: trap, getOwnPropertyDescriptor: trap });
  assert.deepEqual(codes(verifyReadingOrder(bundle)), ['invalid-boxes', 'missing-capture']);
});

test('freezes the full verdict without mutating or retaining input references', () => {
  const bundle = evidence();
  bundle.surfaces.web.focusables = [{ id: 'title', tabindex: 1 }];
  const original = structuredClone(bundle);
  const verdict = verifyReadingOrder(bundle);
  assert.deepEqual(bundle, original);
  bundle.surfaces.web.reading_order.reverse();
  bundle.surfaces.web.boxes[0].x = 100;
  bundle.surfaces.web.focusables[0].tabindex = 0;
  assert.deepEqual(verifyReadingOrder(original), verdict);
  function checkFrozen(value) {
    if (value && typeof value === 'object') {
      assert.ok(Object.isFrozen(value));
      for (const item of Object.values(value)) checkFrozen(item);
    }
  }
  checkFrozen(verdict);
  checkFrozen(verifyReadingOrder(null));
});
