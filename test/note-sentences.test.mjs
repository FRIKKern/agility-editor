// The list of sentences that the browser test goes through is whole: every place in src/element/ that speaks in the
// note is counted, also in a file nobody has put on the list.
import { deepEqual, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { PLACES, sentences } from '../test-support/note-sentences.mjs';

test('every place that speaks in the note is on the list', () => {
  const folder = new URL('../src/element/', import.meta.url);
  const files = readdirSync(folder).filter((file) => file.endsWith('.js'));
  ok(files.length > 20 && Object.keys(PLACES).every((file) => files.includes(file)));
  const found = Object.fromEntries(files.map((file) => {
    const source = readFileSync(new URL(file, folder), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '');
    return [file, [...source.matchAll(/(?<!function )\b(?:say|sayMoved|sayKey|onSay\?\.)\((?!['"]{2}\))/g)].length];
  }).filter(([, places]) => places));
  deepEqual(found, PLACES);
});

test('fewer words never leave out what happened', () => {
  for (const touch of [false, true]) for (const { text, how, keeps } of sentences(startPage(), touch)) {
    if (!touch) ok(keeps.test(text), text);
    const fewer = (touch && how?.touch) || how?.short;
    if (fewer) ok(keeps.test(fewer), `${text} -> ${fewer}`);
    if (touch && how?.tap) ok(keeps.test(how.tap), `${text} -> ${how.tap}`);
    if (touch && how?.keys) ok(fewer, `${text} has words without keys`);
  }
});
