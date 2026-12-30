import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { isMailbox } from './mail-address.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const ownKeys = Reflect.ownKeys;
const getPrototypeOf = Object.getPrototypeOf;

const CASES = [
  ['editor@example.com', true], ['first.last+tag@mail.example.co', true], ["o'brien@example.no", true],
  ['a@b', true], [`${'l'.repeat(64)}@example.com`, true], [`a@${'d'.repeat(63)}.com`, true],
  ['', false], ['example.com', false], ['@example.com', false], ['editor@', false], ['a@b@c', false],
  ['.a@example.com', false], ['a.@example.com', false], ['a..b@example.com', false], ['a b@example.com', false],
  ['a@example..com', false], ['a@.example.com', false], ['a@example.com.', false], ['a@-example.com', false],
  ['a@example-.com', false], ['a@ex_ample.com', false], [`${'l'.repeat(65)}@example.com`, false],
  [`a@${'d'.repeat(64)}.com`, false], [`a@${'d.'.repeat(126)}com`, false], ['"quoted"@example.com', false],
  ['Name <a@example.com>', false], ['a@example.com\n', false],
];

/** @param {string} when */
function holds(when) {
  for (let i = 0; i < CASES.length; i++) {
    const input = CASES[i][0], output = CASES[i][1];
    equal(isMailbox(input), output, `${when}: ${JSON.stringify(input)}`);
  }
}

test('addresses pass and fail as before', () => holds('untouched'));
