// A section, a viewport and packed frames are read as own data once per call: no prototype supplies a key, no
// accessor runs, a get trap never supplies a list length, a hostile or revoked proxy is refused as data with this
// module's own error, and no page-replaceable member this module calls runs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { evaluateKinship, packBreakpoint, packBreakpoints } from './breakpoint-pack.js';

const MAIL = Object.freeze({ surface: 'mail', width: 600 });

/** Runs `run` with `key` set on `target` and puts the old member back whatever happens. An index planted on
 * Array.prototype grows its length, so that is put back too. Returns what `run` returned, or the error it threw.
 * @param {object} target @param {PropertyKey} key @param {unknown} value @param {() => unknown} run */
function planted(target, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(target, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(target, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    return run();
  } catch (error) {
    return error;
  } finally {
    delete target[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(target, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** @param {ReturnType<typeof packBreakpoints>['frames']} frames */
const ids = (frames) => frames.map((f) => f.boxes.map((b) => b.id));

test('Object.prototype supplies no focal point, layer, insets, height or frame', () => {
  const clean = packBreakpoints(createM1Page());
  const one = packBreakpoint(createM1Page(), MAIL);
  const got = [
    planted(Object.prototype, 'focal', [0.1, 0.9], () => packBreakpoints(createM1Page())),
    planted(Object.prototype, 'z', 7, () => packBreakpoints(createM1Page())),
    planted(Object.prototype, 'insets', { left: 50 }, () => packBreakpoint(createM1Page(), MAIL)),
    planted(Object.prototype, 'compact', { cols: 8, places: {} }, () => packBreakpoints(createM1Page())),
  ];
  const tall = planted(Object.prototype, 'height', 100, () => [packBreakpoints(createM1Page()),
    packBreakpoint(createM1Page(), MAIL)]);
  assert.deepEqual(got, [clean, clean, one, clean]);
  assert.deepEqual(tall, [clean, one]);
});

test('a hole in the block list is no block, whatever Array.prototype holds', () => {
  const page = createM1Page();
  const blocks = page.blocks.slice();
  delete blocks[1];
  const got = planted(Array.prototype, 1, { id: 'ghost', type: 'paragraph', text: 'x' },
    () => packBreakpoints({ ...page, blocks }));
  assert.ok(got instanceof TypeError);
  assert.match(got.message, /unique, nonempty ids/);
});

test('an accessor runs never and is no data', () => {
  let runs = 0;
  const page = createM1Page();
  Object.defineProperty(page.blocks[1], 'text', { enumerable: true, get() { runs += 1; return 'x'.repeat(400); } });
  const got = ids(packBreakpoints(page).frames);
  assert.deepEqual(got[0], ['h1', 'p1', 'img', 'a1']);
  const plain = createM1Page();
  delete plain.blocks[1].text;
  assert.deepEqual(packBreakpoints(page), packBreakpoints(plain));
  const lazy = { ...createM1Page() };
  Object.defineProperty(lazy, 'blocks', { enumerable: true, get() { runs += 1; return page.blocks; } });
  assert.throws(() => packBreakpoints(lazy), /expected section blocks/);
  assert.equal(runs, 0);
});

test('a get trap never supplies a list length or an id, and each key is asked once per call', () => {
  const page = createM1Page();
  const lying = new Proxy(page.blocks, { get: (t, k) => (k === 'length' ? 0 : Reflect.get(t, k)) });
  assert.deepEqual(ids(packBreakpoints({ ...page, blocks: lying }).frames)[0], ['h1', 'p1', 'img', 'a1']);
  /** @type {Map<PropertyKey, number>} */ const asked = new Map();
  const count = (/** @type {PropertyKey} */ k) => asked.set(k, (asked.get(k) ?? 0) + 1);
  const block = new Proxy(page.blocks[1], {
    get: (t, k) => (count(k), Reflect.get(t, k)),
    getOwnPropertyDescriptor: (t, k) => (count(k), Reflect.getOwnPropertyDescriptor(t, k)),
  });
  const blocks = page.blocks.slice();
  blocks[1] = block;
  packBreakpoints({ ...page, blocks });
  assert.ok(asked.size > 0);
  for (const [key, n] of asked) assert.equal(n, 1, String(key));
});

test('a block called length keeps its place', () => {
  const page = createM1Page();
  const renamed = JSON.parse(JSON.stringify(page).replaceAll('"p1"', '"length"'));
  const want = JSON.parse(JSON.stringify(packBreakpoints(page)).replaceAll('"p1"', '"length"'));
  assert.deepEqual(packBreakpoints(renamed), want);
});

test('a list length no array can hold is ignored, never thrown', () => {
  const page = createM1Page();
  for (const length of [-1, 2 ** 32, 1.5]) {
    const blocks = new Proxy(page.blocks.slice(), { getOwnPropertyDescriptor: (t, k) => (k === 'length'
      ? { value: length, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, k)) });
    assert.deepEqual(packBreakpoints({ ...page, blocks }), packBreakpoints(page), String(length));
  }
});

test('a hostile or revoked proxy is refused with this module\'s own error, never the trap\'s', () => {
  for (const bad of [throwing({}), revoked(), { ...createM1Page(), blocks: throwing([]) }]) {
    assert.throws(() => packBreakpoints(/** @type {never} */ (bad)), (error) =>
      error instanceof TypeError && /expected section blocks/.test(error.message));
  }
  for (const bad of [throwing({}), revoked()]) {
    assert.throws(() => packBreakpoint(createM1Page(), /** @type {never} */ (bad)), (error) =>
      error instanceof RangeError && /Tier-1 viewport/.test(error.message));
  }
  const missing = evaluateKinship(/** @type {never} */ (throwing([])));
  assert.deepEqual(missing.map(({ ok, issues }) => [ok, issues.map(({ code }) => code)]), [
    [false, ['missing-viewport', 'missing-viewport']], [false, ['missing-viewport', 'missing-viewport']],
    [false, ['missing-viewport', 'missing-viewport', 'missing-viewport']],
  ]);
});

test('packed frames given back are read as own data: an accessor box or a lying list is no data', () => {
  const { frames, kinship } = packBreakpoints(createM1Page());
  let runs = 0;
  const copy = structuredClone(frames);
  Object.defineProperty(copy[0].boxes[1], 'width', { enumerable: true, get() { runs += 1; return 1; } });
  const lying = new Proxy(copy, { get: (t, k) => (k === 'length' ? 0 : Reflect.get(t, k)) });
  const got = evaluateKinship(lying);
  assert.equal(runs, 0);
  const codes = got.flatMap(({ issues }) => issues.map(({ code }) => code));
  assert.ok(!codes.includes('missing-viewport'), codes.join());
  assert.deepEqual(evaluateKinship(structuredClone(frames)), kinship);
  const odd = structuredClone(frames);
  Reflect.set(odd[0].boxes[1], 'x', [5]);
  Reflect.set(odd[0].bounds, 'height', { n: 1 });
  Reflect.set(odd[5], 'cols', {});
  Reflect.set(odd[1].viewport, 'id', {});
  const marked = evaluateKinship(odd);
  assert.equal(marked.length, 3, 'a list or record in a number field is no number, and nothing throws');
});

test('no page-replaceable member this module calls runs', () => {
  const page = createM1Page();
  const all = packBreakpoints(page), one = packBreakpoint(page, { ...MAIL, insets: { left: 4 } });
  const kin = evaluateKinship(all.frames);
  const members = /** @type {[object, PropertyKey][]} */ ([
    ...['find', 'some', 'includes', 'flatMap', 'entries', 'push', 'sort', 'values'].map((k) => [Array.prototype, k]),
    ...['get', 'set', 'has', 'values', 'keys'].map((k) => [Map.prototype, k]),
    [Object, 'values'], [String.prototype, 'trim'], [Math, 'min'], [Math, 'round'], [Math, 'abs'],
  ]);
  for (const [target, key] of members) {
    const got = planted(target, key, () => { throw new Error(`live ${String(key)}`); },
      () => [packBreakpoints(page), packBreakpoint(page, { ...MAIL, insets: { left: 4 } }),
        evaluateKinship(all.frames)]);
    assert.deepEqual(got, [all, one, kin], String(key));
  }
  // A callable stand-in, since place.js still calls the live Number(); only its MAX_SAFE_INTEGER differs.
  const real = Number;
  const number = Object.setPrototypeOf((/** @type {unknown} */ value) => real(value), real);
  Object.defineProperty(number, 'MAX_SAFE_INTEGER', { value: -1 });
  const got = planted(globalThis, 'Number', number, () => [packBreakpoints(page),
    packBreakpoint(page, { ...MAIL, insets: { left: 4 } }), evaluateKinship(all.frames)]);
  assert.deepEqual(got, [all, one, kin], 'Number');
});

/** A list as long as an array can be, holding nothing. */
const sparse = () => Object.assign([], { length: 0xffffffff });

test('a nest past MAX_DEPTH stops the call as no data, never the stack', () => {
  let deep = {};
  for (let i = 0; i < 100000; i++) deep = { next: deep };
  let near = {};
  for (let i = 0; i < 20; i++) near = { next: near };
  const page = createM1Page(), blocks = page.blocks.slice();
  blocks[0] = { ...blocks[0], extra: deep };
  assert.throws(() => packBreakpoints({ ...page, blocks }), (e) => e instanceof TypeError && /blocks/.test(e.message));
  assert.throws(() => packBreakpoint(page, { ...MAIL, insets: deep }), /expected a Tier-1 viewport/);
  assert.deepEqual(packBreakpoint(page, /** @type {never} */ ({ ...MAIL, extra: near })), packBreakpoint(page, MAIL));
  const frames = structuredClone(packBreakpoints(page).frames);
  Reflect.set(frames[0].boxes[0], 'extra', deep);
  assert.deepEqual(evaluateKinship(frames), evaluateKinship([]));
});

test('a sparse list of 2^32 - 1 or a long kin list stops the call fast, never walks its length', () => {
  const started = performance.now(), page = createM1Page(), blocks = page.blocks.slice();
  blocks.length = 0xffffffff;
  const focal = structuredClone(page);
  Reflect.set(focal.layout.frames.wide.places.img, 'focal', sparse());
  for (const bad of [{ ...page, blocks }, focal]) {
    assert.throws(() => packBreakpoints(bad), /expected section blocks/);
    assert.throws(() => packBreakpoint(bad, MAIL), /expected section blocks/);
  }
  const { frames } = packBreakpoints(page), all = structuredClone(frames), boxes = structuredClone(frames);
  all.length = 0xffffffff;
  boxes[3].boxes = sparse();
  const filler = Array(1500).fill({}), many = structuredClone(frames);
  for (const frame of many) frame.boxes = filler;
  for (const bad of [sparse(), all, boxes, many]) assert.deepEqual(evaluateKinship(bad), evaluateKinship([]));
  assert.ok(performance.now() - started < 5000, 'finishes fast');
});

test('a setter or read-only focal or z on Object.prototype never runs or throws', () => {
  const page = createM1Page();
  page.layout.frames.wide.places.img.z = 2;
  const all = packBreakpoints(page), one = packBreakpoint(page, MAIL), kin = evaluateKinship(all.frames);
  assert.ok(all.frames.some((f) => f.boxes.some((b) => b.z === 2 && Object.hasOwn(b, 'focal'))));
  let runs = 0;
  const fields = [{ get() { runs += 1; }, set() { runs += 1; } }, { value: 'held', writable: false }];
  for (const key of ['focal', 'z']) {
    for (const field of fields) {
      Object.defineProperty(Object.prototype, key, { ...field, configurable: true });
      try {
        assert.deepEqual([packBreakpoints(page), packBreakpoint(page, MAIL), evaluateKinship(all.frames)],
          [all, one, kin], key);
      } finally {
        delete Object.prototype[/** @type {keyof object} */ (key)];
      }
    }
  }
  assert.equal(runs, 0);
});
