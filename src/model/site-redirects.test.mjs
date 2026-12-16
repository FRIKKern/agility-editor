// Redirects on a site (site.js): sources, destinations and statuses, and the chains and loops a reader would follow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redirectTarget } from './site-paths.js';
import { validateSite } from './site.js';

/** @returns {any} */
const valid = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home' }],
  redirects: [],
});

/** @param {any} [status] */
const redirect = (from, to, status = 301) => ({ from, to, status });
const codesAndPaths = (site) => validateSite(site).map(({ code, path }) => [code, path]);

test('refuses missing, malformed, reserved and duplicate redirect sources and unsupported status codes', () => {
  const redirects = [null, redirect('old', '/', 303), redirect('/old', '/'), redirect('/old?mode=archive', '/'),
    redirect('/a/../old', '/'), redirect('/sitemap.xml', '/'), redirect('/x', '/', '301')];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect', 'redirects.0'], ['redirect-from', 'redirects.1.from'], ['redirect-status', 'redirects.1.status'],
    ['redirect-from', 'redirects.3.from'], ['duplicate-from', 'redirects.4.from'],
    ['reserved-path', 'redirects.5.from'],
    ['redirect-status', 'redirects.6.status'],
  ]);
});

test('refuses a redirect that would hide a page', () => {
  const site = { ...valid(), redirects: [redirect('/', '/elsewhere'), redirect('/x/..', '/elsewhere')] };
  assert.deepEqual(codesAndPaths(site), [
    ['redirect-shadows-page', 'redirects.0.from'], ['duplicate-from', 'redirects.1.from'],
  ]);
});

test('refuses redirects back to their own source, query, fragment or origin aside', () => {
  for (const to of ['/old', '/old?param=1#part', 'https://example.test/old', 'HTTPS://EXAMPLE.TEST/a/../old']) {
    assert.deepEqual(codesAndPaths({ ...valid(), redirects: [redirect('/old', to)] }), [
      ['redirect-loop', 'redirects.0.to'],
    ], to);
  }
  assert.deepEqual(validateSite({ ...valid(), redirects: [redirect('/old', 'https://other.test/old')] }), []);
});

test('refuses multi-hop chains and tells them from loops', () => {
  const redirects = [
    redirect('/two', '/three'), redirect('/three', '/final'),
    redirect('/one', 'https://example.test/archive/../two?ref=old'),
  ];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-chain', 'redirects.0.to'], ['redirect-chain', 'redirects.2.to'],
  ]);
  redirects[2].to = 'https://other.test/two';
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [['redirect-chain', 'redirects.0.to']]);
  // /a leads into the /b-/c loop without being on it: a chain, while /b and /c loop.
  const loop = [redirect('/a', '/b'), redirect('/b', '/c'), redirect('/c', '/b')];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects: loop }), [
    ['redirect-chain', 'redirects.0.to'], ['redirect-loop', 'redirects.1.to'], ['redirect-loop', 'redirects.2.to'],
  ]);
});

test('refuses cycles with two or more redirects', () => {
  const redirects = [redirect('/one', '/two'), redirect('/two', '/one')];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-loop', 'redirects.0.to'], ['redirect-loop', 'redirects.1.to'],
  ]);
  redirects[1].to = '/three';
  redirects.push(redirect('/three', '/one'));
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-loop', 'redirects.0.to'], ['redirect-loop', 'redirects.1.to'], ['redirect-loop', 'redirects.2.to'],
  ]);
});

test('refuses unsafe, relative or missing redirect destinations', () => {
  for (const to of [null, '', ' /ok', 'JaVaScRiPt:alert(1)', 'data:text/plain,x', 'vbscript:x', '/ok\u0000',
    '/ok\u007f', '/ok\r\nSet-Cookie: x=1', 'java\tscript:x', 'https://', '//other.test/x', 'three', '../up',
    'ftp://other.test/', 'https://other.test/a b', 'https:\\\\other.test', '/a/..//other.test/page',
    'https://example.test/a/..//other.test/page']) {
    assert.deepEqual(codesAndPaths({ ...valid(), redirects: [redirect('/old', to)] }), [
      ['redirect-to', 'redirects.0.to'],
    ], String(to));
  }
});

test('says where a redirect target leads and whether it stays on the site', () => {
  const origin = 'https://example.test';
  assert.deepEqual(redirectTarget('/a/../b?x=1', origin)?.local, '/b');
  assert.deepEqual(redirectTarget('https://example.test/c', origin)?.local, '/c');
  assert.equal(redirectTarget('https://example.test:8443/c', origin)?.local, null);
  assert.equal(redirectTarget('http://example.test/c', origin)?.local, null);
  assert.equal(redirectTarget('three', origin), null);
});
