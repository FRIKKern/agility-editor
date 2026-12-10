import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { actionUrlIssue, safeActionUrl, safeContactUrl, safePageUrl } from './page-url.js';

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
