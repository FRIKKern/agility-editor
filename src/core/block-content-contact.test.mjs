import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { CONTACT_ERROR, fieldIssue, LINK_START_ERROR as PREFIX, LINK_WWW_ERROR } from './block-content.js';

test('a Link URL may mail an address or call a number, and says what a malformed one lacks', () => {
  for (const href of ['mailto:team@example.test', 'mailto:a@example.test?subject=Trail%20map', 'tel:+4712345678',
    'tel:+47-123-45-678', '/map', 'https://example.test/']) equal(fieldIssue('href', href), '', href);
  for (const href of ['mailto:', 'mailto:trail', 'MAILTO:trail@', 'tel:12', 'tel:call-me',
    'mailto:a@example.test?attach=/etc/passwd', 'mailto:a@example.test?subject=Hi%0Abcc:b@example.test',
    'mailto:"a"@example.test']) equal(fieldIssue('href', href), CONTACT_ERROR, href);
  for (const href of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.test', 'sms:+4712345678'])
    equal(fieldIssue('href', href), PREFIX, href);
  equal(fieldIssue('href', 'www.our-bakery.example/hours'), LINK_WWW_ERROR);
  equal(fieldIssue('href', ''), 'Link URL cannot be empty.');
});
