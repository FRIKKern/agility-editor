import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { isFieldPath, shortWords, slugBase } from './anchor-text.js';
import { fieldPath } from './binding.js';
import { shortLabel } from './short-label.js';

test('shortWords cuts every label exactly as shortLabel does', () => {
  const labels = ['', 'See the specs', '  spaced\t\n out  ', 'a'.repeat(48), 'a'.repeat(49), 'word '.repeat(20),
    `${'x'.repeat(46)}. tail and more words`, `${'y'.repeat(30)} ${'z'.repeat(30)}`, `${'Fin. '.repeat(10)}end`,
    `${'q'.repeat(46)}..more`, `${'👩‍👩‍👧 '.repeat(30)}`, `${'é'.repeat(47)}, next`,
    '\u2028line\u00a0break  ', ':'];
  for (let i = 0; i < labels.length; i += 1) equal(shortWords(labels[i]), shortLabel(labels[i]), labels[i]);
});

test('isFieldPath accepts exactly the paths fieldPath accepts', () => {
  const fields = ['url', 'a.b', 'a..b', '', '.', 'a.', '_x-1.y', '1a', 'a.__proto__', 'constructor', 'prototype.x',
    'a b', 'é', 'a.b.c.d'];
  for (let i = 0; i < fields.length; i += 1) equal(isFieldPath(fields[i]), Boolean(fieldPath(fields[i])), fields[i]);
  deepEqual([isFieldPath(7), isFieldPath(null)], [false, false]);
});

test('slugBase folds words to a name with no marks, one dash between runs and no trailing dash', () => {
  const got = [slugBase('Café & Crème — Øl!', 61), slugBase('!!!', 61), slugBase('ab cd', 3),
    slugBase('İstanbul', 61)];
  deepEqual(got, ['cafe-creme-øl', '', 'ab', 'istanbul']);
});
