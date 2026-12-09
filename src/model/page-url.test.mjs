import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { safePageUrl } from './page-url.js';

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
