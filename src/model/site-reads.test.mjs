// A site, its pages and its global sections are read once, as own data, through built-ins taken at load: no key
// planted on a prototype, no getter, lying length or proxy trap, and no replaced built-in changes a finding or a page
// part, or makes readSite, pageGlobals or composePage throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composePage, pageGlobals, readSite } from './site.js';

/** @typedef {import('./site.js').Site} Site */
/** @typedef {import('./site.js').SitePage} SitePage */
/** @typedef {Record<PropertyKey, unknown>} Loose */

const section = (/** @type {string} */ id) => ({
  type: 'section', id, blocks: [{ type: 'heading', id: 'heading' }],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { heading: { area: [1, 1, 2, 5] } } } }, relations: [],
  },
});
/** @returns {Site} */
const site = () => /** @type {Site} */ (/** @type {unknown} */ ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top'), footer: section('bottom') },
  pages: [{ id: 'home', path: '/', title: 'Home', lastmod: '2026-12-16', sections: [section('main')] }],
  redirects: [],
}));
const asSite = (/** @type {unknown} */ value) => /** @type {Site} */ (value);
const asPage = (/** @type {unknown} */ value) => /** @type {SitePage} */ (value);
const slotsOf = (/** @type {{ slot: string }[]} */ parts) => parts.map(({ slot }) => slot);

/** Runs `body` with each own property of `target` in `keys` set to its descriptor, then puts every one back as it
 * was, `length` included, whether `body` throws or not. @param {object} target
 * @param {[PropertyKey, PropertyDescriptor][]} entries @param {() => void} body */
function planted(target, entries, body) {
  const keys = [...entries.map(([key]) => key), 'length'];
  const before = keys.map((key) => Object.getOwnPropertyDescriptor(target, key));
  try {
    for (const [key, entry] of entries) Object.defineProperty(target, key, { configurable: true, ...entry });
    body();
  } finally {
    for (let i = keys.length - 1; i >= 0; i--) {
      const entry = before[i];
      if (entry) Object.defineProperty(target, keys[i], entry);
      else delete /** @type {Loose} */ (target)[keys[i]];
    }
  }
}

test('Object.prototype and Array.prototype supply no field, page, section or global slot', () => {
  const expected = readSite(site());
  assert.deepEqual(expected.findings, []);
  /** @type {[PropertyKey, PropertyDescriptor][]} */
  const fields = [['lastmod', { value: 'yesterday' }], ['draft', { value: 'no' }], ['noindex', { value: 1 }],
    ['globals', { value: 'header' }], ['sections', { value: 'none' }], ['redirects', { value: 7 }]];
  planted(Object.prototype, fields, () => {
    planted(Array.prototype, [[0, { value: { id: 'planted' } }], [1, { value: 'footer' }]], () => {
      const read = readSite(site());
      assert.deepEqual(read.findings, []);
      assert.deepEqual(read.site, expected.site);
      const parts = composePage(site(), site().pages[0]);
      assert.deepEqual(slotsOf(parts), ['header', 'main', 'footer']);
      const bare = asPage({ id: 'bare', path: '/b', title: 'B' });
      assert.deepEqual(pageGlobals(asSite({ globalSections: {} }), bare), []);
      assert.deepEqual(slotsOf(composePage(asSite({}), bare)), []);
    });
  });
  assert.equal(Object.hasOwn(Object.prototype, 'lastmod'), false);
  assert.equal(Object.hasOwn(Array.prototype, 0), false);
  assert.equal(Array.prototype.length, 0);
});

test('a setter planted on Object.prototype for path never runs, and the finding keeps its own path', () => {
  let ran = 0;
  planted(Object.prototype, [['path', { get: () => 'planted', set: () => { ran++; } }]], () => {
    const value = { ...site(), pages: [{ id: 'home', path: '/', title: 'Home', sections: [() => 1] }] };
    const { findings } = readSite(value);
    assert.deepEqual(findings.map((f) => [f.code, Object.getOwnPropertyDescriptor(f, 'path')?.value]),
      [['site-data', 'pages.0.sections.0']]);
  });
  assert.equal(ran, 0);
});

test('replaced built-ins change no finding and no page part', () => {
  /** @type {[unknown, string[]][]} */
  const owners = [
    [Array.prototype, ['push', 'includes', 'entries', 'filter', 'map', 'some', 'slice', 'sort']],
    [String.prototype, ['trim', 'slice']],
    [Map.prototype, ['has', 'set', 'get', 'keys']], [Set.prototype, ['has', 'add']],
    [WeakSet.prototype, ['add', 'delete']],
    [Date.prototype, ['getUTCMonth', 'getUTCDate', 'setUTCFullYear']], [Object, ['keys', 'hasOwn']],
  ];
  /** @type {[Loose, string, unknown][]} */ const saved = [];
  for (const [owner, names] of owners) {
    const loose = /** @type {Loose} */ (owner);
    for (const name of names) saved.push([loose, name, loose[name]]);
  }
  const iterator = Array.prototype[Symbol.iterator];
  // No sections, so only site.js and the readers it owns run: place.js validates sections on its own terms.
  const lean = { ...site(), globalSections: undefined, pages: [{ id: 'home', path: '/', title: 'Home',
    lastmod: '2026-12-16T09:30:00Z', globals: [], sections: [] }, { id: 'news', path: '/news', title: 'News' }] };
  delete lean.globalSections;
  const bad = { ...lean, pages: [{ id: 'home', path: '/', title: 'Home', lastmod: '2026-02-30', noindex: 'x' },
    { id: 'home', path: '/', title: ' ', globals: ['header'], sections: 'none' }], globalSections: { side: 1 } };
  const want = readSite(bad).findings;
  assert.deepEqual(want.map(({ code }) => code), ['global-slot', 'noindex', 'lastmod', 'duplicate-page-id',
    'duplicate-path', 'page-title', 'global-ref', 'sections']);
  // Compared once everything is back: node:assert itself may iterate arrays.
  let got, parts;
  try {
    for (const [owner, name] of saved) owner[name] = () => { throw new Error(`replaced ${name}`); };
    Array.prototype[Symbol.iterator] = () => { throw new Error('replaced iterator'); };
    got = [readSite(lean).findings, readSite(bad).findings];
    parts = composePage(site(), site().pages[0]);
  } finally {
    Array.prototype[Symbol.iterator] = iterator;
    for (const [owner, name, original] of saved) owner[name] = original;
  }
  assert.deepEqual(got, [[], want]);
  assert.deepEqual(slotsOf(parts), ['header', 'main', 'footer']);
});

test('a getter on globals, sections or globalSections never runs, and reads as absent', () => {
  let runs = 0;
  const getter = (/** @type {unknown} */ value) => ({ enumerable: true, get: () => { runs++; return value; } });
  const value = site();
  const page = Object.defineProperties({ id: 'p', path: '/p', title: 'P' },
    { globals: getter(['footer']), sections: getter([section('main')]) });
  assert.deepEqual(pageGlobals(value, page), ['header', 'footer']);
  assert.deepEqual(slotsOf(composePage(value, page)), ['header', 'footer']);
  const hidden = Object.defineProperty({}, 'globalSections', getter({ header: section('top') }));
  assert.deepEqual(slotsOf(composePage(asSite(hidden), value.pages[0])), ['main']);
  assert.equal(runs, 0);
});

test('a list that lies about its length is read by its own length, once', () => {
  let gets = 0;
  const globals = new Proxy(['footer'], {
    get: (target, key) => { gets++; return key === 'length' ? 0 : Reflect.get(target, key); },
  });
  assert.deepEqual(pageGlobals(site(), asPage({ globals })), ['footer']);
  assert.deepEqual(slotsOf(composePage(site(), asPage({ globals }))), ['footer']);
  assert.equal(gets, 0);
});

test('a revoked or throwing proxy is read as nothing, never a throw', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));
  for (const hostile of [revoked, throwing]) {
    assert.deepEqual(pageGlobals(asSite(hostile), asPage(hostile)), []);
    assert.deepEqual(composePage(asSite(hostile), asPage(hostile)), []);
    assert.deepEqual(slotsOf(composePage(asSite({ globalSections: hostile }), asPage({ sections: hostile }))), []);
    assert.deepEqual(slotsOf(composePage(site(), asPage({ globals: hostile }))), ['header', 'footer']);
    assert.equal(readSite(hostile).findings[0].code, 'site-data');
  }
});

test('null-prototype values where text or a slot belongs are findings, never a coercion throw', () => {
  const blank = () => Object.create(null);
  const value = { ...site(), id: blank(), globalSections: { header: section('top') },
    pages: [{ id: blank(), path: '/', title: blank(), lastmod: blank(), globals: [blank(), 'header'] }] };
  assert.deepEqual(readSite(value).findings.map(({ code, path }) => [code, path]), [
    ['site-id', 'id'], ['page-id', 'pages.0.id'], ['page-title', 'pages.0.title'],
    ['lastmod', 'pages.0.lastmod'], ['global-ref', 'pages.0.globals.0']]);
  assert.deepEqual(pageGlobals(site(), asPage({ globals: [blank(), 'footer'] })), ['footer']);
});

test('each global section is read by one descriptor, so a trap cannot answer it twice', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const all = new Proxy({ header: section('top'), footer: section('bottom') }, {
    getOwnPropertyDescriptor(target, key) {
      const name = String(key);
      reads[name] = (reads[name] ?? 0) + 1;
      if (reads[name] > 1) throw new Error('second read');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const parts = composePage(asSite({ globalSections: all }), asPage({}));
  assert.deepEqual(parts.map(({ slot, section: { id } }) => [slot, id]), [['header', 'top'], ['footer', 'bottom']]);
  assert.deepEqual(reads, { header: 1, footer: 1 });
});

test('globals is read once per call, so one entry cannot name both slots', () => {
  let reads = 0;
  const globals = new Proxy(['header'], {
    getOwnPropertyDescriptor(target, key) {
      const found = Reflect.getOwnPropertyDescriptor(target, key);
      if (key !== '0' || !found) return found;
      reads++;
      return { ...found, value: reads === 1 ? 'header' : 'footer' };
    },
  });
  assert.deepEqual(pageGlobals(site(), asPage({ globals })), ['header']);
  assert.equal(reads, 1);
  reads = 0;
  assert.deepEqual(slotsOf(composePage(site(), asPage({ globals }))), ['header']);
  assert.equal(reads, 1);
});

test('a list whose get trap hides trailing holes behind a short length is no dense list', () => {
  const pages = [{ id: 'home', path: '/', title: 'Home' }];
  pages.length = 3;
  const hidden = new Proxy(pages, { get: (target, key) => (key === 'length' ? 1 : Reflect.get(target, key)) });
  assert.deepEqual(readSite({ ...site(), pages: hidden }), { site: null, findings: [
    { code: 'site-data', path: 'pages', message: 'a site is JSON data: expected a dense list' }] });
});

test('a getter or a throwing trap inside sections gives no main part, never one without a section', () => {
  let runs = 0;
  const sections = [section('main')];
  Object.defineProperty(sections, 0, { enumerable: true, get: () => { runs++; return section('other'); } });
  assert.deepEqual(slotsOf(composePage(site(), asPage({ sections }))), ['header', 'footer']);
  const late = new Proxy([section('a'), section('b')], {
    getOwnPropertyDescriptor: (target, key) => {
      if (key === '1') throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const parts = composePage(site(), asPage({ sections: late }));
  assert.deepEqual(slotsOf(parts), ['header', 'footer']);
  assert.ok(parts.every((part) => part.section !== undefined));
  assert.equal(runs, 0);
});

test('a site-data path is cut by the saved slice, whatever String.prototype.slice is', () => {
  const sliceOf = String.prototype.slice;
  const value = { ...site(), pages: [{ id: 'home', path: '/', title: 'Home', sections: [() => 1] }] };
  try {
    String.prototype.slice = () => { throw new Error('replaced slice'); };
    const { findings } = readSite(value);
    assert.deepEqual(findings.map(({ code, path }) => [code, path]), [['site-data', 'pages.0.sections.0']]);
  } finally {
    String.prototype.slice = sliceOf;
  }
});
