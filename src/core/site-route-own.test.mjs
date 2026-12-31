import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeSite } from './site-route.js';

/** @returns {any} */
const section = (id) => ({
  type: 'section', id, blocks: [{ type: 'paragraph', id: `${id}-text`, text: id }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { [`${id}-text`]: { area: [1, 1, 2, 5] } } } }, relations: [] },
});

/** A site with no redirects, no global sections and a page with no sections, globals or draft flag of its own.
 * @returns {any} */
const site = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'bare', path: '/bare', title: 'Bare' }],
});

const parts = (answer) => answer.kind === 'page' ? answer.parts.map(({ slot, section: s }) => `${slot}:${s.id}`) : [];
const MISSING = { kind: 'missing', status: 404 };
/** @param {string} code @param {string} path @param {string} message */
const invalid = (code, path, message) => ({ kind: 'invalid', status: 500, findings: [{ code, path, message }] });

/** Run `body` with `fields` set on Object.prototype, and take them off again whatever happens.
 * @param {Record<string, unknown>} fields @param {() => void} body */
function polluted(fields, body) {
  const keys = Object.keys(fields);
  try {
    for (const key of keys) Object.defineProperty(Object.prototype, key, { value: fields[key], configurable: true,
      writable: true });
    body();
  } finally {
    for (const key of keys) delete Object.prototype[key];
  }
  for (const key of keys) assert.equal(Object.hasOwn(Object.prototype, key), false, key);
}

test('a redirect only Object.prototype holds never answers', () => {
  polluted({ redirects: [{ from: '/old', to: 'https://evil.test/', status: 301 }] }, () => {
    assert.deepEqual(routeSite(site(), '/old'), MISSING);
    assert.equal(routeSite(site(), '/').kind, 'page');
  });
});

test("a redirect's target or status that only Object.prototype holds answers nothing", () => {
  const value = site();
  value.redirects = [{ from: '/go', status: 301 }, { from: '/to', to: '/' }];
  polluted({ to: 'https://evil.test/', status: 308 }, () => {
    // readSite may refuse the site outright; either way no redirect is completed from the prototype.
    for (const at of ['/go', '/to']) assert.notEqual(routeSite(structuredClone(value), at).kind, 'redirect', at);
  });
});

test('sections, globals and a header only Object.prototype holds are never drawn', () => {
  polluted({ sections: [section('evil')] }, () => {
    assert.deepEqual(parts(routeSite(site(), '/bare')), []);
    assert.deepEqual(parts(routeSite(site(), '/')), ['main:home']);
  });
  polluted({ globalSections: { header: section('evil') } }, () => {
    assert.deepEqual(parts(routeSite(site(), '/')), ['main:home']);
  });
  const value = site();
  value.globalSections = { header: section('top'), footer: section('bottom') };
  polluted({ globals: [] }, () => {
    assert.deepEqual(parts(routeSite(structuredClone(value), '/')), ['header:top', 'main:home', 'footer:bottom']);
  });
});

test('a draft flag, page list or page path only Object.prototype holds changes no answer', () => {
  polluted({ draft: true }, () => {
    assert.deepEqual(parts(routeSite(site(), '/')), ['main:home']);
  });
  const bare = site();
  delete bare.pages;
  polluted({ pages: [{ id: 'ghost', path: '/', title: 'Ghost' }] }, () => {
    // readSite reads only the site's own pages, so the prototype's list neither adds a page nor makes the site valid.
    assert.deepEqual(routeSite(bare, '/'), invalid('pages', 'pages', 'a site needs at least one page'));
  });
  const pathless = site();
  delete pathless.pages[1].path;
  polluted({ path: '/ghost' }, () => {
    assert.deepEqual(routeSite(pathless, '/ghost'),
      invalid('page-path', 'pages.1.path', 'a page path starts with one / and has no query, fragment or space'));
  });
});

test('only drafts: true previews a draft page, and options are read once, without running a get trap', () => {
  const value = site();
  value.pages[1].draft = true;
  for (const drafts of ['false', 'true', 1, {}, [true]]) {
    assert.deepEqual(routeSite(structuredClone(value), '/bare', { drafts }), MISSING, String(drafts));
  }
  let calls = 0, keys = 0;
  const options = new Proxy({ drafts: true, mount: '/site' }, { get() { calls++; return undefined; },
    ownKeys(target) { keys++; return Reflect.ownKeys(target); } });
  assert.equal(routeSite(structuredClone(value), '/site/bare', options).kind, 'page');
  assert.equal(calls, 0);
  assert.equal(keys, 1, 'the options are read once in a call');
});
