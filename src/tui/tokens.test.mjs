import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { paletteFor } from './palette.js';

test('terminal palettes use the neutral light and dark tokens from BarkUI', () => {
  const path = createRequire(import.meta.url).resolve('@barkpark/barkui/tokens.css');
  const [neutral] = readFileSync(path, 'utf8').split(/^}/m);
  const baseInput = neutral.split('\n').find((line) => line.trimStart().startsWith('--bark-base-input:'));
  assert.ok(baseInput);
  const levels = [...baseInput.matchAll(/\s([\d.]+)%\)/g)].map(([, lightness]) => Math.round(Number(lightness) * 2.55));
  assert.equal(levels.length, 2);
  const light = paletteFor('light');
  const dark = paletteFor('dark');
  assert.deepEqual([light.edge, dark.edge], levels.map((byte) => byte * (256 ** 2 + 256 + 1)));
  assert.deepEqual([light.link, dark.link].map((value) => [value >> 16, (value >> 8) % 256, value % 256]),
    [[0, 85, 216], [79, 146, 255]]);
});

test('terminal tokens contain no packed colour literals', () => {
  const source = readFileSync(new URL('./tokens.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b0x[\da-f]{6}\b/i);
});
