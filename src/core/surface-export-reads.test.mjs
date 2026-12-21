import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as surface from './surface-export.js';
import { DEPTH, STEPS } from './surface-export-read.js';
import { each, holds, keep, own, paneLabel, textReader } from './surface-export-parts.js';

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

/** The one Web finding a refused export carries. @param {unknown} input @param {unknown} [options] */
function refusal(input, options) {
  const bundle = buildSurfaceExport(input, options);
  assert.equal(bundle.ok, false);
  assert.equal(bundle.web.snapshot, null);
  assert.equal(bundle.web.findings.length, 1);
  return bundle.web.findings[0];
}
/** @param {string} path @param {string} message */
const data = (path, message) => ({ code: 'export-data', path, message });

/** A proxy over `target` that counts every trap it meets. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const calls = new Map();
  /** @param {string} name */
  const bump = (name) => calls.set(name, (calls.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    get: (t, k) => (bump('get'), Reflect.get(t, k)),
    has: (t, k) => (bump('has'), Reflect.has(t, k)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (bump(`describe:${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
  });
  return { proxy, calls };
}

test('the export is the same bundle it was, and a value shared by the section and options is read once', () => {
  assert.equal(clean.ok, true);
  const { proxy, calls } = counted(structuredClone(section().blocks[1]));
  const page = section();
  page.blocks[1] = proxy;
  const bundle = buildSurfaceExport(page, { ...settings(), extra: proxy, again: [proxy, proxy] });
  assert.deepEqual([calls.get('ownKeys'), calls.get('getPrototypeOf'), calls.get('describe:text')], [1, 1, 1]);
  assert.equal(calls.get('get'), undefined);
  assert.equal(calls.get('has'), undefined);
  assert.deepEqual([bundle.ok, bundle.email.html, bundle.tui.frame], [true, clean.email.html, clean.tui.frame]);
});

test('a getter never runs and a planted Object.prototype member never supplies an option', () => {
  let ran = 0;
  const page = Object.defineProperty(section(), 'id', { enumerable: true, get: () => (ran++, 'trail') });
  assert.deepEqual(refusal(page, settings()), data('section', 'expected enumerable data properties'));
  assert.equal(ran, 0);
  const planted = { emailTheme: { ink: 'planted' }, tui: 'planted', media: 'planted', pageUrl: 'javascript:x',
    doc: 'planted', focusId: 'nowhere' };
  Object.assign(Object.prototype, planted);
  /** @type {ReturnType<typeof buildSurfaceExport>[]} */ const got = [];
  try {
    const { emailTheme: _theme, ...bare } = settings();
    got.push(buildSurfaceExport(section(), { ...bare, emailTheme: settings().emailTheme }));
  } finally {
    for (const key of Object.keys(planted)) Reflect.deleteProperty(Object.prototype, key);
  }
  assert.deepEqual([got[0].ok, got[0].email.html, got[0].tui.frame], [true, clean.email.html, clean.tui.frame]);
});

test('symbol keys, holes, stray list keys, callables and non-finite numbers are refused at their paths', () => {
  assert.deepEqual(refusal({ ...section(), [Symbol('x')]: 1 }, settings()), data('section', 'expected string keys'));
  const holes = [1, , 3];
  assert.deepEqual(refusal(section(), { ...settings(), holes }), data('options.holes', 'expected a dense list'));
  const stray = new Proxy([1], { ownKeys: () => ['length', 'x'] });
  assert.deepEqual(refusal(section(), { ...settings(), stray }), data('options.stray', 'expected a dense list'));
  const lying = new Proxy([1], { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: { valueOf: () => 1 }, writable: true, enumerable: false, configurable: false }
    : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.equal(buildSurfaceExport(section(), { ...settings(), lying }).ok, false);
  assert.equal(refusal(section(), { ...settings(), n: NaN }).path, 'options.n');
  let touched = 0;
  const trap = new Proxy(() => {}, { get: () => touched++, ownKeys: () => (touched++, []),
    getPrototypeOf: () => (touched++, null), getOwnPropertyDescriptor: () => void touched++ });
  assert.deepEqual(refusal(section(), { ...settings(), fn: trap }), data('options.fn', 'expected acyclic JSON data'));
  assert.equal(touched, 0);
});

test('a list proxy that reports its keys backwards still copies in index order', () => {
  const page = section();
  const blocks = new Proxy(page.blocks, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const bundle = buildSurfaceExport({ ...page, blocks }, settings());
  assert.deepEqual([bundle.email.html, bundle.tui.frame], [clean.email.html, clean.tui.frame]);
});

test('a throwing trap is met once, and its throw becomes a fresh unreadable finding', () => {
  let traps = 0;
  const bad = new Proxy({}, { ownKeys() { traps++; throw new Error('trap'); } });
  const unreadable = { code: 'web-snapshot', path: 'section', message: 'cannot be read as JSON data' };
  assert.deepEqual(refusal(section(), { ...settings(), a: bad, b: bad }), unreadable);
  assert.equal(traps, 1);
  const holes = [1, , 3];
  assert.deepEqual(refusal(section(), { ...settings(), b: [holes, holes] }),
    data('options.b.0', 'expected a dense list'));
});

test('depth is checked before a value is returned, and a list length sits a level deeper', () => {
  /** @param {number} levels @param {unknown} leaf */
  const nest = (levels, leaf) => { let v = leaf; for (let i = 0; i < levels; i++) v = { v }; return v; };
  assert.equal(buildSurfaceExport(section(), { ...settings(), deep: nest(DEPTH - 2, 1) }).ok, true);
  assert.match(refusal(section(), { ...settings(), deep: nest(DEPTH, 1) }).message, /nested at most 512 deep/);
  assert.match(refusal(section(), { ...settings(), deep: nest(DEPTH - 1, []) }).message, /nested at most 512 deep/);
  const shared = nest(DEPTH - 2, []);
  assert.match(refusal(section(), { ...settings(), a: shared, deep: { v: shared } }).message, /nested at most/);
});

test('a shared subtree is charged its whole size each time, so a doubling alias stays within the step budget', () => {
  /** @type {unknown} */ let v = [];
  for (let i = 0; i < 40; i++) v = [v, v];
  const started = performance.now();
  assert.match(refusal(section(), { ...settings(), v }).message, new RegExp(`within ${STEPS} reads`));
  assert.ok(performance.now() - started < 5000);
  const wide = Array.from({ length: STEPS }, () => 0);
  assert.match(refusal(section(), { ...settings(), wide }).message, /within 250000 reads/);
});

test('built-ins this module calls, replaced after load, change no answer', () => {
  const saved = { padStart: String.prototype.padStart, hex: Number.prototype.toString, some: Array.prototype.some,
    map: Array.prototype.map, filter: Array.prototype.filter, includes: Array.prototype.includes,
    join: Array.prototype.join, exec: RegExp.prototype.exec, has: Set.prototype.has, get: Map.prototype.get };
  /** @type {unknown[]} */ const got = [];
  try {
    String.prototype.padStart = () => 'zz';
    Number.prototype.toString = () => 'q';
    const whole = buildSurfaceExport(section(), settings());
    got.push([whole.ok, whole.email.html, whole.tui.frame]);
    Object.assign(Array.prototype, { some: () => true, map: () => [], filter: () => [], includes: () => false,
      join: () => 'j' });
    RegExp.prototype.exec = () => null;
    Set.prototype.has = () => true;
    Map.prototype.get = () => undefined;
    const textOf = textReader();
    const pane = { block: { type: 'paragraph', text: 'Go' }, title: 'pane' };
    got.push(textOf({ blocks: [{ text: ['A', 1] }, { content: true }] }), paneLabel(pane, textOf), holds(['a'], 'a'),
      keep([1, 2, 3], (n) => n > 1), each([1], (n) => n + 1));
  } finally {
    Object.assign(Array.prototype, { some: saved.some, map: saved.map, filter: saved.filter,
      includes: saved.includes, join: saved.join });
    Object.assign(String.prototype, { padStart: saved.padStart });
    Object.assign(Number.prototype, { toString: saved.hex });
    Object.assign(RegExp.prototype, { exec: saved.exec });
    Object.assign(Set.prototype, { has: saved.has });
    Object.assign(Map.prototype, { get: saved.get });
  }
  assert.deepEqual(got, [[true, clean.email.html, clean.tui.frame], 'A1 true', 'Go', true, [2, 3], [2]]);
});

test('an optional field is read only as own data, never through a getter or Object.prototype', () => {
  let ran = 0;
  const block = Object.defineProperty({ type: 'paragraph' }, 'text', { get: () => (ran++, 'getter') });
  Object.assign(Object.prototype, { text: 'planted', blocks: ['planted'] });
  /** @type {unknown[]} */ let got = [];
  try {
    const textOf = textReader();
    got = [paneLabel({ block, title: 'pane' }, textOf), textOf({ content: 'own' }), own({}, 'text')];
  } finally {
    Reflect.deleteProperty(Object.prototype, 'text');
    Reflect.deleteProperty(Object.prototype, 'blocks');
  }
  assert.deepEqual(got, ['pane', 'own', undefined]);
  assert.equal(ran, 0);
});
