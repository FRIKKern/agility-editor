import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as surface from './surface-export.js';
import { DEPTH, STEPS, exportReader } from './surface-export-read.js';
import { textReader } from './surface-export-parts.js';

// Caller data of any shape, as a host may pass it.
const buildSurfaceExport = /** @type {(input: unknown, options?: unknown) =>
  ReturnType<typeof surface.buildSurfaceExport>} */ (surface.buildSurfaceExport);

const section = () => ({
  id: 'trail', type: 'section',
  blocks: [
    { id: 'start', type: 'heading', level: 1, heading: 'Trail guide', binding: { field: 'trail.title' } },
    { id: 'intro', type: 'paragraph', text: 'Cross at the bridge.' },
    { id: 'map', type: 'figure', child: { src: '/trail.png', alt: 'Route beside the creek' }, caption: 'Creek map' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' }, relations: [{ rel: 'lead', block: 'start' }],
    frames: {
      wide: { cols: 4, ref: true, places: {
        start: { area: [1, 1, 2, 5] }, intro: { area: [2, 1, 3, 5] }, map: { area: [3, 1, 7, 5] },
      } },
      compact: { cols: 2 },
    },
  },
});
const settings = () => ({
  doc: { trail: { title: 'Walk on' } },
  schema: { type: 'page', fields: [{ name: 'trail.title', type: 'string', title: 'Trail name' }] },
  emailTheme: { ink: [240, 240, 240], paper: [16, 16, 16] },
});
const clean = buildSurfaceExport(section(), settings());
/** @param {ReturnType<typeof buildSurfaceExport>} bundle */
const shape = (bundle) => [bundle.ok, bundle.email.html, bundle.tui.frame];

test('no list is read past its length: a planted index-0 accessor is never met from this module', () => {
  /** @type {string[]} */ const readers = [];
  // A setter keeps writes working, so the other modules' list writes still land. Each read is kept by the frame that
  // made it: place.js still meets it through Array.from (a delegated module), and this module never does.
  const accessor = { configurable: true, get() { readers.push(String(new Error().stack).split('\n')[2]); },
    /** @param {unknown} value @this {object} */
    set(value) { Object.defineProperty(this, 0, { value, writable: true, enumerable: true, configurable: true }); } };
  /** @type {unknown[]} */ const got = [];
  for (const target of [Array.prototype, Object.prototype]) {
    try {
      Object.defineProperty(target, 0, accessor);
      got.push(shape(buildSurfaceExport(section(), settings())));
    } finally {
      Reflect.deleteProperty(target, 0);
    }
  }
  assert.deepEqual(got, [shape(clean), shape(clean)]);
  assert.equal(clean.ok, true);
  assert.deepEqual(readers.filter((stack) => /surface-export[\w-]*\.js/.test(stack)), []);
});

test('an explicit null is refused as main refuses it, never filled with a default', () => {
  const doc = buildSurfaceExport(section(), { ...settings(), doc: null });
  assert.equal(doc.ok, false);
  assert.equal(doc.tui.findings[0].code, 'tui-schema');
  const tui = buildSurfaceExport(section(), { ...settings(), tui: null });
  assert.deepEqual([tui.ok, tui.tui.frame, tui.tui.findings[0].code], [false, null, 'tui-options']);
  const media = buildSurfaceExport(section(), { ...settings(), tui: { media: null } });
  assert.deepEqual([media.ok, media.tui.frame, media.tui.findings[0]],
    [false, null, { code: 'tui-media', path: 'tui.media', message: 'Media must be keyed by block ID' }]);
  assert.equal(buildSurfaceExport(section(), { ...settings(), tui: {} }).ok, true);
});

test('the label walk pays before each read and stops at the step and depth budgets', () => {
  let reads = 0;
  const items = new Proxy(Array.from({ length: STEPS + 10 }, () => 'a'), {
    get: (t, k) => (k !== 'length' && reads++, Reflect.get(t, k)),
  });
  const text = textReader()(items);
  assert.equal(reads, STEPS - 1);
  assert.equal(text.length, STEPS - 1);
  let deepReads = 0;
  const counted = { get: (/** @type {string[]} */ t, /** @type {PropertyKey} */ k) =>
    (k !== 'length' && deepReads++, Reflect.get(t, k)) };
  /** @type {unknown} */ let v = new Proxy(['deep'], counted);
  for (let i = 0; i < DEPTH; i++) v = [v];
  assert.equal(textReader()(v), '');
  assert.equal(deepReads, 0);
  let near = /** @type {unknown} */ ('near');
  for (let i = 0; i < DEPTH; i++) near = [near];
  assert.equal(textReader()(near), 'near');
});

test('this module calls no live Boolean: a figure flag is a plain negation', () => {
  // web-snapshot.js still calls the live Boolean (a delegated module), so a whole export can't pin this one.
  for (const name of ['surface-export.js', 'surface-export-parts.js', 'surface-export-read.js']) {
    const source = readFileSync(new URL(name, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bBoolean\s*\(/, name);
  }
});

test('a parent whose child failed is kept as failed with the child reason, never as a cycle', () => {
  /** @type {string[]} */ const said = [];
  const reader = exportReader((path, message) => { said.push(`${path}: ${message}`); throw new RangeError(message); });
  let traps = 0;
  const bad = new Proxy({}, { ownKeys() { traps++; throw new Error('trap'); } });
  const parent = { a: { b: bad } };
  for (let i = 0; i < 2; i++) {
    assert.throws(() => reader.copy(parent, 'v'), (/** @type {unknown} */ error) =>
      Object.getPrototypeOf(error) === TypeError.prototype &&
      /** @type {TypeError} */ (error).message === 'cannot be read as JSON data');
  }
  assert.equal(traps, 1);
  const holes = { list: [1, , 3] };
  for (let i = 0; i < 2; i++) assert.throws(() => reader.copy({ x: holes }, `w${i}`), RangeError);
  assert.deepEqual(said, ['w0.x.list: expected a dense list', 'w1.x: expected a dense list']);
});
