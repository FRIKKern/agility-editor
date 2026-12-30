import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldRows, hang, headingRule, validCols, validId } from './tui-rows.js';

const TITLES = [{ name: 'hero.title', title: '  Hero\n‮title  ' }, { name: 'long', title: 'w '.repeat(40) }];

/** Every answer the rows give, one list per call. */
const answers = () => [headingRule(1, ['abc', 'abcde']), headingRule(4, ['ab']), headingRule(7, ['abc']),
  headingRule(0, ['ab']), headingRule('2', ['ab']), fieldRows('hero.title', 40, TITLES), fieldRows('long', 30, TITLES),
  fieldRows('plain', 40, TITLES), hang('one two three four', 10, '→ '), validCols(8), validCols(7), validId(' a '),
  validId('  ')];

const EXPECTED = ['═════', '··', '───', '──', '──', ['[field: Hero title]'],
  ['[field: w w w w w w w w w w', '  w w w w w w w w w w w w w…]'], ['[field:plain]'],
  ['→ one two', '  three', '  four'], true, false, true, false];

test('the rows read as before with nothing planted', () => {
  assert.deepEqual(answers(), EXPECTED);
});
