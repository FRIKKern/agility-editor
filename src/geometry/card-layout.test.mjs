import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCardLayout } from './card-layout.js';
import { focalInsideCrop } from './focal.js';

const sample = {
  cta: 'Go', body: 'One line.\nNext line.', meta: '5 min read', heading: 'Card heading', badge: 'New',
  media: { width: 1600, height: 900, aspectRatio: 4 / 3, focal: [0.9, 0.1] },
};

/** @param {ReturnType<typeof computeCardLayout>} layout */
function assertStack(layout) {
  let bottom = 0;
  for (const box of Object.values(layout.slots)) {
    assert.ok(box.y >= bottom);
    assert.ok(box.x >= 0 && box.x + box.width <= layout.width);
    assert.ok(box.width > 0 && box.height > 0);
    assert.equal(box.y % layout.baselineStep, 0);
    bottom = box.y + box.height;
    if ('textBox' in box) {
      const { textBox, lineHeight, lineCount } = box;
      assert.ok(textBox.x >= box.x && textBox.x + textBox.width <= box.x + box.width);
      assert.ok(textBox.y >= box.y && textBox.y + textBox.height <= bottom);
      assert.equal(textBox.height, lineHeight * lineCount);
      assert.equal(textBox.y % layout.baselineStep, 0);
      assert.equal(lineHeight % layout.baselineStep, 0);
    }
  }
  assert.ok(bottom <= layout.height);
}

test('Web and Email presets keep ordered slots, aspect ratio and touch bounds', () => {
  for (const [surface, wide, narrow] of [['web', 1440, 360], ['email', 600, 320]]) {
    for (const [viewport, width] of [['desktop', wide], ['mobile', narrow]]) {
      const layout = computeCardLayout(sample, { surface, viewport });
      assert.equal(layout.surface, surface);
      assert.equal(layout.unit, 'px');
      assert.equal(layout.width, width);
      assert.deepEqual(Object.keys(layout.slots), ['media', 'badge', 'heading', 'meta', 'body', 'cta']);
      const { media, cta } = layout.slots;
      assert.equal(media.width / media.height, 4 / 3);
      assert.ok(focalInsideCrop([0.9, 0.1], media.crop));
      assert.ok(cta.width >= 44 && cta.height >= 44);
      assert.deepEqual(layout.findings, []);
      assertStack(layout);
    }
  }
});

test('Web slots keep their cadence after fractional media', () => {
  const layout = computeCardLayout(sample, { surface: 'web', width: 359 });
  const { media, badge, heading, meta, body, cta } = layout.slots;
  assert.equal(media.height, 245.25);
  assert.deepEqual([badge.y, heading.y, meta.y, body.y, cta.y], [272, 300, 336, 364, 412]);
  assert.deepEqual(body.textBox, { x: 16, y: 364, width: 327, height: 40 });
  assert.deepEqual(cta.textBox, { x: 28, y: 424, width: 20, height: 20 });
  assert.equal(layout.height, 472);
  assertStack(layout);
});

test('mail resolves to email, whose sheet caps at 600px', () => {
  assert.deepEqual(computeCardLayout(sample, { surface: 'mail', viewport: 'mobile' }),
    computeCardLayout(sample, { surface: 'email', viewport: 'mobile' }));
  assert.equal(computeCardLayout(sample, { surface: 'email', width: 900 }).width, 600);
});

test('TUI quantizes media, wide text and CTA geometry to cells', () => {
  const layout = computeCardLayout({ heading: '界界 界界', body: 'a\nb', cta: 'Go', media: sample.media },
    { surface: 'tui', width: 9, maxHeight: 15 });
  const { media, heading, body, cta } = layout.slots;
  assert.equal(layout.unit, 'cell');
  assert.equal(layout.height, 15);
  assert.equal(media.height, 5);
  assert.ok(Math.abs(media.crop[2] - media.crop[0] - 7 * 900 / (5 * 1600)) < 1e-15);
  assert.deepEqual([heading.y, heading.lineCount, heading.lineHeight], [7, 2, 1]);
  assert.deepEqual([body.y, body.height, cta.y, cta.width, cta.height], [10, 2, 13, 4, 1]);
  for (const box of [media, heading.textBox, body, body.textBox, cta, cta.textBox]) {
    assert.ok([box.x, box.y, box.width, box.height].every(Number.isSafeInteger));
  }
  assert.deepEqual(layout.findings, []);
  assertStack(layout);
});

test('headings wrap and long CTA labels expand the hit area', () => {
  const layout = computeCardLayout({ heading: 'Abcd Efgh', cta: 'Open more info' }, { width: 76, maxHeight: 0 });
  const { heading, cta } = layout.slots;
  assert.equal(heading.lineCount, 2);
  assert.equal(heading.height, 56);
  assert.equal(cta.lineCount, 3);
  assert.equal(cta.height, 76);
  assert.deepEqual(layout.findings.map(({ code, delta }) => [code, delta]), [['vertical-overflow', layout.height]]);
  assertStack(layout);
});

test('narrow cards reduce padding to reach a 44px touch target', () => {
  for (const surface of ['web', 'email']) {
    const exact = computeCardLayout({ cta: 'Go' }, { surface, width: 44 });
    assert.deepEqual([exact.slots.cta.x, exact.slots.cta.width, exact.slots.cta.height], [0, 44, 44]);
    assert.deepEqual(exact.findings, []);
    const tight = computeCardLayout({ cta: 'Go' }, { surface, width: 43.5 });
    assert.deepEqual(tight.findings.map(({ code, path, delta }) => [code, path, delta]),
      [['touch-width', 'cta', 0.5]]);
    assert.equal(tight.slots.cta.width, 43.5);
    assert.equal(tight.slots.cta.height, 44);
    assertStack(tight);
  }
});

test('overflow findings preserve the intrinsic stack', () => {
  const input = { heading: 'Unbreakable', body: '漢字', cta: 'A very long CTA' };
  const opts = { surface: 'email', width: 32 };
  const full = computeCardLayout(input, opts);
  const bounded = computeCardLayout(input, { ...opts, maxHeight: 40 });
  assert.deepEqual(bounded.slots, full.slots);
  assert.deepEqual(bounded.findings.map(({ code, path, delta }) => [code, path, delta]), [
    ['text-horizontal-overflow', 'heading', 100], ['touch-width', 'cta', 12],
    ['vertical-overflow', 'card', full.height - 40],
  ]);
  assertStack(bounded);
});

test('cover shifts on either axis to keep the safe area and focal point', () => {
  const across = computeCardLayout({ media: {
    width: 400, height: 200, aspectRatio: 1, focal: [0.4, 0.5], safeArea: [0.02, 0.1, 0.48, 0.8],
  } });
  const down = computeCardLayout({ media: {
    width: 200, height: 400, aspectRatio: 1, focal: [0.5, 0.65], safeArea: [0.1, 0.51, 0.8, 0.95],
  } });
  for (const layout of [across, down]) {
    assert.equal(layout.slots.media.fit, 'cover');
    assert.deepEqual(layout.findings, []);
  }
  const [left, , right] = across.slots.media.crop;
  assert.equal(left, 0.02);
  assert.ok(Math.abs(right - left - 0.5) < 1e-15);
  for (const point of /** @type {[number, number][]} */ ([[0.1, 0.51], [0.8, 0.95], [0.5, 0.65]])) {
    assert.ok(focalInsideCrop(point, down.slots.media.crop));
  }
});

test('cover keeps an edge safe area and falls back to contain', () => {
  const media = { width: 500, height: 150, aspectRatio: 1, safeArea: [0.75, 0.1, 0.99, 0.8] };
  const cover = computeCardLayout({ media });
  assert.equal(cover.slots.media.fit, 'cover');
  assert.ok(focalInsideCrop([0.99, 0.8], cover.slots.media.crop));
  assert.ok(focalInsideCrop([0.75, 0.1], cover.slots.media.crop));
  const contain = computeCardLayout({ media: { ...media, focal: [0.1, 0.5] } });
  assert.equal(contain.slots.media.fit, 'contain');
  assert.deepEqual(contain.slots.media.crop, [0, 0, 1, 1]);
  assert.equal(contain.slots.media.width, contain.slots.media.height);
  assert.deepEqual(contain.findings.map(({ code, path }) => [code, path]), [['media-safe-crop', 'media.safeArea']]);
  assert.deepEqual(computeCardLayout({ media: { ...media, fit: 'contain' } }).findings, []);
});

test('empty slots leave no gaps and title/action aliases work', () => {
  const model = computeCardLayout({ title: 'News', body: 'More', action: { label: 'Read' }, badge: '  ' });
  assert.deepEqual(model, computeCardLayout({ heading: 'News', body: 'More', cta: 'Read' }));
  assert.deepEqual(Object.keys(model.slots), ['heading', 'body', 'cta']);
  assert.deepEqual([model.slots.heading.y, model.slots.body.y, model.slots.cta.y], [16, 52, 80]);
  assert.equal(computeCardLayout({}, { maxHeight: 0 }).height, 0);
});

test('all output is detached, repeatable and frozen', () => {
  const input = structuredClone(sample);
  const layout = computeCardLayout(input, { maxHeight: 1 });
  assert.deepEqual(layout, computeCardLayout(input, { maxHeight: 1 }));
  for (const object of [layout, layout.slots, ...Object.values(layout.slots), layout.slots.body.textBox,
    layout.slots.cta.textBox, layout.slots.media.crop, layout.findings, ...layout.findings]) {
    assert.ok(Object.isFrozen(object));
  }
  input.media.focal[0] = 0;
  input.body = 'Changed';
  assert.notDeepEqual(layout, computeCardLayout(input, { maxHeight: 1 }));
  assert.deepEqual(layout, computeCardLayout(sample, { maxHeight: 1 }));
});

test('own accessors are rejected without invocation', () => {
  let reads = 0;
  const getter = () => { reads++; return 1; };
  const field = (object, key) => Object.defineProperty(object, key, { get: getter });
  for (const [input, options] of [
    [field({}, 'badge'), {}], [field({}, 'media'), {}], [field({}, 'title'), {}], [field({}, 'action'), {}],
    [{}, field({}, 'surface')], [{}, field({}, 'viewport')], [{}, field({}, 'width')], [{}, field({}, 'maxHeight')],
    [{ action: field({}, 'label') }, {}], [{ media: field({ height: 200 }, 'width') }, {}],
    [{ media: { ...sample.media, focal: field([0.5, 0.5], '1') } }, {}],
    [{ media: { ...sample.media, safeArea: field([0, 0, 1, 1], '3') } }, {}],
  ]) {
    assert.throws(() => computeCardLayout(input, options), { name: 'TypeError', message: /own data field/ });
  }
  assert.equal(reads, 0);
});

test('non-record values and custom prototypes are rejected before inherited fields can run', () => {
  let reads = 0;
  const inherited = Object.create({ get width() { reads++; return 320; }, get body() { reads++; return 'copy'; } });
  class Media { width = 200; height = 100; }
  class Focal extends Array {}
  for (const [input, options] of [
    [inherited, {}], [{}, inherited], [[], {}], [null, {}], [{}, null],
    [{ media: inherited }, {}], [{ media: new Media() }, {}], [{ cta: inherited }, {}],
    [{ media: { ...sample.media, focal: new Focal(0.5, 0.5) } }, {}],
  ]) {
    assert.throws(() => computeCardLayout(input, options), { name: 'TypeError', message: /plain object|tuple/ });
  }
  assert.throws(() => computeCardLayout({ body: Object('text') }), /text string/);
  assert.equal(reads, 0);
});

test('null prototypes work and Object.prototype fields are ignored', () => {
  const input = Object.assign(Object.create(null), { media: Object.assign(Object.create(null), sample.media),
    body: 'Read' });
  const opts = Object.assign(Object.create(null), { width: 320 });
  assert.deepEqual(computeCardLayout(input, opts), computeCardLayout({ ...input }, { ...opts }));
  const expected = computeCardLayout({ body: 'Read' });
  let reads = 0;
  let actual;
  const fields = ['heading', 'meta', 'width'];
  try {
    for (const field of fields) {
      Object.defineProperty(Object.prototype, field, { configurable: true, get() { reads++; return 'inherited'; } });
    }
    actual = computeCardLayout({ body: 'Read' });
  } finally {
    for (const field of fields) delete Object.prototype[field];
  }
  assert.equal(reads, 0);
  assert.deepEqual(actual, expected);
});

test('invalid sizes, coordinates and surface presets are rejected', () => {
  for (const options of [{ surface: 'print' }, { surface: 'tui', viewport: 'mobile' },
    { width: 0 }, { width: '320' }, { width: Infinity }, { maxHeight: -1 },
    { surface: 'tui', width: 8.5 }, { surface: 'tui', maxHeight: 2.5 }]) {
    assert.throws(() => computeCardLayout(sample, options), RangeError);
  }
  const sparse = Array(2);
  sparse[0] = 0.5;
  for (const media of [{ width: 100 }, { ...sample.media, focal: sparse }, { ...sample.media, focal: [-0.1, 1] },
    { ...sample.media, safeArea: [0.9, 0, 0.1, 1] }, { ...sample.media, fit: null },
    { ...sample.media, aspectRatio: 0 }]) {
    assert.throws(() => computeCardLayout({ media }), RangeError);
  }
});
