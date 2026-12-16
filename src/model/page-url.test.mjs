import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { actionUrlIssue, canParseHttp, safeActionUrl, safeContactUrl, safePageUrl } from './page-url.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('an image source passes only where the page may load it', () => {
  const sources = ['/a.png', ' /a.png ', 'https://example.test/a.png', PNG, 'a.png', './a.png', '//example.test/a.png',
    'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', '/a\\b.png', '/a\nb.png', '', 42, undefined];
  deepEqual(sources.map((src) => safePageUrl(src, true)),
    ['/a.png', '/a.png', 'https://example.test/a.png', PNG, '', '', '', '', '', '', '', '', '', '']);
});

test('a data URL is an image source, never a link', () => {
  deepEqual([safePageUrl(PNG), safePageUrl('#top'), safePageUrl('mailto:x@example.test')], ['', '#top', '']);
});

test('an action may mail an address or call a number, and nothing else outside the page and the web', () => {
  const kept = ['#top', '/guide', 'https://example.test/a', 'mailto:team@example.test', 'MAILTO:Team@Example.test',
    'mailto:a@example.test,b@example.test', 'mailto:team@example.test?subject=Trail%20map&body=Hello',
    'mailto:o%27neil@example.test', 'mailto:post@bøker.example', 'tel:+4712345678', 'tel:+47-123-45-678',
    'tel:(555)123.4567', 'tel:112'];
  deepEqual(kept.map(safeActionUrl), kept);
  deepEqual(kept.slice(3).map(safeContactUrl), kept.slice(3));
  const refused = ['mailto:', 'mailto:team', 'mailto:@example.test', 'mailto:team@example', 'mailto:a@example.test#x',
    'mailto:a@example.test?attach=/etc/passwd', 'mailto:a@example.test?from=b@example.test',
    'mailto:a@example.test?subject=Hi%0D%0Abcc:b@example.test', 'mailto:a@example.test?body=%00',
    'mailto:"a"@example.test', 'mailto:<a@example.test>', 'mailto:javascript:alert(1)', 'mailto:a@example.test\n',
    'mailto: a@example.test', 'mailto:a@example.test?subject=<b>', 'tel:', 'tel:12', 'tel:call-me', 'tel:+1 234 567',
    'tel:+1;ext=2', 'javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'mailto%3Aa@example.test', 42, null];
  deepEqual(refused.map(safeActionUrl), refused.map(() => ''));
  deepEqual(refused.map(safeContactUrl), refused.map(() => ''));
  deepEqual(refused.map(actionUrlIssue), refused.map(() => 'invalid').fill('missing', -2));
  deepEqual([safePageUrl('mailto:a@example.test'), safePageUrl('tel:+4712345678', true)], ['', '']);
});

/** Runs `body` with no global URL, as the embed packager's sandbox has none. @param {() => void} body */
function withoutURL(body) {
  const real = globalThis.URL;
  // @ts-ignore: the sandbox has no URL
  globalThis.URL = undefined;
  try { body(); } finally { globalThis.URL = real; }
}

test('without URL, an HTTP(S) link passes only when URL.canParse would pass it too', () => {
  const plain = ['https://example.com/', 'http://localhost', 'https://a.b-c.d/x?y=1#z', 'HTTP://EXAMPLE.TEST'];
  const refused = ['http://1.2.3.999', 'http://1.2.3.4', 'http://xn--a.com', 'http://a.XN--b', 'http://a.123',
    'http://example.com:99999', 'http://user@example.com', 'http://[::1]/', 'http://a..b', 'http://_a.com'];
  // Hosts from an alphabet that holds every character that changes how URL reads a host.
  const ALPHABET = 'ax0189-.:@[]%_X';
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const random = Array.from({ length: 4000 }, () => {
    const host = Array.from({ length: 1 + Math.floor(next() * 12) }, () => ALPHABET[Math.floor(next() * 15)]);
    const tail = ['', '/', '/p?q#f', '?', '#'][Math.floor(next() * 5)];
    return `${next() < 0.5 ? 'http' : 'https'}://${host.join('')}${tail}`;
  });
  /** @type {Record<string, boolean>} */ const fallback = {};
  withoutURL(() => { for (const url of [...plain, ...refused, ...random]) fallback[url] = canParseHttp(url); });
  for (const url of plain) equal(fallback[url], true, url);
  for (const url of refused) equal(fallback[url], false, url);
  const passed = Object.keys(fallback).filter((url) => fallback[url]);
  ok(passed.length > plain.length, 'the random hosts include some plain ones');
  deepEqual(passed.filter((url) => !URL.canParse(url)), [], 'the fallback is never looser than URL.canParse');
  deepEqual(plain.map(canParseHttp), plain.map(() => true));
  equal(canParseHttp('http://1.2.3.4'), true, 'with URL, URL decides');
});
