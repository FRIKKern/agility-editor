import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortLabel } from './short-label.js';

const graphemes = (text) => [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)].length;

test('a short label stays whole, with runs of spaces folded', () => {
  assert.equal(shortLabel('Form  title'), 'Form title');
  assert.equal(shortLabel('x'.repeat(48)), 'x'.repeat(48));
});

test('a long label is cut at a word', () => {
  const label = `${'word '.repeat(12)}end`;
  const cut = shortLabel(label);
  assert.ok(cut.endsWith('…') && !cut.includes('wor…'), cut);
  assert.ok(graphemes(cut) <= 48, cut);
});

test('a cut never splits a grapheme', () => {
  for (const [label, tail] of [
    [`${'x'.repeat(46)}🇳🇴🇳🇴🇳🇴`, '🇳🇴…'],
    [`${'x'.repeat(45)}👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧`, '👨‍👩‍👧…'],
    [`${'x'.repeat(46)}👍🏽👍🏽👍🏽`, '👍🏽…'],
    ['é'.repeat(60), 'é…'],
  ]) {
    const cut = shortLabel(label);
    assert.ok(cut.endsWith(tail), `${JSON.stringify(cut.slice(-6))} should end with ${tail}`);
    assert.equal(graphemes(cut), 48);
  }
});

test('Thai without spaces is cut between clusters', () => {
  const cut = shortLabel('ที่'.repeat(60));
  assert.ok(cut.endsWith('ที่…'), cut.slice(-6));
});

test('a word cut that would keep less than half keeps a plain cut instead', () => {
  const cut = shortLabel(`A ${'b'.repeat(68)}`);
  assert.equal(cut, `A ${'b'.repeat(45)}…`);
});

test('a cut after a sentence ends drops its full stop or comma, so the ellipsis never follows one', () => {
  assert.equal(shortLabel('Start with a shape. See how it fits on a wide page.', 24), 'Start with a shape…');
  assert.equal(shortLabel('The Old Library, side entrance', 18), 'The Old Library…');
  assert.equal(shortLabel('Wait... and then the rest of a long line', 10), 'Wait...…');
});
