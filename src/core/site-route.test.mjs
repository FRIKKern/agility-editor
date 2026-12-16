import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeSite } from './site-route.js';

/** @returns {any} */
const section = (id) => ({
  type: 'section', id, blocks: [{ type: 'paragraph', id: `${id}-text`, text: id }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { [`${id}-text`]: { area: [1, 1, 2, 5] } } } }, relations: [] },
});

/** @returns {any} */
const site = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top'), footer: section('bottom') },
  pages: [
    { id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'about', path: '/about', title: 'About', globals: ['footer'], sections: [section('about')] },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true },
    { id: 'proto', path: '/__proto__', title: 'Proto' },
  ],
  redirects: [
    { from: '/home', to: '/', status: 301 },
    { from: '/team', to: '/about?tab=team#people', status: 308 },
    { from: '/blog', to: 'https://blog.example.test/', status: 302 },
    { from: '/same', to: 'https://example.test/about', status: 307 },
    { from: '/norsk', to: '/blåbær', status: 301 },
  ],
});

const parts = (answer) => answer.kind === 'page' ? answer.parts.map(({ slot, section: s }) => `${slot}:${s.id}`) : [];

test('answers a page with its header and footer, query and fragment ignored', () => {
  const home = routeSite(site(), '/?ref=mail#top');
  assert.equal(home.kind, 'page');
  assert.equal(home.status, 200);
  assert.equal(home.kind === 'page' && home.page.id, 'home');
  assert.deepEqual(parts(home), ['header:top', 'main:home', 'footer:bottom']);
  assert.deepEqual(parts(routeSite(site(), '/x/../about')), ['main:about', 'footer:bottom']);
  assert.deepEqual(parts(routeSite(site(), '/__proto__')), ['header:top', 'footer:bottom']);
});

test('answers redirects with their status and a header-safe location', () => {
  const at = (path, options) => {
    const answer = routeSite(site(), path, options);
    return answer.kind === 'redirect' ? [answer.status, answer.location] : answer.kind;
  };
  assert.deepEqual(at('/home?utm=1'), [301, '/']);
  assert.deepEqual(at('/team'), [308, '/about?tab=team#people']);
  assert.deepEqual(at('/blog'), [302, 'https://blog.example.test/']);
  assert.deepEqual(at('/same'), [307, 'https://example.test/about']);
  assert.deepEqual(at('/norsk'), [301, '/bl%C3%A5b%C3%A6r']);
  // Under a mount, every target on the site stays under it; one elsewhere does not.
  assert.deepEqual(at('/site/home', { mount: '/site' }), [301, '/site/']);
  assert.deepEqual(at('/site/same', { mount: '/site' }), [307, '/site/about']);
  assert.deepEqual(at('/site/blog', { mount: '/site' }), [302, 'https://blog.example.test/']);
});

test('answers the sitemap at /sitemap.xml without draft pages', () => {
  const answer = routeSite(site(), '/sitemap.xml');
  assert.equal(answer.kind, 'sitemap');
  if (answer.kind !== 'sitemap') return;
  assert.equal(answer.type, 'application/xml; charset=utf-8');
  assert.match(answer.body, /<loc>https:\/\/example\.test\/about<\/loc>/);
  assert.doesNotMatch(answer.body, /soon/);
  assert.equal(routeSite(site(), '/site/sitemap.xml', { mount: '/site' }).kind, 'sitemap');
});

test('a draft page is missing unless the host previews drafts', () => {
  assert.deepEqual(routeSite(site(), '/soon'), { kind: 'missing', status: 404 });
  assert.deepEqual(parts(routeSite(site(), '/soon', { drafts: true })), ['header:top', 'footer:bottom']);
});

test('paths that are not on the site, or not site paths, are missing', () => {
  for (const path of ['/nope', '/about/', '/ABOUT', 'about', '//example.test/about', '/a b', '/a\\b', '/constructor',
    '/toString', '/hasOwnProperty']) {
    assert.deepEqual(routeSite(site(), path), { kind: 'missing', status: 404 }, path);
  }
  for (const path of ['/', '/sitex', '/sitemap.xml', '/about']) {
    assert.deepEqual(routeSite(site(), path, { mount: '/site' }), { kind: 'missing', status: 404 }, path);
  }
  assert.equal(routeSite(site(), '/site', { mount: '/site' }).kind, 'page');
  assert.equal(routeSite(site(), '/site/about', { mount: '/site' }).kind, 'page');
});

test('an invalid site answers nothing but its findings, and the site is left as it was', () => {
  const value = site();
  value.redirects.push({ from: '/loop', to: '/loop', status: 301 });
  const before = structuredClone(value);
  const answer = routeSite(value, '/');
  assert.equal(answer.kind, 'invalid');
  assert.equal(answer.status, 500);
  assert.deepEqual(answer.kind === 'invalid' && answer.findings.map(({ code }) => code), ['redirect-loop']);
  assert.deepEqual(value, before);
  assert.equal(routeSite(null, '/').kind, 'invalid');
});
