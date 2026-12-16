// A site is read once, as JSON data (readSite): getters never run and proxies never throw out of validation or the
// sitemap. src/core/site-route.test.mjs checks the same for routing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSite, validateSite } from './site.js';
import { buildSitemap } from './sitemap.js';

/** @returns {any} */
const section = (id) => ({
  type: 'section', id, blocks: [{ type: 'heading', id: 'heading' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { heading: { area: [1, 1, 2, 5] } } } }, relations: [] },
});
/** @returns {any} */
const valid = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top') },
  pages: [{ id: 'home', path: '/', title: 'Home', sections: [section('home')] }],
  redirects: [{ from: '/old', to: '/', status: 301 }],
});
const boom = (object, key) => Object.defineProperty(object, key, {
  enumerable: true, get() { throw new Error(`read ${key}`); },
});
const codesAndPaths = (value) => validateSite(value).map(({ code, path }) => [code, path]);

test('a throwing getter on the site type or a section id is a finding, never a throw', () => {
  const typed = boom(valid(), 'type');
  const header = valid();
  boom(header.globalSections.header, 'id');
  const page = valid();
  boom(page.pages[0].sections[0], 'id');
  // The finding names the object that holds the getter.
  for (const [value, path] of [[typed, ''], [header, 'globalSections.header'], [page, 'pages.0.sections.0']]) {
    assert.deepEqual(codesAndPaths(value), [['site-data', path]], path);
    assert.throws(() => buildSitemap(value), { cause: validateSite(value)[0] });
  }
});

test('a proxy, a cycle, a hole or a value JSON cannot hold is a finding', () => {
  const trap = new Proxy(valid(), { getPrototypeOf() { throw new Error('trap'); } });
  assert.deepEqual(codesAndPaths(trap), [['site-data', '']]);
  const cycle = valid();
  cycle.pages[0].self = cycle.pages[0];
  assert.deepEqual(codesAndPaths(cycle), [['site-data', 'pages.0.self']]);
  const hole = valid();
  hole.redirects.length = 2;
  assert.deepEqual(codesAndPaths(hole), [['site-data', 'redirects']]);
  for (const bad of [undefined, NaN, Infinity, () => {}, Symbol('x')]) {
    assert.deepEqual(codesAndPaths({ ...valid(), extra: bad }), [['site-data', 'extra']], String(bad));
  }
});

test('readSite returns a copy, so a later change to the value cannot reach what it read', () => {
  const value = valid();
  const { site, findings } = readSite(value);
  assert.deepEqual(findings, []);
  assert.notEqual(site, value);
  assert.deepEqual(site, value);
  value.pages[0].title = 'Changed';
  assert.equal(site?.pages[0].title, 'Home');
  assert.deepEqual(readSite(null),
    { site: null, findings: [{ code: 'site', path: '', message: 'a site is a plain object' }] });
});
