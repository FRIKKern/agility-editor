import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestPath, sitePath, siteOrigin } from './site-paths.js';

test('reads site paths: one leading slash, dot segments resolved, no query, fragment, space or control', () => {
  assert.equal(sitePath('/'), '/');
  assert.equal(sitePath('/old/../news'), '/news');
  assert.equal(sitePath('/a%2e%2e/b'), '/a%2e%2e/b');
  assert.equal(sitePath('/blåbær'), '/bl%C3%A5b%C3%A6r');
  for (const path of [undefined, 7, '', 'news', '/news?old', '/news#top', '//news', '/news now', '/news\n',
    '/a\\b', '/a\u0000', '/a\u007f', '/a/..//other.test/page', '/x/../../..//other.test', '/.//x']) {
    assert.equal(sitePath(path), null, String(path));
  }
  assert.equal(requestPath('/news?old=1#top'), '/news');
  assert.equal(requestPath('?next=/news'), null);
  assert.equal(requestPath('//other.test/news'), null);
  assert.equal(requestPath('/a/..//other.test/page?x=1'), null);
});

test('reads the site origin only from an exact HTTPS origin', () => {
  assert.equal(siteOrigin('https://example.test'), 'https://example.test');
  assert.equal(siteOrigin('https://EXAMPLE.test:8443'), 'https://example.test:8443');
  for (const value of [undefined, 'https://example.test/', 'https://example.test:443', 'http://example.test',
    'https://blåbær.test', 'https://a b.test']) {
    assert.equal(siteOrigin(value), null, String(value));
  }
});
