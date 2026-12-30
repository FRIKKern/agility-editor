// Check every literal renderer reference against the shipped palette independently of the generator.
// A quote outside the sample pages must still fail when it asks for an undefined token. The M4.3 builds
// cover actual emitted cards and text contrast, not dynamic token names or browser paint.
import { equal, ok } from 'node:assert/strict';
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
