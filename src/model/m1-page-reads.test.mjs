import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createM1Page, validateM1Page } from './m1-page.js';

const codes = (section) => validateM1Page(section).map(({ code, path }) => [code, path]);
const OVERLAP = [['m1-overlap', 'layout.frames.wide.places.a1.area']];

/** A valid M1 page but for the action, which sits on the Hero in wide. */
function overlapping() {
  const section = createM1Page();
  section.layout.frames.wide.places.a1.area = [1, 2, 4, 12];
  return section;
}

/** Sets `owner[key]` to `value` for `run` alone, puts it back in `finally` (with Array.prototype's length, which an
 * index planted on it grows), and returns what `run` returned, so no assertion runs while the member is replaced. */
function patched(owner, key, value, run) {
  const saved = Object.getOwnPropertyDescriptor(owner, key), length = Array.prototype.length;
  Object.defineProperty(owner, key, { value, writable: true, configurable: true, enumerable: false });
  try {
    return run();
  } finally {
    if (saved) Object.defineProperty(owner, key, saved);
    else delete owner[key];
    Array.prototype.length = length;
  }
}

test('a pin, a focal point or a block planted on a prototype never stands in for the page\'s own', () => {
  const unpinned = createM1Page();
  delete unpinned.layout.frames.compact.pin;
  const pin = patched(Object.prototype, 'pin', { by: 'owner', reason: 'Planted' }, () => codes(unpinned));
  assert.deepEqual(pin, [['m1-unpinned-frame', 'layout.frames.compact.pin']]);

  const unfocused = createM1Page();
  delete unfocused.layout.frames.wide.places.img.focal;
  const focal = patched(Object.prototype, 'focal', [0.5, 0.5], () => codes(unfocused));
  assert.ok(focal.some(([code, path]) => code === 'm1-focal' && path === 'layout.frames.wide.places.img.focal'));

  const holed = createM1Page();
  const paragraph = holed.blocks[1];
  delete holed.blocks[1];
  const hole = patched(Array.prototype, 1, paragraph, () => codes(holed));
  assert.deepEqual(hole, [['block-id', 'blocks.1.id']]);
  assert.equal(Object.hasOwn(Array.prototype, 1), false);
  assert.equal(Array.prototype.length, 0);
});

test('a getter on a block is never run, and its words never pass the check', () => {
  let runs = 0;
  const section = createM1Page();
  Object.defineProperty(section.blocks[0], 'label', { get() { runs++; return 'Hero'; }, enumerable: true });
  assert.deepEqual(codes(section), [['m1-hero', 'blocks.0']]);
  assert.equal(runs, 0);
});

test('a revoked proxy or one whose traps throw is a finding, never a throw', () => {
  const thrower = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));
  const { proxy, revoke } = Proxy.revocable(createM1Page(), {});
  revoke();
  for (const section of [thrower, proxy]) {
    const found = validateM1Page(section);
    assert.ok(found.length > 0);
  }
  const block = createM1Page();
  block.blocks[2] = /** @type {import('./types.js').Block} */ (thrower);
  assert.deepEqual(codes(block), [['block-id', 'blocks.2.id']]);
  const frames = createM1Page();
  frames.layout.frames = /** @type {Record<string, import('./types.js').Frame>} */ (/** @type {unknown} */ (proxy));
  assert.ok(validateM1Page(frames).length > 0);
});

test('a list is read to its exact own length: a hole or an unreadable item is a finding, never left out', () => {
  const trailing = createM1Page();
  trailing.blocks.length = 5;
  assert.deepEqual(codes(trailing), [['block-id', 'blocks.4.id']]);

  const { proxy, revoke } = Proxy.revocable({ type: 'paragraph', id: 'p2', text: 'More' }, {});
  revoke();
  const unreadable = createM1Page();
  unreadable.blocks.push(/** @type {import('./types.js').Block} */ (proxy));
  assert.deepEqual(codes(unreadable), [['block-id', 'blocks.4.id']]);

  const area = createM1Page();
  /** @type {number[]} */ (area.layout.frames.wide.places.a1.area).length = 5;
  assert.deepEqual(codes(area), [['section', 'layout.frames.wide.places.a1.area.4']]);
});

test('a proxied section is read once per key, by descriptor, so it cannot answer two ways', () => {
  /** @type {Record<string, number>} */ const reads = {};
  let gets = 0;
  const section = new Proxy(createM1Page(), {
    get: (target, key) => { gets++; return Reflect.get(target, key); },
    getOwnPropertyDescriptor: (target, key) => {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(validateM1Page(section), []);
  assert.equal(gets, 0);
  assert.deepEqual(reads, { type: 1, id: 1, blocks: 1, layout: 1 });
});

test('a list whose length lies through its get trap is read by its own items', () => {
  const section = createM1Page();
  section.blocks = new Proxy(section.blocks, {
    get: (target, key) => (key === 'length' ? 0 : Reflect.get(target, key)),
  });
  assert.deepEqual(validateM1Page(section), []);
  assert.deepEqual(codes(overlapping()), OVERLAP);
});

test('a replaced Array, Object, String or Math member never decides the findings', () => {
  const members = [
    [Array.prototype, 'findIndex', () => -1],
    [Array.prototype, 'entries', () => [][Symbol.iterator]()],
    [Array.prototype, Symbol.iterator, function* nothing() {}],
    [Array.prototype, 'slice', () => []],
    [Array.prototype, 'push', () => 0],
    [Array.prototype, 'some', () => true],
    [Object, 'entries', () => []],
    [Object, 'hasOwn', () => false],
    [String.prototype, 'trim', () => ''],
    [Math, 'max', () => 99],
  ];
  for (const [owner, key, value] of members) {
    const got = patched(owner, key, value, () => [codes(createM1Page()), codes(overlapping())]);
    assert.deepEqual(got, [[], OVERLAP], `with ${String(key)} replaced`);
  }
});

test('the findings are plain own data, and nothing leaks onto a prototype', () => {
  const found = validateM1Page(overlapping());
  assert.equal(Array.isArray(found), true);
  assert.deepEqual(Object.keys(found[0]), ['code', 'path', 'message']);
  for (const key of ['pin', 'focal', 'label', 1]) {
    assert.equal(Object.hasOwn(key === 1 ? Array.prototype : Object.prototype, key), false);
  }
});
