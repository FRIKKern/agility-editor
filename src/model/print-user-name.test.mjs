import { equal } from 'node:assert/strict';
import test from 'node:test';
import { printedAddress } from './reader-words.js';

test('print drops www. only where no user name stands before the host', () => {
  for (const name of ['user@', 'user:key@']) {
    const href = 'https://' + name + 'www.example.org/a';
    equal(printedAddress(name + 'example.org/a', href), href);
    equal(printedAddress(name + 'WWW.example.org/a', href), '');
  }
  equal(printedAddress('user@example.org', 'https://user@example.org'), '');
  equal(printedAddress('example.org/a@b', 'https://www.example.org/a@b'), '');
});

test('print never takes a web address for words that begin with mailto:, and keeps a "mailto:" inside a list', () => {
  const web = 'https://mailto:user@example.org';
  equal(printedAddress('mailto:user@example.org', web), web);
  equal(printedAddress('MAILTO:www.example.org', 'https://example.org'), 'https://example.org');
  equal(printedAddress('a@example.org,mailto:b@example.org', 'mailto:a@example.org,b@example.org'),
    'a@example.org,b@example.org');
  equal(printedAddress('mailto:user@example.org', 'mailto:user@example.org'), '');
});
