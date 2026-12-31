// A section, a viewport and packed frames are read as own data once per call: no prototype supplies a key, no
// accessor runs, a get trap never supplies a list length, a hostile or revoked proxy is refused as data with this
// module's own error, and no page-replaceable member this module calls runs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';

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

test('a hole in the block list is no block, whatever Array.prototype holds', () => {
  const page = createM1Page();
  const blocks = page.blocks.slice();
  delete blocks[1];
  const got = planted(Array.prototype, 1, { id: 'ghost', type: 'paragraph', text: 'x' },
    () => packBreakpoints({ ...page, blocks }));
  assert.ok(got instanceof TypeError);
  assert.match(got.message, /unique, nonempty ids/);
});
import { evaluateKinship, packBreakpoint, packBreakpoints } from './breakpoint-pack.js';

test('a block called length keeps its place', () => {
  const page = createM1Page();
  const renamed = JSON.parse(JSON.stringify(page).replaceAll('"p1"', '"length"'));
  const want = JSON.parse(JSON.stringify(packBreakpoints(page)).replaceAll('"p1"', '"length"'));
  assert.deepEqual(packBreakpoints(renamed), want);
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
