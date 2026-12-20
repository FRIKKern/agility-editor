// Check every literal renderer reference against the shipped palette independently of the generator.
// A quote outside the sample pages must still fail when it asks for an undefined token. The M4.3 builds
// cover actual emitted cards and text contrast, not dynamic token names or browser paint.
import { equal, match, notEqual, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { output, rendererSources, starterTokens } from './starter-tokens.mjs';

const palette = readFileSync(output, 'utf8');
const sources = rendererSources();

function covered(files) {
  const defined = new Set([...palette.matchAll(/^\s*(--ui-[\w-]+):/gm)].map(m => m[1]));
  const required = new Set();
  for (const source of files.values()) {
    for (const [, name] of source.matchAll(/var\(\s*(--ui-[\w-]+)/g)) required.add(name);
  }
  ok(required.size, 'no renderer references');
  for (const name of required) ok(defined.has(name), 'missing ' + name);
}

test('both starters define every renderer token and match the pinned neutral palette', () => {
  covered(sources);
  equal(palette, starterTokens());
});

test('a new quote border reference fails until the shared palette is regenerated', () => {
  const changed = new Map(sources);
  const file = new URL('../src/canvas/prose.js', import.meta.url).href;
  const original = changed.get(file);
  ok(original, 'the renderer graph must include prose');
  const quote = original.replace(/(export const QUOTE = .+?solid )\$\{MUTED\}/, '$1var(--ui-border)');
  notEqual(quote, original);
  changed.set(file, quote);
  throws(() => covered(changed), /missing --ui-border/);
  match(starterTokens(changed), /--ui-border: light-dark\(/);
});
