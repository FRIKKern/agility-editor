// The list of text-owner cases that are red today can't hide anything: it is red in every way it can be wrong.
import assert from 'node:assert/strict';
import test from 'node:test';
import { against, withRich } from '../test-support/text-owner-list.mjs';

const ALL = ['a form closes, page', 'a text closes, app'];
const LIST = [{ cases: [ALL[0]], fails: ['letters are lost', 'the page'] }];
const wrong = (why = ['the page', 'letters are lost']) => ({ case: 'a form closes', at: 'page', passed: false, why });
const right = { case: 'a text closes', at: 'app', passed: true, why: [] };

test('red exactly where the list says is fine', () => {
  assert.deepEqual(against([wrong(), right], LIST, ALL), []);
});
test('a case that passes and is still listed is refused', () => {
  assert.deepEqual(against([{ ...wrong([]), passed: true }, right], LIST, ALL),
    ['Passes now, take it off the list: a form closes, page']);
});
test('a listed case that is wrong in another way is refused, with one reason less too', () => {
  for (const why of [['the page'], ['the page', 'letters are lost', 'a reload'], ['stopped: no answer']])
    assert.deepEqual(against([wrong(why), right], LIST, ALL),
      [`Not a known fault: a form closes, page: ${why.join('; ')}`]);
});
test('a wrong case that is not listed is refused', () => {
  assert.deepEqual(against([wrong(), { ...right, passed: false, why: ['the page'] }], LIST, ALL),
    ['Not a known fault: a text closes, app: the page']);
});
test('a listed case that is gone is refused', () => {
  assert.deepEqual(against([wrong(), right], LIST, [ALL[1]]), ['On the list, but no such case: a form closes, page']);
});
test('a case that is listed twice is refused', () => {
  assert.deepEqual(against([wrong(), right], [...LIST, { cases: [ALL[0]], fails: ['a reload'] }], ALL),
    ['Listed twice: a form closes, page']);
});
test('the box for formatted text has its own reds, and what is right there must be right', () => {
  const rich = { red: [{ cases: [ALL[0]], fails: ['the form does not open'] }], right: [ALL[1]] };
  const today = [...LIST, { cases: [ALL[1]], fails: ['the page'] }], list = withRich(today, rich);
  assert.deepEqual(against([wrong(['the form does not open']), right], list, ALL), []);
  assert.deepEqual(against([wrong(), { ...right, passed: false, why: ['the page'] }], list, ALL),
    ['Not a known fault: a form closes, page: the page; letters are lost',
      'Not a known fault: a text closes, app: the page']);
});
