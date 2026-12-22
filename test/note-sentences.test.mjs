// The list of sentences that the browser test goes through is whole: each place that speaks in the note is counted.
import { deepEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { PLACES, sentences } from '../test-support/note-sentences.mjs';

test('every place that speaks in the note is on the list', () => {
  const found = Object.fromEntries(Object.keys(PLACES).map((file) => {
    const source = readFileSync(new URL('../src/element/' + file, import.meta.url), 'utf8')
      .replace(/^\s*(\/\/|\*).*$/gm, '');
    return [file, [...source.matchAll(/\b(?:say|sayMoved|sayKey|onSay\?\.)\((?!['"]{2}\))/g)].length];
  }));
  deepEqual(found, PLACES);
});

test('fewer words never leave out what happened', () => {
  for (const touch of [false, true]) for (const { text, how, keeps } of sentences(startPage(), touch)) {
    if (!touch) ok(keeps.test(text), text);
    if (how?.short) ok(keeps.test(how.short), `${text} -> ${how.short}`);
  }
});
